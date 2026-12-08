import { parseAddress, type AddressType } from './address';
import { fetchAddressInfo, fetchFees, fetchScripthashInfo, fetchTip, fetchUtxos, LookupError, type Utxo } from './esplora';
import { assess, assessKey, type AddressInfo, type Assessment } from './exposure';
import { keyTargets, parsePublicKey } from './pubkey';
import { derive, type Script, type WalletInput } from './xpub';

/**
 * Walks a wallet's address chains the way wallets do: address by address until GAP unused ones in a row,
 * then reads the unspent outputs of every address that holds coins. Requests run a few at a time and back
 * off when the server rate-limits.
 */

export const GAP = 20;
const MAX_PER_CHAIN = 2000;
const PARALLEL = 4;

export interface Scanned {
  /** The address, or for a pay-to-public-key output the key in hex. */
  address: string;
  type: AddressType | 'p2pk';
  /** For a pay-to-public-key output: its script hash, and coins the API counts that can never move. */
  scripthash?: string;
  unspendableSats?: number;
  /** For a derived address: its script type, chain (0 receive, 1 change) and index. */
  script?: Script;
  chain?: number;
  index?: number;
  info: AddressInfo;
  verdict: Assessment;
  utxos: Utxo[];
}

export interface ScanResult {
  addresses: Scanned[];
  /** Script types found in use, for a plain xpub whose type had to be probed. */
  scripts: Script[];
  fees: Record<number, number>;
  height: number;
  endpoint: string;
  at: string;
}

export interface Progress {
  checked: number;
  found: number;
  note: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retries a rate-limited lookup with growing pauses. */
async function patient<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let wait = 1500; ; wait *= 2) {
    try {
      return await fn();
    } catch (err) {
      if (signal?.aborted || !(err instanceof LookupError) || !/rate-limiting/.test(err.message) || wait > 24000) throw err;
      await sleep(wait);
    }
  }
}

const used = (i: AddressInfo) => i.chain_stats.tx_count + i.mempool_stats.tx_count > 0;

export async function scanWallet(input: WalletInput, endpoint: string, onProgress: (p: Progress) => void, signal?: AbortSignal): Promise<ScanResult> {
  const out: Scanned[] = [];
  let checked = 0;
  const look = async (address: string, extra: Partial<Scanned> = {}): Promise<Scanned> => {
    const info = await patient(() => fetchAddressInfo(endpoint, address, signal), signal);
    checked++;
    const parsed = parseAddress(address);
    const s: Scanned = { address, type: parsed.type, info, verdict: assess(parsed, info), utxos: [], ...extra };
    if (used(info)) out.push(s);
    onProgress({ checked, found: out.length, note: extra.script !== undefined ? `Chain ${extra.chain === 1 ? 'change' : 'receive'}, index ${extra.index}` : address });
    return s;
  };

  let scripts: Script[] = [];
  if (input.kind === 'list') {
    // A public key stands for every output type that can lock coins to it: its bare P2PK output and its addresses.
    const jobs: (() => Promise<unknown>)[] = [];
    for (const entry of input.addresses) {
      const key = parsePublicKey(entry);
      if (!key) {
        jobs.push(() => look(entry));
        continue;
      }
      for (const t of keyTargets(key)) {
        if (t.address) jobs.push(() => look(t.address!));
        else if (t.scripthash) {
          jobs.push(async () => {
            const info = await patient(() => fetchScripthashInfo(endpoint, t.scripthash!, signal), signal);
            checked++;
            const verdict = assessKey([{ label: t.label, bareKey: true, info, unspendableSats: t.unspendableSats, note: t.note }]);
            if (used(info)) out.push({ address: key.hex, type: 'p2pk', scripthash: t.scripthash, unspendableSats: t.unspendableSats, info, verdict, utxos: [] });
            onProgress({ checked, found: out.length, note: 'Pay-to-public-key output' });
          });
        }
      }
    }
    for (let i = 0; i < jobs.length; i += PARALLEL) await Promise.all(jobs.slice(i, i + PARALLEL).map((j) => j()));
  } else {
    scripts = [input.script];
    if (!input.typed) {
      // A plain xpub does not say which address type it was used for: probe the first receive addresses of each.
      const candidates: Script[] = ['wpkh', 'sh-wpkh', 'pkh', 'tr'];
      const hits: Script[] = [];
      for (const s of candidates) {
        onProgress({ checked, found: out.length, note: `Looking for activity as ${s}` });
        const probe = await Promise.all([0, 1, 2, 3, 4].map(async (i) => used(await patient(() => fetchAddressInfo(endpoint, derive(input, 0, i, s).address, signal), signal))));
        checked += 5;
        if (probe.some(Boolean)) hits.push(s);
      }
      scripts = hits.length ? hits : ['wpkh'];
    }
    for (const script of scripts) {
      for (const chain of input.chains) {
        let gap = 0;
        for (let i = 0; gap < GAP && i < MAX_PER_CHAIN; i += PARALLEL) {
          const batch = await Promise.all(
            Array.from({ length: PARALLEL }, (_, k) => {
              const d = derive(input, chain, i + k, script);
              return look(d.address, { script, chain, index: i + k });
            }),
          );
          for (const s of batch) gap = used(s.info) ? 0 : gap + 1;
        }
      }
    }
  }

  // Unspent outputs, only where there are coins.
  const funded = out.filter((s) => s.verdict.balanceSats > 0 && s.type !== 'p2pk');
  for (let i = 0; i < funded.length; i += PARALLEL) {
    await Promise.all(
      funded.slice(i, i + PARALLEL).map(async (s) => {
        // A list that will not load leaves the coin count from the address statistics, which is exact.
        s.utxos = await patient(() => fetchUtxos(endpoint, s.address, signal), signal).catch((err) => {
          if (signal?.aborted) throw err;
          return [];
        });
      }),
    );
    onProgress({ checked, found: out.length, note: 'Reading unspent coins' });
  }
  const [fees, height] = await Promise.all([fetchFees(endpoint, signal).catch(() => ({})), fetchTip(endpoint, signal).catch(() => 0)]);
  return { addresses: out, scripts, fees, height, endpoint, at: new Date().toISOString() };
}
