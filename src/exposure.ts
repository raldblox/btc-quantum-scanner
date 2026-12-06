import type { ParsedAddress } from './address';

/** The subset of an Esplora / mempool.space `/address/:addr` response this scanner reads. */
export interface TxoStats {
  funded_txo_count: number;
  funded_txo_sum: number;
  spent_txo_count: number;
  spent_txo_sum: number;
  tx_count: number;
}

export interface AddressInfo {
  chain_stats: TxoStats;
  mempool_stats: TxoStats;
  /** The balance worked out from exact values, when the lookup had them (see esplora.ts). */
  balanceSats?: number;
}

/**
 * exposed: coins sit under a public key (or script) that is already published.
 * hidden: only a hash is published; the key stays hidden until the next spend.
 * spent: empty, but the key is published, so the address must never be reused.
 * unused: nothing has happened here.
 * unknown: a witness version this scanner cannot reason about.
 */
export type Status = 'exposed' | 'hidden' | 'spent' | 'unused' | 'unknown';

export interface Assessment {
  status: Status;
  balanceSats: number;
  exposedSats: number;
  /** Why the scanner reached this status, in plain words. */
  reason: string;
  /** What the holder should do about it. */
  action: string;
  /** For a public key: the balance found under each output type that locks to it. */
  parts?: { label: string; address?: string; note?: string; balanceSats: number }[];
  /** On-chain totals behind the verdict, confirmed and pending together. */
  activity?: Activity;
  /** How the key became public, when it has: written in an output, part of the address, or shown by a spend (confirmed or waiting in the mempool). */
  revealedBy?: 'output' | 'address' | 'spend' | 'mempool';
}

/** What the chain shows for an address, or for every output type of a key added together. */
export interface Activity {
  receivedSats: number;
  sentSats: number;
  /** Outputs paid in, and how many of them have been spent. */
  outputs: number;
  spentOutputs: number;
  txs: number;
  pendingTxs: number;
}

export function activityOf(infos: AddressInfo[]): Activity {
  const a: Activity = { receivedSats: 0, sentSats: 0, outputs: 0, spentOutputs: 0, txs: 0, pendingTxs: 0 };
  for (const { chain_stats: c, mempool_stats: m } of infos) {
    a.receivedSats += c.funded_txo_sum + m.funded_txo_sum;
    a.sentSats += c.spent_txo_sum + m.spent_txo_sum;
    a.outputs += c.funded_txo_count + m.funded_txo_count;
    a.spentOutputs += c.spent_txo_count + m.spent_txo_count;
    a.txs += c.tx_count;
    a.pendingTxs += m.tx_count;
  }
  return a;
}

export const FRESH ='To put the key back behind a hash, send the full balance in one transaction to a fresh, never-used bc1q… address, and never receive to this address again.';

const balanceOf = (info: AddressInfo) => {
  if (info.balanceSats !== undefined) return info.balanceSats;
  const c = info.chain_stats;
  const m = info.mempool_stats;
  return Math.max(0, c.funded_txo_sum - c.spent_txo_sum + m.funded_txo_sum - m.spent_txo_sum);
};
const spentCount = (info: AddressInfo) => info.chain_stats.spent_txo_count + info.mempool_stats.spent_txo_count;
const txCount = (info: AddressInfo) => info.chain_stats.tx_count + info.mempool_stats.tx_count;

export interface KeyPart {
  label: string;
  address?: string;
  /** True for the pay-to-public-key output, which puts the key itself on chain. */
  bareKey: boolean;
  info: AddressInfo;
  unspendableSats?: number;
  note?: string;
}

/** Verdict for a raw public key, across every output type that can lock coins to it. */
export function assessKey(parts: KeyPart[]): Assessment {
  const v = keyVerdict(parts);
  const inBareOutput = parts.some((p) => p.bareKey && txCount(p.info) > 0);
  const shown = v.status === 'exposed' || v.status === 'spent' ? (inBareOutput ? 'output' : 'spend') : undefined;
  return { ...v, activity: activityOf(parts.map((p) => p.info)), ...(shown && { revealedBy: shown }) };
}

function keyVerdict(parts: KeyPart[]): Assessment {
  const rows = parts.map((p) => ({
    label: p.label,
    address: p.address,
    note: p.note,
    balanceSats: Math.max(0, balanceOf(p.info) - (p.unspendableSats ?? 0)),
  }));
  const balanceSats = rows.reduce((sum, r) => sum + r.balanceSats, 0);
  const inBareOutput = parts.some((p) => p.bareKey && txCount(p.info) > 0);
  const published = inBareOutput || parts.some((p) => spentCount(p.info) > 0);
  const used = parts.some((p) => txCount(p.info) > 0);
  const where = inBareOutput ? 'it sits inside a pay-to-public-key output' : 'an earlier spend revealed it';

  if (published && balanceSats > 0) {
    return {
      status: 'exposed',
      balanceSats,
      exposedSats: balanceSats,
      reason: `This key is already public on chain (${where}), so every coin locked to it is exposed, whatever address type holds it.`,
      action:
        'Whoever holds the private key can put these coins back behind a hash by moving them to a fresh, never-used bc1q… address. Coins nobody moves stay exposed for as long as they sit.',
      parts: rows,
    };
  }
  if (published) {
    return {
      status: 'spent',
      balanceSats,
      exposedSats: 0,
      reason: `Empty. The key is public (${where}).`,
      action: 'Never send coins to any address made from this key.',
      parts: rows,
    };
  }
  if (balanceSats > 0) {
    return {
      status: 'hidden',
      balanceSats,
      exposedSats: 0,
      reason: 'This key has not appeared on chain yet, so nothing on chain exposes it.',
      action: 'Keep the public key to yourself, and move everything in one transaction when you spend.',
      parts: rows,
    };
  }
  return {
    status: used ? 'spent' : 'unused',
    balanceSats,
    exposedSats: 0,
    reason: used ? 'Empty.' : 'No coins have ever been sent to this key.',
    action: 'Nothing to do.',
    parts: rows,
  };
}

export function assess(parsed: ParsedAddress, info: AddressInfo): Assessment {
  const v = addressVerdict(parsed, info);
  const shown =
    v.status !== 'exposed' && v.status !== 'spent'
      ? undefined
      : parsed.type === 'p2tr'
        ? 'address'
        : info.mempool_stats.spent_txo_count > 0 && info.chain_stats.spent_txo_count === 0
          ? 'mempool'
          : 'spend';
  return { ...v, activity: activityOf([info]), ...(shown && { revealedBy: shown }) };
}

function addressVerdict(parsed: ParsedAddress, info: AddressInfo): Assessment {
  const m = info.mempool_stats;
  const balanceSats = balanceOf(info);
  const hasSpent = spentCount(info) > 0;
  const spendingNow = m.spent_txo_count > 0;
  const used = txCount(info) > 0;

  if (parsed.type === 'witness-unknown') {
    return {
      status: 'unknown',
      balanceSats,
      exposedSats: 0,
      reason: 'This witness version is not defined yet, so its exposure cannot be assessed.',
      action: 'Check with your wallet vendor what this address type is.',
    };
  }

  if (parsed.type === 'p2tr') {
    // A Taproot address encodes its output key directly, so the key is public from the first deposit.
    return balanceSats > 0
      ? {
          status: 'exposed',
          balanceSats,
          exposedSats: balanceSats,
          reason: 'Taproot addresses contain the public key itself, so it has been public since the first deposit.',
          action: `${FRESH} Taproot stays exposed until a quantum-safe output type (such as BIP-360 P2MR) is live.`,
        }
      : {
          status: used ? 'spent' : 'unused',
          balanceSats,
          exposedSats: 0,
          reason: 'Empty. The public key is still part of the address.',
          action: 'Do not receive to this address again.',
        };
  }

  const script = parsed.type === 'p2sh' || parsed.type === 'p2wsh';

  if (hasSpent && balanceSats > 0) {
    return {
      status: 'exposed',
      balanceSats,
      exposedSats: balanceSats,
      reason: spendingNow
        ? 'A spend from this address is waiting in the mempool, so its key is public right now, and coins remain behind it.'
        : script
          ? 'This address has spent before. That published its script, which almost always contains public keys, and coins are still here.'
          : 'This address has spent before, which published its public key, and coins are still here (address reuse).',
      action: FRESH,
    };
  }

  if (hasSpent) {
    return {
      status: 'spent',
      balanceSats,
      exposedSats: 0,
      reason: script ? 'Empty. Its script, and the keys in it, are public.' : 'Empty. Its public key is public.',
      action: 'Do not receive to this address again: anything sent here would sit under a known key.',
    };
  }

  if (balanceSats > 0) {
    return {
      status: 'hidden',
      balanceSats,
      exposedSats: 0,
      reason:
        'Never spent from, so only a hash of the key is public. An attacker who can break the signature curve has nothing to work on while the coins sit still, unless the same key was published somewhere else (check it by public key).',
      action: 'Nothing to do while it sits. When you spend, move the whole balance in one transaction, with any change going to a fresh address.',
    };
  }

  return {
    status: 'unused',
    balanceSats,
    exposedSats: 0,
    reason: 'No transactions.',
    action: 'Nothing to do.',
  };
}

export interface Summary {
  totalSats: number;
  exposedSats: number;
  hiddenSats: number;
  exposedShare: number;
  addressesExposed: number;
}

export function summarize(results: Assessment[]): Summary {
  let totalSats = 0;
  let exposedSats = 0;
  let hiddenSats = 0;
  let addressesExposed = 0;
  for (const r of results) {
    totalSats += r.balanceSats;
    exposedSats += r.exposedSats;
    if (r.status === 'hidden') hiddenSats += r.balanceSats;
    if (r.status === 'exposed') addressesExposed += 1;
  }
  return { totalSats, exposedSats, hiddenSats, exposedShare: totalSats ? exposedSats / totalSats : 0, addressesExposed };
}

/** Formats satoshis as BTC with trailing zeros removed (e.g. 150000000 → "1.5"). */
export function formatBtc(sats: number): string {
  const whole = Math.floor(sats / 1e8);
  const frac = String(sats % 1e8).padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole.toLocaleString('en-US')}.${frac}` : whole.toLocaleString('en-US');
}
