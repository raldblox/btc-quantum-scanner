import { ripemd160 } from '@noble/hashes/ripemd160';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { bech32, createBase58check } from '@scure/base';

const base58check = createBase58check(sha256);

export interface PublicKey {
  hex: string;
  compressed: boolean;
}

/** The key paid in the genesis block. Its 50 BTC reward was never added to the spendable set, so nobody can move it. */
export const GENESIS_PUBKEY =
  '04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f';
const GENESIS_REWARD_SATS = 5_000_000_000;

/** One place on chain where coins can be locked to a given public key. */
export interface KeyTarget {
  label: string;
  /** Set for output types that have an address form. */
  address?: string;
  /** Esplora script hash: SHA-256 of the output script, hex, not reversed. */
  scripthash?: string;
  /** Coins the API reports here that can never be spent, left out of every total. */
  unspendableSats?: number;
  note?: string;
}

/** Recognizes a SEC-encoded secp256k1 public key (33-byte compressed or 65-byte uncompressed hex). Format check only. */
export function parsePublicKey(input: string): PublicKey | null {
  const hex = input.trim().toLowerCase().replace(/^0x/, '');
  if (/^0[23][0-9a-f]{64}$/.test(hex)) return { hex, compressed: true };
  if (/^04[0-9a-f]{128}$/.test(hex)) return { hex, compressed: false };
  return null;
}

const hash160 = (b: Uint8Array) => ripemd160(sha256(b));

function withVersion(version: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(payload.length + 1);
  out[0] = version;
  out.set(payload, 1);
  return out;
}

/** Every mainnet output type that locks coins to this key, so all of them can be checked. */
export function keyTargets(key: PublicKey): KeyTarget[] {
  const pub = hexToBytes(key.hex);
  const h = hash160(pub);

  // P2PK: <push len> <pubkey> OP_CHECKSIG. The key itself sits in the output.
  const p2pk = new Uint8Array(pub.length + 2);
  p2pk[0] = pub.length;
  p2pk.set(pub, 1);
  p2pk[pub.length + 1] = 0xac;

  const targets: KeyTarget[] = [
    key.hex === GENESIS_PUBKEY
      ? {
          label: 'Pay-to-public-key (P2PK)',
          scripthash: bytesToHex(sha256(p2pk)),
          unspendableSats: GENESIS_REWARD_SATS,
          note: 'Leaves out the 50 BTC genesis reward, which can never be spent.',
        }
      : { label: 'Pay-to-public-key (P2PK)', scripthash: bytesToHex(sha256(p2pk)) },
    { label: 'Legacy (P2PKH)', address: base58check.encode(withVersion(0x00, h)) },
  ];

  if (key.compressed) {
    // SegWit v0 only accepts compressed keys.
    targets.push({ label: 'Native SegWit (P2WPKH)', address: bech32.encode('bc', [0, ...bech32.toWords(h)]) });
    const redeem = new Uint8Array([0x00, 0x14, ...h]);
    targets.push({ label: 'Wrapped SegWit (P2SH-P2WPKH)', address: base58check.encode(withVersion(0x05, hash160(redeem))) });
  }
  return targets;
}
