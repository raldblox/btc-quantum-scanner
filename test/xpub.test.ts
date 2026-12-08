import { describe, expect, it } from 'vitest';
import { derive, parseWalletInput, WalletError, type Wallet } from '../src/xpub';

// Account keys for the seed "abandon abandon … about" from BIP-44, 49, 84 and 86.
const BIP44 = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
const BIP49 = 'ypub6Ww3ibxVfGzLrAH1PNcjyAWenMTbbAosGNB6VvmSEgytSER9azLDWCxoJwW7Ke7icmizBMXrzBx9979FfaHxHcrArf3zbeJJJUZPf663zsP';
const BIP84 = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const BIP86 = 'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ';

const hd = (text: string) => parseWalletInput(text) as Wallet;

describe('wallet input', () => {
  it('derives BIP-84 native SegWit addresses from a zpub', () => {
    const w = hd(BIP84);
    expect(w.script).toBe('wpkh');
    expect(derive(w, 0, 0).address).toBe('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
    expect(derive(w, 0, 1).address).toBe('bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g');
    expect(derive(w, 1, 0).address).toBe('bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el');
  });
  it('derives BIP-49 wrapped SegWit from a ypub', () => {
    expect(derive(hd(BIP49), 0, 0).address).toBe('37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf');
  });
  it('derives legacy from an xpub as a pkh descriptor', () => {
    expect(derive(hd(`pkh([73c5da0a/44h/0h/0h]${BIP44}/<0;1>/*)`), 0, 0).address).toBe('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA');
  });
  it('derives BIP-86 Taproot from a tr descriptor', () => {
    expect(derive(hd(`tr(${BIP86}/0/*)`), 0, 0).address).toBe('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
  });
  it('merges receive and change descriptors', () => {
    const w = hd(`wpkh(${BIP84}/0/*)\nwpkh(${BIP84}/1/*)`);
    expect(w.chains).toEqual([0, 1]);
  });
  it('builds a sorted 2-of-2 P2WSH', () => {
    const w = hd(`wsh(sortedmulti(2,${BIP84}/<0;1>/*,${BIP49}/<0;1>/*))`);
    const a = derive(w, 0, 0).address;
    const b = derive(hd(`wsh(sortedmulti(2,${BIP49}/<0;1>/*,${BIP84}/<0;1>/*))`), 0, 0).address;
    expect(a).toMatch(/^bc1q[a-z0-9]{58}$/);
    expect(a).toBe(b);
  });
  it('reads a list of addresses', () => {
    const l = parseWalletInput('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA, bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
    expect(l).toEqual({ kind: 'list', addresses: ['1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu'] });
  });
  it('refuses private keys and seed phrases', () => {
    expect(() => parseWalletInput('xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi')).toThrow(WalletError);
    expect(() => parseWalletInput('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')).toThrow(/seed phrase/);
  });
});

describe('public keys in a list', () => {
  it('accepts a compressed and an uncompressed key alongside an address', () => {
    const genesis =
      '04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f';
    const w = parseWalletInput(`${genesis.toUpperCase()}\n1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa`);
    expect(w.kind).toBe('list');
    if (w.kind === 'list') expect(w.addresses).toEqual([genesis, '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa']);
  });
});
