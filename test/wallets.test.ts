import { describe, expect, it } from 'vitest';
import { parseAddress } from '../src/address';
import { ringOf, typeOf } from '../src/rings';
import { parsePublicKey } from '../src/pubkey';
import { WALLETS } from '../src/wallets';

describe('map wallets', () => {
  it('are all valid mainnet addresses or public keys', () => {
    for (const w of WALLETS) {
      if (parsePublicKey(w.input)) continue;
      expect(parseAddress(w.input).network, w.name).toBe('mainnet');
    }
  });

  it('know their output type', () => {
    expect(typeOf(WALLETS.find((w) => w.name.startsWith('Satoshi: block 1'))!.input)).toBe(0);
    expect(typeOf('1FeexV6bAHb8ybZjqQMjJrcCrHGW9sb6uF')).toBe(1);
    expect(typeOf('34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo')).toBe(2);
    expect(typeOf('bc1ql49ydapnjafl5t2cp9zqpjwe6pdgmxy98859v2')).toBe(3);
    expect(typeOf('bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0')).toBe(4);
  });

  it('sit on the ring of how long their key has been public', () => {
    const block1 = WALLETS.find((w) => w.name.startsWith('Satoshi: block 1'))!.input;
    expect(ringOf(block1)).toBe(0);
    expect(ringOf(block1, 'unused')).toBe(2);
    expect(ringOf('bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0')).toBe(0);
    expect(ringOf('1FeexV6bAHb8ybZjqQMjJrcCrHGW9sb6uF')).toBe(2);
    expect(ringOf('1FeexV6bAHb8ybZjqQMjJrcCrHGW9sb6uF', 'hidden')).toBe(2);
    expect(ringOf('1FeexV6bAHb8ybZjqQMjJrcCrHGW9sb6uF', 'exposed')).toBe(1);
    expect(ringOf('34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo', 'spent')).toBe(1);
    expect(ringOf('not an address')).toBeNull();
  });

  it('are listed once each', () => {
    expect(new Set(WALLETS.map((w) => w.input)).size).toBe(WALLETS.length);
  });
});
