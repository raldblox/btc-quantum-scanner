import { parseAddress } from './address';
import type { Status } from './exposure';
import { parsePublicKey } from './pubkey';

/** Bitcoin's output types, oldest first. The map shows a wallet's type in its label, not its ring. */
export const TYPES = [
  { label: 'P2PK', name: 'Pay-to-public-key', year: '2009', keyOnChain: true },
  { label: 'P2PKH', name: 'Legacy, 1…', year: '2009', keyOnChain: false },
  { label: 'P2SH', name: 'Script, 3…', year: '2012', keyOnChain: false },
  { label: 'SegWit', name: 'Native SegWit, bc1q…', year: '2017', keyOnChain: false },
  { label: 'Taproot', name: 'Taproot, bc1p…', year: '2021', keyOnChain: true },
] as const;

/** The output type of an address, or P2PK for a bare public key. */
export function typeOf(input: string): number | null {
  if (parsePublicKey(input)) return 0;
  try {
    const t = parseAddress(input).type;
    return t === 'p2pkh' ? 1 : t === 'p2sh' ? 2 : t === 'p2wpkh' || t === 'p2wsh' ? 3 : 4;
  } catch {
    return null;
  }
}

/**
 * The map's rings: how long an attacker would have to break the key. Close enough together that a
 * lifted wallet raises its neighbors.
 *
 * - Public from the start: the output itself holds the key (P2PK, Taproot), so the time is unlimited.
 * - Revealed by spending: a hashed address whose key a spend or a reused address has already shown.
 * - Still hashed: the key appears only when the coins move, leaving the minutes before the next block.
 */
export const RINGS = [
  { label: 'Public from the start', short: 'Long exposure', r: 3, keyOnChain: true },
  { label: 'Revealed by spending', short: 'Long exposure', r: 4.4, keyOnChain: true },
  { label: 'Still hashed', short: 'Short exposure', r: 5.8, keyOnChain: false },
] as const;

/**
 * The ring an input belongs on, from its type and, once checked, its status. A hashed address waits on
 * the outer ring until a check shows its key; a public key stays inside unless it never reached the chain.
 */
export function ringOf(input: string, status?: Status): number | null {
  const type = typeOf(input);
  if (type === null) return null;
  const revealed = status === 'exposed' || status === 'spent';
  if (parsePublicKey(input)) return status === 'hidden' || status === 'unused' ? 2 : 0;
  if (TYPES[type]!.keyOnChain) return 0;
  return revealed ? 1 : 2;
}

/** One spelling per key or address, so the same wallet is never drawn twice. */
export function normalize(input: string): string {
  const key = parsePublicKey(input);
  if (key) return key.hex;
  try {
    return parseAddress(input).address;
  } catch {
    return input;
  }
}
