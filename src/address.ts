import { sha256 } from '@noble/hashes/sha256';
import { bech32, bech32m, createBase58check } from '@scure/base';

export type Network = 'mainnet' | 'testnet' | 'regtest';

/** Output types that can be written as an address. Bare P2PK has no address form. */
export type AddressType = 'p2pkh' | 'p2sh' | 'p2wpkh' | 'p2wsh' | 'p2tr' | 'witness-unknown';

export interface ParsedAddress {
  address: string;
  network: Network;
  type: AddressType;
}

export class AddressError extends Error {}

const base58check = createBase58check(sha256);

const BASE58_VERSIONS: Record<number, { network: Network; type: AddressType }> = {
  0x00: { network: 'mainnet', type: 'p2pkh' },
  0x05: { network: 'mainnet', type: 'p2sh' },
  0x6f: { network: 'testnet', type: 'p2pkh' },
  0xc4: { network: 'testnet', type: 'p2sh' },
};

const SEGWIT_HRPS: Record<string, Network> = { bc: 'mainnet', tb: 'testnet', bcrt: 'regtest' };

/** Parse and checksum-validate a Bitcoin address. Throws AddressError when it is not one. */
export function parseAddress(input: string): ParsedAddress {
  const address = input.trim();
  if (address === '') throw new AddressError('Empty address');
  if (/^(bc|tb|bcrt)1/i.test(address)) return parseSegwit(address);
  return parseBase58(address);
}

function parseBase58(address: string): ParsedAddress {
  let payload: Uint8Array;
  try {
    payload = base58check.decode(address);
  } catch {
    throw new AddressError('Not a valid Bitcoin address (bad checksum or characters)');
  }
  const version = payload[0];
  const kind = version === undefined ? undefined : BASE58_VERSIONS[version];
  if (!kind || payload.length !== 21) throw new AddressError('Unknown legacy address version');
  return { address, ...kind };
}

function parseSegwit(address: string): ParsedAddress {
  if (address !== address.toLowerCase() && address !== address.toUpperCase()) {
    throw new AddressError('Mixed-case SegWit address');
  }
  const lower = address.toLowerCase() as `${string}1${string}`;
  const network = SEGWIT_HRPS[lower.slice(0, lower.lastIndexOf('1'))];
  if (!network) throw new AddressError('Unknown address prefix');

  // Version 0 uses bech32 (BIP-173); versions 1+ use bech32m (BIP-350).
  let words: number[] | undefined;
  let usedBech32m = false;
  try {
    words = bech32.decode(lower).words;
  } catch {
    try {
      words = bech32m.decode(lower).words;
      usedBech32m = true;
    } catch {
      throw new AddressError('Not a valid SegWit address (bad checksum)');
    }
  }

  const version = words[0];
  if (version === undefined || version > 16) throw new AddressError('Invalid witness version');
  if ((version === 0) === usedBech32m) throw new AddressError('Wrong checksum type for witness version');

  let program: Uint8Array;
  try {
    program = bech32.fromWords(words.slice(1));
  } catch {
    throw new AddressError('Invalid witness program');
  }
  if (program.length < 2 || program.length > 40) throw new AddressError('Invalid witness program length');

  if (version === 0) {
    if (program.length === 20) return { address: lower, network, type: 'p2wpkh' };
    if (program.length === 32) return { address: lower, network, type: 'p2wsh' };
    throw new AddressError('Invalid version 0 program length');
  }
  if (version === 1 && program.length === 32) return { address: lower, network, type: 'p2tr' };
  return { address: lower, network, type: 'witness-unknown' };
}

export const TYPE_LABELS: Record<AddressType, string> = {
  p2pkh: 'Legacy (P2PKH)',
  p2sh: 'Script hash (P2SH)',
  p2wpkh: 'Native SegWit (P2WPKH)',
  p2wsh: 'SegWit script (P2WSH)',
  p2tr: 'Taproot (P2TR)',
  'witness-unknown': 'Future SegWit version',
};
