import { describe, expect, it } from 'vitest';
import { GENESIS_PUBKEY, keyTargets, parsePublicKey } from '../src/pubkey';

const BLOCK1_KEY =
  '0496b538e853519c726a2c91e61ec11600ae1390813a627c66fb8be7947be63c52da7589379515d4e0a604f8141781e62294721166bf621e73a82cbf2342c858ee';
// Public key of private key 1, the generator point.
const G = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';

describe('public keys', () => {
  it('recognizes compressed and uncompressed keys and nothing else', () => {
    expect(parsePublicKey(G)).toEqual({ hex: G, compressed: true });
    expect(parsePublicKey(`0x${BLOCK1_KEY.toUpperCase()}`)).toEqual({ hex: BLOCK1_KEY, compressed: false });
    expect(parsePublicKey('05' + G.slice(2))).toBeNull();
    expect(parsePublicKey(G.slice(0, -2))).toBeNull();
  });

  it('derives the genesis address from the genesis key', () => {
    const t = keyTargets(parsePublicKey(GENESIS_PUBKEY)!);
    expect(t.map((x) => x.address ?? null)).toEqual([null, '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa']);
  });

  it('hashes the P2PK script the way Esplora indexes it', () => {
    expect(keyTargets(parsePublicKey(BLOCK1_KEY)!)[0]!.scripthash).toBe('348dc4a6a27203ca9acb1c9073872fff5c7c837e794c82f1249ffebe11710dcc');
  });

  it('derives every SegWit form of a compressed key', () => {
    expect(keyTargets(parsePublicKey(G)!).map((x) => x.address ?? null)).toEqual([
      null,
      '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH',
      'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      '3JvL6Ymt8MVWiCNHC7oWU6nLeHNJKLZGLN',
    ]);
  });

  it('marks the genesis reward as unspendable and no other key', () => {
    expect(keyTargets(parsePublicKey(GENESIS_PUBKEY)!)[0]!.unspendableSats).toBe(5_000_000_000);
    expect(keyTargets(parsePublicKey(BLOCK1_KEY)!)[0]!.unspendableSats).toBeUndefined();
  });
});
