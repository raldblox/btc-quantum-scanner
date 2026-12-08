/**
 * The attack, worked out for one wallet: where its public key sits on chain, proof that it is a point on
 * Bitcoin's curve, and the arithmetic of reversing it, classically and with Shor's algorithm. Every figure is
 * computed here from a formula, or quoted from the paper linked beside it.
 */
import { schnorr, secp256k1 } from '@noble/curves/secp256k1';
import { bech32m } from '@scure/base';
import { fetchTxs, type ChainTx } from './esplora';

/** secp256k1, from SEC 2 v2 (Certicom, 2010), section 2.4.1. */
export const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
export const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
export const SEC2 = 'https://www.secg.org/sec2-v2.pdf';

export interface KeyEvidence {
  /** The public key, compressed or uncompressed, as it appears on chain. */
  hex: string;
  x: bigint;
  y: bigint;
  /** y² − x³ − 7 mod p: zero for a point on the curve. */
  residue: bigint;
  /** Where it was found, in words, and the transaction when there is one. */
  where: string;
  txid?: string;
  height?: number;
  time?: number;
}

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const mod = (a: bigint) => ((a % P) + P) % P;

function evidence(hex: string, where: string, tx?: ChainTx, xOnly = false): KeyEvidence {
  const pt = xOnly ? schnorr.utils.lift_x(BigInt(`0x${hex}`)) : secp256k1.ProjectivePoint.fromHex(hex);
  const { x, y } = pt.toAffine();
  return {
    hex,
    x,
    y,
    residue: mod(y * y - x * x * x - 7n),
    where,
    txid: tx?.txid,
    height: tx?.status.block_height,
    time: tx?.status.block_time,
  };
}

/** A 33- or 65-byte public key, as a spend publishes it. */
const isKey = (s: string | undefined): s is string => !!s && /^(0[23][0-9a-f]{64}|04[0-9a-f]{128})$/.test(s);

/**
 * Finds the public key of one exposed address on chain. A pay-to-public-key output holds it in the output; a
 * Taproot address is it; anything else published it in the input of an earlier spend.
 */
export async function findKey(
  endpoint: string,
  a: { address: string; type: string; scripthash?: string },
  signal?: AbortSignal,
): Promise<KeyEvidence | null> {
  if (a.type === 'p2pk') {
    const txs = a.scripthash ? await fetchTxs(endpoint, a.scripthash, signal) : [];
    const first = [...txs].reverse().find((t) => t.status.confirmed) ?? txs[0];
    return evidence(a.address, 'Written in the output of a pay-to-public-key transaction.', first);
  }
  if (a.type === 'p2tr') {
    const { words } = bech32m.decode(a.address as `${string}1${string}`);
    const program = toHex(bech32m.fromWords(words.slice(1)));
    return evidence(`${program}`, 'It is the Taproot address itself: the 32 bytes after bc1p are the key.', undefined, true);
  }
  const txs = await fetchTxs(endpoint, a.address, signal);
  for (const tx of [...txs].reverse()) {
    for (const vin of tx.vin) {
      if (vin.prevout?.scriptpubkey_address !== a.address) continue;
      const fromWitness = vin.witness?.length === 2 ? vin.witness[1] : undefined;
      const fromSig = vin.scriptsig_asm?.split(' ').pop();
      const hex = isKey(fromWitness) ? fromWitness : isKey(fromSig) ? fromSig : undefined;
      if (hex) return evidence(hex, 'Published in the input of a transaction that spent from this address.', tx);
    }
  }
  return null;
}

/** Times the easy direction, private key to public key, in this browser. Milliseconds per key. */
export function timeForward(runs = 24): number {
  const keys = Array.from({ length: runs }, () => secp256k1.utils.randomPrivateKey());
  secp256k1.getPublicKey(keys[0]!); // warm up
  const t = performance.now();
  for (const k of keys) secp256k1.getPublicKey(k);
  return (performance.now() - t) / runs;
}

/**
 * Pollard's rho, the best known classical attack on a generic elliptic curve, takes about √(πn/4) group
 * operations (Pollard 1978; van Oorschot and Wiener 1999 for the parallel version).
 */
export function classicalYears(opsPerSecond = 1e18): { ops: number; years: number; universes: number } {
  const ops = Math.sqrt((Math.PI * Number(N)) / 4);
  const years = ops / opsPerSecond / (365.25 * 24 * 3600);
  return { ops, years, universes: years / 13.8e9 };
}

/** Logical qubits for Shor's algorithm on an n-bit curve: 9n + 2⌈log₂ n⌉ + 10 (Roetteler, Naehrig, Svore, Lauter 2017). */
export const roettelerQubits = (n = 256) => 9 * n + 2 * Math.ceil(Math.log2(n)) + 10;

export const SOURCES = {
  roetteler: { label: 'Roetteler et al., 2017', url: 'https://arxiv.org/abs/1706.06752' },
  litinski: { label: 'Litinski, 2023', url: 'https://arxiv.org/abs/2306.08585' },
  google: { label: 'Google Quantum AI et al., 2026', url: 'https://arxiv.org/abs/2603.28846' },
  shor: { label: 'Shor, 1995', url: 'https://arxiv.org/abs/quant-ph/9508027' },
  grover: { label: 'Grover, 1996', url: 'https://arxiv.org/abs/quant-ph/9605043' },
  vow: { label: 'van Oorschot and Wiener, 1999', url: 'https://doi.org/10.1007/PL00003816' },
  ibm: { label: 'IBM and University of Chicago, 2026', url: 'https://newsroom.ibm.com/2026-07-30-ibm-and-the-university-of-chicago-demonstrate-quantum-advantage,-establishing-trusted-quantum-computation-on-logical-circuits' },
};

/** Writes a large number as m × 10^e, for the page. */
export function sci(v: number, digits = 2): string {
  const [m, e] = v.toExponential(digits - 1).split('e');
  return `${m} × 10${String(Number(e)).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]!).replace('-', '⁻')}`;
}
