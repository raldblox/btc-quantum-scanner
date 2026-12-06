import { describe, expect, it } from 'vitest';
import { parseAddress } from '../src/address';
import { assess, assessKey, formatBtc, summarize, type AddressInfo, type TxoStats } from '../src/exposure';

const zero: TxoStats = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 0 };
const info = (chain: Partial<TxoStats>, mempool: Partial<TxoStats> = {}): AddressInfo => ({
  chain_stats: { ...zero, ...chain },
  mempool_stats: { ...zero, ...mempool },
});

const p2wpkh = parseAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4');
const p2wsh = parseAddress('bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3');
const p2tr = parseAddress('bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0');

describe('assess (addresses)', () => {
  it('treats a never-spent key-hash address as hidden', () => {
    const a = assess(p2wpkh, info({ funded_txo_count: 1, funded_txo_sum: 50_000, tx_count: 1 }));
    expect(a).toMatchObject({ status: 'hidden', balanceSats: 50_000, exposedSats: 0 });
  });

  it('flags coins left on an address that has spent before (reuse)', () => {
    const a = assess(p2wpkh, info({ funded_txo_count: 2, funded_txo_sum: 80_000, spent_txo_count: 1, spent_txo_sum: 30_000, tx_count: 3 }));
    expect(a).toMatchObject({ status: 'exposed', balanceSats: 50_000, exposedSats: 50_000 });
  });

  it('flags a spend waiting in the mempool', () => {
    const a = assess(
      p2wpkh,
      info({ funded_txo_count: 2, funded_txo_sum: 80_000, tx_count: 2 }, { spent_txo_count: 1, spent_txo_sum: 30_000, tx_count: 1 }),
    );
    expect(a.status).toBe('exposed');
    expect(a.reason).toMatch(/mempool/);
  });

  it('marks a fully spent address so it is never reused', () => {
    const a = assess(p2wsh, info({ funded_txo_count: 1, funded_txo_sum: 10_000, spent_txo_count: 1, spent_txo_sum: 10_000, tx_count: 2 }));
    expect(a).toMatchObject({ status: 'spent', exposedSats: 0 });
  });

  it('treats every funded Taproot address as exposed, even if never spent', () => {
    const a = assess(p2tr, info({ funded_txo_count: 1, funded_txo_sum: 25_000, tx_count: 1 }));
    expect(a).toMatchObject({ status: 'exposed', exposedSats: 25_000 });
  });

  it('reports an untouched address as unused', () => {
    expect(assess(p2wpkh, info({})).status).toBe('unused');
  });
});

describe('assessKey (public keys)', () => {
  it('treats every coin under a key published in a P2PK output as exposed', () => {
    const a = assessKey([
      { label: 'P2PK', bareKey: true, info: info({ funded_txo_count: 1, funded_txo_sum: 5_000_000_000, tx_count: 1 }) },
      { label: 'P2PKH', address: '1A', bareKey: false, info: info({ funded_txo_count: 3, funded_txo_sum: 700, tx_count: 3 }) },
    ]);
    expect(a).toMatchObject({ status: 'exposed', balanceSats: 5_000_000_700, exposedSats: 5_000_000_700 });
    expect(a.parts?.map((p) => p.balanceSats)).toEqual([5_000_000_000, 700]);
  });

  it('leaves unspendable coins out of the total', () => {
    const a = assessKey([
      { label: 'P2PK', bareKey: true, unspendableSats: 5_000_000_000, info: info({ funded_txo_count: 2, funded_txo_sum: 5_001_000_000, tx_count: 2 }) },
    ]);
    expect(a).toMatchObject({ status: 'exposed', balanceSats: 1_000_000 });
  });

  it('calls a key hidden when it has never appeared on chain', () => {
    const a = assessKey([
      { label: 'P2PK', bareKey: true, info: info({}) },
      { label: 'P2WPKH', address: 'bc1q', bareKey: false, info: info({ funded_txo_count: 1, funded_txo_sum: 900, tx_count: 1 }) },
    ]);
    expect(a).toMatchObject({ status: 'hidden', exposedSats: 0 });
  });
});

describe('summarize and formatBtc', () => {
  it('adds up exposed and hidden balances', () => {
    const s = summarize([
      assess(p2wpkh, info({ funded_txo_count: 1, funded_txo_sum: 300, tx_count: 1 })),
      assess(p2wpkh, info({ funded_txo_count: 2, funded_txo_sum: 200, spent_txo_count: 1, spent_txo_sum: 100, tx_count: 3 })),
    ]);
    expect(s).toEqual({ totalSats: 400, exposedSats: 100, hiddenSats: 300, exposedShare: 0.25, addressesExposed: 1 });
  });

  it('formats satoshis as BTC', () => {
    expect(formatBtc(150_000_000)).toBe('1.5');
    expect(formatBtc(1)).toBe('0.00000001');
    expect(formatBtc(2_100_000_000_000_000)).toBe('21,000,000');
  });
});

describe('analysis details', () => {
  it('adds up confirmed and pending activity', () => {
    const a = assess(
      p2wpkh,
      info({ funded_txo_count: 2, funded_txo_sum: 80_000, spent_txo_count: 1, spent_txo_sum: 30_000, tx_count: 3 }, { funded_txo_count: 1, funded_txo_sum: 5_000, tx_count: 1 }),
    );
    expect(a.activity).toEqual({ receivedSats: 85_000, sentSats: 30_000, outputs: 3, spentOutputs: 1, txs: 3, pendingTxs: 1 });
  });

  it('says how the key became public', () => {
    expect(assess(p2wpkh, info({ funded_txo_count: 1, funded_txo_sum: 50_000, tx_count: 1 })).revealedBy).toBeUndefined();
    expect(assess(p2tr, info({ funded_txo_count: 1, funded_txo_sum: 50_000, tx_count: 1 })).revealedBy).toBe('address');
    expect(assess(p2wpkh, info({ funded_txo_count: 2, funded_txo_sum: 80_000, spent_txo_count: 1, spent_txo_sum: 30_000, tx_count: 3 })).revealedBy).toBe('spend');
    expect(
      assess(p2wpkh, info({ funded_txo_count: 2, funded_txo_sum: 80_000, tx_count: 2 }, { spent_txo_count: 1, spent_txo_sum: 30_000, tx_count: 1 })).revealedBy,
    ).toBe('mempool');
    const bare = assessKey([{ label: 'P2PK', bareKey: true, info: info({ funded_txo_count: 1, funded_txo_sum: 5e9, tx_count: 1 }) }]);
    expect(bare.revealedBy).toBe('output');
  });
});
