import { describe, expect, it } from 'vitest';
import { parseAddress } from '../src/address';
import { assess, type AddressInfo } from '../src/exposure';
import { buildPlan, inputVbytes } from '../src/plan';
import type { Scanned, ScanResult } from '../src/walletscan';
import { parseWalletInput } from '../src/xpub';

const stats = (funded: number, fundedSum: number, spent: number, spentSum: number) => ({
  funded_txo_count: funded,
  funded_txo_sum: fundedSum,
  spent_txo_count: spent,
  spent_txo_sum: spentSum,
  tx_count: funded + spent,
});
const empty = stats(0, 0, 0, 0);
function addr(address: string, info: AddressInfo, chain: number, index: number): Scanned {
  const p = parseAddress(address);
  const verdict = assess(p, info);
  const bal = verdict.balanceSats;
  return { address, type: p.type, script: 'wpkh', chain, index, info, verdict, utxos: bal ? [{ txid: 'a'.repeat(64), vout: 0, value: bal, confirmed: true }] : [] };
}
const ZPUB = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';

const scan: ScanResult = {
  addresses: [
    // Spent before, 0.5 BTC left: exposed.
    addr('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', { chain_stats: stats(2, 1.5e8, 1, 1e8), mempool_stats: empty }, 0, 0),
    // Never spent, 2 deposits: hidden but reused.
    addr('bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g', { chain_stats: stats(2, 2e8, 0, 0), mempool_stats: empty }, 0, 1),
    // Emptied: exposed, empty.
    addr('bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el', { chain_stats: stats(1, 1e6, 1, 1e6), mempool_stats: empty }, 1, 0),
  ],
  scripts: ['wpkh'],
  fees: { 2: 20, 6: 8, 144: 2 },
  height: 900000,
  endpoint: 'https://example.org/api',
  at: '2026-12-07T00:00:00Z',
};

describe('wallet plan', () => {
  it('splits exposed from hidden coins and adds them up', () => {
    const p = buildPlan(scan, parseWalletInput(ZPUB), 'no');
    expect(p.totals).toMatchObject({ sats: 2.5e8, exposedSats: 0.5e8, hiddenSats: 2e8, used: 3, reused: 2, exposedEmpty: 1 });
    expect(p.exposed.map((g) => g.why)).toEqual(['spent-before']);
    expect(p.fees).toEqual({ low: 2, normal: 8, fast: 20 });
  });
  it('sends coins to a new seed only when the xpub may be known', () => {
    expect(buildPlan(scan, parseWalletInput(ZPUB), 'no').newSeed).toBe(false);
    expect(buildPlan(scan, parseWalletInput(ZPUB), 'unsure').newSeed).toBe(true);
    const shared = buildPlan(scan, parseWalletInput(ZPUB), 'yes');
    expect(shared.findings[0]!.level).toBe('high');
    expect(shared.findings.some((f) => /xpub has been shared/.test(f.title))).toBe(true);
  });
  it('prices one P2WPKH input at 68 vB', () => {
    expect(inputVbytes('p2wpkh')).toBe(68);
    const p = buildPlan(scan, parseWalletInput(ZPUB), 'no');
    expect(p.cost.separate.vb).toBe(Math.ceil(10.5 + 68 + 31));
  });
  it('flags addresses holding several deposits', () => {
    const p = buildPlan(scan, parseWalletInput(ZPUB), 'no');
    expect(p.findings.some((f) => f.title === 'Addresses holding several deposits')).toBe(true);
  });
});
