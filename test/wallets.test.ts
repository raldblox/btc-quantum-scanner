import { describe, expect, it } from 'vitest';
import { parseAddress } from '../src/address';
import { ringOf } from '../src/rings';
import { parsePublicKey } from '../src/pubkey';
import { WALLETS } from '../src/wallets';

describe('map wallets', () => {
  it('are all valid mainnet addresses or public keys', () => {
    for (const w of WALLETS) {
      if (parsePublicKey(w.input)) continue;
      expect(parseAddress(w.input).network, w.name).toBe('mainnet');
    }
  });

  it('land on the ring of their own output type', () => {
    const ring = (i: string) => ringOf(i);
    expect(ring(WALLETS.find((w) => w.name.startsWith('Satoshi: block 1'))!.input)).toBe(0);
    expect(ring('1FeexV6bAHb8ybZjqQMjJrcCrHGW9sb6uF')).toBe(1);
    expect(ring('34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo')).toBe(2);
    expect(ring('bc1ql49ydapnjafl5t2cp9zqpjwe6pdgmxy98859v2')).toBe(3);
    expect(ring('bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0')).toBe(4);
  });

  it('are listed once each', () => {
    expect(new Set(WALLETS.map((w) => w.input)).size).toBe(WALLETS.length);
  });
});
