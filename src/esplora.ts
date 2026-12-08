import type { AddressInfo, TxoStats } from './exposure';

export const DEFAULT_ENDPOINT = 'https://blockstream.info/api';
const TIMEOUT_MS = 15_000;

export class LookupError extends Error {}

const FIELDS: (keyof TxoStats)[] = ['funded_txo_count', 'funded_txo_sum', 'spent_txo_count', 'spent_txo_sum', 'tx_count'];

/**
 * Busy wallets can have received more satoshis in total than a JavaScript number holds exactly (2^53), so
 * every count and sum is read from the raw text as a BigInt. The stats keep plain numbers, which may be
 * a few satoshis off at that size; the balance is worked out from the exact values.
 */
function readStats(value: unknown): { stats: TxoStats; exact: Record<keyof TxoStats, bigint> } {
  if (typeof value !== 'object' || value === null) throw new LookupError('Unexpected response from the API');
  const stats = {} as TxoStats;
  const exact = {} as Record<keyof TxoStats, bigint>;
  for (const f of FIELDS) {
    const n = (value as Record<string, unknown>)[f];
    if (typeof n !== 'string' || !/^\d{1,30}$/.test(n)) throw new LookupError('Unexpected response from the API');
    exact[f] = BigInt(n);
    stats[f] = Number(n);
  }
  return { stats, exact };
}

async function fetchStats(endpoint: string, path: string, signal?: AbortSignal): Promise<AddressInfo> {
  const url = `${endpoint.replace(/\/+$/, '')}/${path}`;
  // Abort on the caller's signal or after TIMEOUT_MS, whichever comes first.
  const local = new AbortController();
  const onAbort = () => local.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(onAbort, TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, { signal: local.signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new LookupError('Could not reach the API in time. Check the endpoint and your connection.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  if (res.status === 429) throw new LookupError('The API is rate-limiting requests. Wait a minute and try again.');
  if (res.status === 400) throw new LookupError('The API rejected this lookup. Is the endpoint on the right network?');
  if (!res.ok) throw new LookupError(`The API answered ${res.status}.`);
  let body: unknown;
  try {
    // Quote every bare integer so none loses precision on the way in.
    body = JSON.parse((await res.text()).replace(/([:\[,]\s*)(\d+)(?=\s*[,}\]])/g, '$1"$2"'));
  } catch {
    throw new LookupError('Unexpected response from the API');
  }
  if (typeof body !== 'object' || body === null) throw new LookupError('Unexpected response from the API');
  const rec = body as Record<string, unknown>;
  const chain = readStats(rec.chain_stats);
  const mempool = readStats(rec.mempool_stats);
  const balance =
    chain.exact.funded_txo_sum - chain.exact.spent_txo_sum + mempool.exact.funded_txo_sum - mempool.exact.spent_txo_sum;
  return { chain_stats: chain.stats, mempool_stats: mempool.stats, balanceSats: Number(balance > 0n ? balance : 0n) };
}

/** Reads address statistics from any Esplora-compatible API (blockstream.info, mempool.space, or a self-hosted instance). */
export function fetchAddressInfo(endpoint: string, address: string, signal?: AbortSignal): Promise<AddressInfo> {
  return fetchStats(endpoint, `address/${encodeURIComponent(address)}`, signal);
}

/** Same statistics for an output script with no address form (for example P2PK), keyed by its SHA-256. */
export function fetchScripthashInfo(endpoint: string, scripthash: string, signal?: AbortSignal): Promise<AddressInfo> {
  if (!/^[0-9a-f]{64}$/.test(scripthash)) throw new LookupError('Invalid script hash');
  return fetchStats(endpoint, `scripthash/${scripthash}`, signal);
}

export interface Utxo {
  txid: string;
  vout: number;
  value: number;
  confirmed: boolean;
  height?: number;
}

async function fetchJson(endpoint: string, path: string, signal?: AbortSignal, timeout = TIMEOUT_MS): Promise<unknown> {
  const url = `${endpoint.replace(/\/+$/, '')}/${path}`;
  const local = new AbortController();
  const onAbort = () => local.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(onAbort, timeout);
  try {
    const res = await fetch(url, { signal: local.signal });
    if (res.status === 429) throw new LookupError('The API is rate-limiting requests. Wait a minute and try again.');
    if (!res.ok) throw new LookupError(`The API answered ${res.status}.`);
    return await res.json();
  } catch (err) {
    if (err instanceof LookupError || signal?.aborted) throw err;
    throw new LookupError('Could not reach the API in time. Check the endpoint and your connection.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** The unspent outputs at an address (or, with a 64-hex script hash, at a script), confirmed or waiting. */
export async function fetchUtxos(endpoint: string, address: string, signal?: AbortSignal): Promise<Utxo[]> {
  const path = /^[0-9a-f]{64}$/.test(address) ? `scripthash/${address}/utxo` : `address/${encodeURIComponent(address)}/utxo`;
  // Busy addresses can hold thousands of coins: allow a minute.
  const body = await fetchJson(endpoint, path, signal, 60_000);
  if (!Array.isArray(body)) throw new LookupError('Unexpected response from the API');
  return body.map((u: { txid: string; vout: number; value: number; status?: { confirmed?: boolean; block_height?: number } }) => ({
    txid: String(u.txid),
    vout: Number(u.vout),
    value: Number(u.value),
    confirmed: !!u.status?.confirmed,
    height: u.status?.block_height,
  }));
}

/** Fee rates in sat/vB by confirmation target in blocks, e.g. { 1: 12.1, 6: 4.2, 144: 1.3 }. */
export async function fetchFees(endpoint: string, signal?: AbortSignal): Promise<Record<number, number>> {
  const body = await fetchJson(endpoint, 'fee-estimates', signal);
  if (typeof body !== 'object' || body === null) throw new LookupError('Unexpected response from the API');
  return Object.fromEntries(Object.entries(body as Record<string, number>).map(([k, v]) => [Number(k), Number(v)]));
}

/** The current block height. */
export async function fetchTip(endpoint: string, signal?: AbortSignal): Promise<number> {
  return Number(await fetchJson(endpoint, 'blocks/tip/height', signal));
}

/** A transaction as Esplora lists it: enough to find where a key was published. */
export interface ChainTx {
  txid: string;
  status: { confirmed: boolean; block_height?: number; block_time?: number };
  vin: { txid: string; vout: number; witness?: string[]; scriptsig_asm?: string; prevout?: { scriptpubkey_address?: string } | null }[];
  vout: { scriptpubkey: string; scriptpubkey_type: string; scriptpubkey_address?: string }[];
}

/** The latest transactions of an address, or of a script by its hash (64 hex): newest first, up to 50. */
export async function fetchTxs(endpoint: string, target: string, signal?: AbortSignal): Promise<ChainTx[]> {
  const path = /^[0-9a-f]{64}$/.test(target) ? `scripthash/${target}/txs` : `address/${encodeURIComponent(target)}/txs`;
  const body = await fetchJson(endpoint, path, signal, 30_000);
  if (!Array.isArray(body)) throw new LookupError('Unexpected response from the API');
  return body as ChainTx[];
}
