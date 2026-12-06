import type { AddressInfo, TxoStats } from './exposure';

export const DEFAULT_ENDPOINT = 'https://blockstream.info/api';
const TIMEOUT_MS = 15_000;

export class LookupError extends Error {}

const FIELDS: (keyof TxoStats)[] = ['funded_txo_count', 'funded_txo_sum', 'spent_txo_count', 'spent_txo_sum', 'tx_count'];

function readStats(value: unknown): TxoStats {
  if (typeof value !== 'object' || value === null) throw new LookupError('Unexpected response from the API');
  const out = {} as TxoStats;
  for (const f of FIELDS) {
    const n = (value as Record<string, unknown>)[f];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new LookupError('Unexpected response from the API');
    out[f] = n;
  }
  return out;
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
  const body: unknown = await res.json();
  if (typeof body !== 'object' || body === null) throw new LookupError('Unexpected response from the API');
  const rec = body as Record<string, unknown>;
  return { chain_stats: readStats(rec.chain_stats), mempool_stats: readStats(rec.mempool_stats) };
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
