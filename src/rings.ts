import { parseAddress } from './address';
import { parsePublicKey } from './pubkey';

/** The map's rings: one per output type, oldest at the center. */
export const RINGS = [
  { label: 'P2PK', name: 'Pay-to-public-key', year: '2009', r: 3, keyOnChain: true },
  { label: 'P2PKH', name: 'Legacy, 1…', year: '2009', r: 5.5, keyOnChain: false },
  { label: 'P2SH', name: 'Script, 3…', year: '2012', r: 8, keyOnChain: false },
  { label: 'SegWit', name: 'Native SegWit, bc1q…', year: '2017', r: 10.5, keyOnChain: false },
  { label: 'Taproot', name: 'Taproot, bc1p…', year: '2021', r: 13, keyOnChain: true },
] as const;

/** The ring an input belongs on: its output type. A public key sits on P2PK, where keys are written in full. */
export function ringOf(input: string): number | null {
  if (parsePublicKey(input)) return 0;
  try {
    const t = parseAddress(input).type;
    return t === 'p2pkh' ? 1 : t === 'p2sh' ? 2 : t === 'p2wpkh' || t === 'p2wsh' ? 3 : 4;
  } catch {
    return null;
  }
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
