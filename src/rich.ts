import data from './data/rich.json';
import type { Status } from './exposure';
import { TYPES, typeOf } from './rings';
import { WALLETS } from './wallets';

/**
 * The largest bitcoin addresses by balance, from Blockchair's daily address dump, with the verdict each
 * one had on the snapshot date. scripts/richlist.ts rebuilds the file. The page checks an address live
 * again when it is opened.
 */
export interface RichAddress {
  address: string;
  sats: number;
  status: Status;
  rank: number;
}

const STATUS = { e: 'exposed', h: 'hidden', s: 'spent', u: 'unused', x: 'unknown' } as const;

export const RICH: RichAddress[] = (data.list as [string, number, keyof typeof STATUS, number][]).map(([address, sats, code, rank]) => ({
  address,
  sats,
  status: STATUS[code],
  rank,
}));
export const RICH_BY_ADDRESS = new Map(RICH.map((r) => [r.address, r]));

/** The snapshot date, written out: "6 December 2026". */
export const RICH_DATE = new Date(`${data.date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const RICH_SOURCE = { label: `Blockchair address dump, ${RICH_DATE}`, url: 'https://gz.blockchair.com/bitcoin/addresses/' };

/**
 * Each address type's sample wallet: its largest address, named and always pointable on the map. P2PK has
 * none, since its outputs hold bare keys, not addresses; the Satoshi-era keys stand in there.
 */
export const SAMPLES = new Set<string>();
{
  const seen = new Set<number>([0]);
  const named = new Set(WALLETS.map((w) => w.input));
  for (const r of RICH) {
    const type = typeOf(r.address);
    if (type === null || seen.has(type) || named.has(r.address)) continue;
    seen.add(type);
    SAMPLES.add(r.address);
  }
}

export function richName(r: RichAddress): string {
  const type = typeOf(r.address);
  return SAMPLES.has(r.address) && type !== null ? `Largest ${TYPES[type]!.label} address` : `Top address #${r.rank.toLocaleString('en-US')}`;
}

export function richNote(r: RichAddress): string {
  return `Number ${r.rank.toLocaleString('en-US')} by balance among all bitcoin addresses on ${RICH_DATE}. Owner not identified.`;
}
