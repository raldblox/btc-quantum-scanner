import { schnorr, secp256k1 } from '@noble/curves/secp256k1';
import { ripemd160 } from '@noble/hashes/ripemd160';
import { sha256 } from '@noble/hashes/sha256';
import { bech32, bech32m, createBase58check } from '@scure/base';
import { HDKey } from '@scure/bip32';
import { parseAddress } from './address';

/**
 * Wallet inputs for the full report: an extended public key (xpub, ypub, zpub), an output descriptor as
 * Sparrow, Bitcoin Core or a hardware wallet exports it, or a list of plain addresses. Everything is
 * derived here in the browser; only the resulting addresses are looked up.
 *
 * Mainnet only. Hardened steps after the extended key cannot be derived from public data and are refused.
 */

export type Script = 'pkh' | 'sh-wpkh' | 'wpkh' | 'tr' | 'wsh-multi' | 'sh-wsh-multi' | 'sh-multi';

export const SCRIPT_LABEL: Record<Script, string> = {
  pkh: 'Legacy (P2PKH, 1…)',
  'sh-wpkh': 'Wrapped SegWit (P2SH-P2WPKH, 3…)',
  wpkh: 'Native SegWit (P2WPKH, bc1q…)',
  tr: 'Taproot (P2TR, bc1p…)',
  'wsh-multi': 'SegWit multisig (P2WSH, bc1q…)',
  'sh-wsh-multi': 'Wrapped SegWit multisig (P2SH-P2WSH, 3…)',
  'sh-multi': 'Legacy multisig (P2SH, 3…)',
};

/** One branch of keys: an extended key and the fixed, unhardened steps between it and the address index. */
interface KeyPath {
  hd: HDKey;
  /** Steps after the extended key and before the chain number, usually none. */
  prefix: number[];
  /** Origin as written in the descriptor, e.g. "[d34db33f/84h/0h/0h]". */
  origin?: string;
}

export interface Wallet {
  kind: 'hd';
  script: Script;
  keys: KeyPath[];
  /** For multisig: signatures required, and whether keys are sorted (sortedmulti). */
  threshold?: number;
  sorted?: boolean;
  /** Which chains to scan: 0 receive, 1 change. */
  chains: number[];
  /** Whether the script type came from the input (descriptor or ypub/zpub) or has to be found by probing. */
  typed: boolean;
}

export interface AddressList {
  kind: 'list';
  /** Addresses, and public keys in hex. */
  addresses: string[];
}

export type WalletInput = Wallet | AddressList;

export class WalletError extends Error {}

const base58check = createBase58check(sha256);
const hash160 = (b: Uint8Array) => ripemd160(sha256(b));

/** SLIP-132 version bytes for mainnet public keys, mapped to the script they imply. */
const VERSIONS: Record<number, Script | 'any'> = {
  0x0488b21e: 'any', // xpub
  0x049d7cb2: 'sh-wpkh', // ypub
  0x04b24746: 'wpkh', // zpub
  0x0295b43f: 'sh-wsh-multi', // Ypub
  0x02aa7ed3: 'wsh-multi', // Zpub
};
const TESTNET = new Set([0x043587cf, 0x044a5262, 0x045f1cf6, 0x024289ef, 0x02575483]);
const XPUB = 0x0488b21e;

/** Reads any SLIP-132 extended public key and returns it as an HDKey with the standard xpub version. */
function readExtended(text: string): { hd: HDKey; implies: Script | 'any' } {
  let raw: Uint8Array;
  try {
    raw = base58check.decode(text);
  } catch {
    throw new WalletError('That extended key has a typo: its checksum does not match.');
  }
  if (raw.length !== 78) throw new WalletError('That is not an extended public key.');
  const version = new DataView(raw.buffer, raw.byteOffset).getUint32(0);
  if (TESTNET.has(version)) throw new WalletError('This is a testnet key. The report covers mainnet only.');
  if (version === 0x0488ade4 || version === 0x049d7878 || version === 0x04b2430c) {
    throw new WalletError('This is a private key (xprv). Never paste it anywhere. Export the public key (xpub) from your wallet instead.');
  }
  const implies = VERSIONS[version];
  if (!implies) throw new WalletError('Unknown extended key version.');
  const fixed = raw.slice();
  new DataView(fixed.buffer).setUint32(0, XPUB);
  return { hd: HDKey.fromExtendedKey(base58check.encode(fixed)), implies };
}

/** Parses "xpub…/0/*", "xpub…/<0;1>/*" or a bare xpub into a key path and the chains it covers. */
function readKey(expr: string): { key: KeyPath; chains: number[]; implies: Script | 'any' } {
  const m = /^(\[[0-9a-fA-F]{8}(?:\/[0-9]+['hH]?)*\])?([1-9A-HJ-NP-Za-km-z]{100,120})((?:\/[^/]+)*)$/.exec(expr.trim());
  if (!m) throw new WalletError(`Could not read the key "${expr.slice(0, 24)}…".`);
  const [, origin, ext, rest] = m;
  const { hd, implies } = readExtended(ext!);
  const steps = rest ? rest.split('/').filter(Boolean) : [];
  let chains = [0, 1];
  if (steps.length && steps[steps.length - 1] === '*') {
    steps.pop();
    const last = steps.pop();
    if (last === undefined) chains = [0];
    else if (/^<(\d+);(\d+)>$/.test(last)) chains = last.slice(1, -1).split(';').map(Number);
    else if (/^\d+$/.test(last)) chains = [Number(last)];
    else throw new WalletError('Hardened derivation after the extended key needs the private key, so it cannot be scanned.');
  } else if (steps.length) {
    throw new WalletError('The key path must end in /* (for example /0/* or /<0;1>/*).');
  }
  const prefix = steps.map((s) => {
    if (!/^\d+$/.test(s)) throw new WalletError('Hardened derivation after the extended key needs the private key, so it cannot be scanned.');
    return Number(s);
  });
  return { key: { hd, prefix, origin: origin || undefined }, chains, implies };
}

/** Splits a descriptor's top-level arguments, respecting nested brackets. */
function args(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of inner) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function readDescriptor(line: string): Wallet {
  const d = line.replace(/#[a-z0-9]{8}$/, '').replace(/\s+/g, '');
  const wrap = (s: string, name: string) => (s.startsWith(`${name}(`) && s.endsWith(')') ? s.slice(name.length + 1, -1) : null);
  const single = (script: Script, body: string): Wallet => {
    const { key, chains } = readKey(body);
    return { kind: 'hd', script, keys: [key], chains, typed: true };
  };
  const multi = (script: Script, body: string): Wallet => {
    const sorted = body.startsWith('sortedmulti(');
    const inner = wrap(body, sorted ? 'sortedmulti' : 'multi');
    if (inner === null) throw new WalletError('Only multi() and sortedmulti() are supported inside a script descriptor.');
    const [k, ...keys] = args(inner);
    const threshold = Number(k);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > keys.length) throw new WalletError('The multisig threshold does not fit the number of keys.');
    const read = keys.map(readKey);
    const chains = read[0]!.chains;
    if (read.some((r) => r.chains.join() !== chains.join())) throw new WalletError('Every key in the multisig must use the same /<0;1>/* path.');
    return { kind: 'hd', script, keys: read.map((r) => r.key), chains, threshold, sorted, typed: true };
  };
  let b: string | null;
  if ((b = wrap(d, 'pkh'))) return single('pkh', b);
  if ((b = wrap(d, 'wpkh'))) return single('wpkh', b);
  if ((b = wrap(d, 'tr'))) {
    if (args(b).length > 1) throw new WalletError('Taproot descriptors with script trees are not supported yet; the key-path part alone can be scanned with tr(KEY).');
    return single('tr', b);
  }
  if ((b = wrap(d, 'wsh'))) return multi('wsh-multi', b);
  if ((b = wrap(d, 'sh'))) {
    let c: string | null;
    if ((c = wrap(b, 'wpkh'))) return single('sh-wpkh', c);
    if ((c = wrap(b, 'wsh'))) return multi('sh-wsh-multi', c);
    return multi('sh-multi', b);
  }
  throw new WalletError('Unsupported descriptor. Supported: pkh, wpkh, sh(wpkh), tr, wsh(multi/sortedmulti), sh(wsh(…)), sh(multi/sortedmulti).');
}

/**
 * Reads what the visitor pasted. Several descriptor lines for the same wallet (receive and change
 * exported separately) are merged into one.
 */
export function parseWalletInput(text: string): WalletInput {
  const lines = text
    .split(/[\n\r]+/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (!lines.length) throw new WalletError('Paste an xpub, a descriptor or a list of addresses.');
  if (lines.some((l) => /^[xyzYZ]prv|^tprv/.test(l) || /prv[1-9A-HJ-NP-Za-km-z]{100}/.test(l))) {
    throw new WalletError('That contains a private key (xprv). Never paste it anywhere. Export the public key (xpub) instead.');
  }
  if (lines.some((l) => /^(\w+ ){11,23}\w+$/.test(l))) {
    throw new WalletError('That looks like a seed phrase. Never type it into any website. Export the xpub from your wallet instead.');
  }

  // A list of addresses, one per line or separated by commas or spaces.
  const words = lines.flatMap((l) => l.split(/[\s,;]+/)).filter(Boolean);
  // A list of addresses or public keys (a key is checked under every output type that can hold it).
  const isKey = (w: string) => /^(0[23][0-9a-fA-F]{64}|04[0-9a-fA-F]{128})$/.test(w);
  if (words.every((w) => isKey(w) || /^(bc1|[13])[a-zA-HJ-NP-Z0-9]{20,90}$/.test(w))) {
    const addresses = [...new Set(words.map((w) => (isKey(w) ? w.toLowerCase() : parseAddress(w).address)))];
    if (addresses.length > 500) throw new WalletError('Up to 500 addresses at a time.');
    return { kind: 'list', addresses };
  }

  const wallets: Wallet[] = lines.map((l) => {
    if (/^[a-z]+\(/.test(l)) return readDescriptor(l);
    const { key, chains, implies } = readKey(l);
    if (implies === 'sh-wsh-multi' || implies === 'wsh-multi') {
      throw new WalletError('A single Ypub or Zpub is one cosigner of a multisig. Paste the wallet descriptor instead (Sparrow: Settings, Export).');
    }
    return { kind: 'hd', script: implies === 'any' ? 'wpkh' : implies, keys: [key], chains, typed: implies !== 'any' };
  });
  const first = wallets[0]!;
  const id = (w: Wallet) => `${w.script}|${w.threshold ?? ''}|${w.keys.map((k) => k.hd.publicExtendedKey + k.prefix.join('/')).join(',')}`;
  if (wallets.some((w) => id(w) !== id(first))) throw new WalletError('Paste one wallet at a time (its receive and change descriptors may go together).');
  return { ...first, chains: [...new Set(wallets.flatMap((w) => w.chains))].sort() };
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function encodeSegwit(version: number, program: Uint8Array): string {
  const words = [version, ...bech32.toWords(program)];
  return version === 0 ? bech32.encode('bc', words) : bech32m.encode('bc', words);
}
function encodeBase58(version: number, payload: Uint8Array): string {
  const out = new Uint8Array(payload.length + 1);
  out[0] = version;
  out.set(payload, 1);
  return base58check.encode(out);
}

/** BIP-86: the output key of a key-path-only Taproot output. */
function taprootOutputKey(pub: Uint8Array): Uint8Array {
  const P = secp256k1.ProjectivePoint.fromHex(pub);
  const x = P.toRawBytes(true).slice(1);
  const even = P.hasEvenY() ? P : P.negate();
  const t = BigInt(`0x${hex(schnorr.utils.taggedHash('TapTweak', x))}`);
  return even.add(secp256k1.ProjectivePoint.BASE.multiply(t)).toRawBytes(true).slice(1);
}

function multisigScript(threshold: number, keys: Uint8Array[]): Uint8Array {
  if (keys.length > 16) throw new WalletError('At most 16 keys in a multisig.');
  const parts: number[] = [0x50 + threshold];
  for (const k of keys) parts.push(0x21, ...k);
  parts.push(0x50 + keys.length, 0xae);
  return Uint8Array.from(parts);
}

const compare = (a: Uint8Array, b: Uint8Array) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
};

export interface Derived {
  address: string;
  chain: number;
  index: number;
  /** The public key or keys behind the address, hex. */
  keys: string[];
}

/** The address at chain/index for this wallet, as a given script type (used when probing an xpub's type). */
export function derive(w: Wallet, chain: number, index: number, script: Script = w.script): Derived {
  const pubs = w.keys.map((k) => {
    let node = k.hd;
    for (const s of k.prefix) node = node.deriveChild(s);
    return node.deriveChild(chain).deriveChild(index).publicKey!;
  });
  let address: string;
  const pub = pubs[0]!;
  switch (script) {
    case 'pkh':
      address = encodeBase58(0x00, hash160(pub));
      break;
    case 'wpkh':
      address = encodeSegwit(0, hash160(pub));
      break;
    case 'sh-wpkh':
      address = encodeBase58(0x05, hash160(Uint8Array.from([0x00, 0x14, ...hash160(pub)])));
      break;
    case 'tr':
      address = encodeSegwit(1, taprootOutputKey(pub));
      break;
    default: {
      const keys = w.sorted ? [...pubs].sort(compare) : pubs;
      const script_ = multisigScript(w.threshold!, keys);
      if (script === 'sh-multi') address = encodeBase58(0x05, hash160(script_));
      else if (script === 'wsh-multi') address = encodeSegwit(0, sha256(script_));
      else address = encodeBase58(0x05, hash160(Uint8Array.from([0x00, 0x20, ...sha256(script_)])));
    }
  }
  return { address, chain, index, keys: pubs.map(hex) };
}
