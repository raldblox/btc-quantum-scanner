# Bitcoin Exposure Scanner

**Try it:** [btc-quantum-scanner.vercel.app](https://btc-quantum-scanner.vercel.app)

If Bitcoin's signature cryptography breaks, which coins go first? Paste an address or a public key and the scanner tells you which coins already sit behind a published key, why, and what to do about it.

Bitcoin signs with ECDSA and Schnorr on the secp256k1 curve. Anything that can turn a public key into its private key breaks both: a quantum computer running Shor's algorithm, or a new classical attack on the curve. Neither can reverse a hash. So the coins at risk are the ones whose public key is already on the blockchain. That covers addresses that have spent and still hold coins, every funded Taproot address, and the pay-to-public-key outputs that paid Bitcoin's early miners, Satoshi included.

The scanner only reads public chain data. It never asks for private keys, seed words or signatures.

## What you can check

- **Your own addresses.** Legacy `1…`, script `3…`, native SegWit `bc1q…` and Taproot `bc1p…`, on mainnet or testnet.
- **Any public key** (`02…`, `03…` or `04…`). The scanner checks every output type that can lock coins to that key: pay-to-public-key, legacy, native SegWit and wrapped SegWit. It flags all of them as exposed once the key is on chain.
- **Famous wallets** with one click: Satoshi's block 1 reward, the block 170 payment from Satoshi to Hal Finney, the genesis key, a Binance cold wallet, a BlackRock IBIT custody address and the U.S. government's Bitfinex recovery wallet. Every Satoshi-era key was read from the block it appears in.
- **Known wallets on the map**, grouped by owner type. Labels outside the Satoshi era are Arkham Intelligence attributions, not statements by the owners: the exchange, Tether, U.S. government and Mt. Gox labels via [Bitcoin.com News](https://news.bitcoin.com/inside-the-top-12-bitcoin-addresses-who-holds-1-35-million-btc/), and the IBIT addresses from [Arkham's own research](https://arkm.com/research/blackrock-records-six-straight-days-of-btc-inflows-1-5b). Strategy (MicroStrategy) is not on the map: Arkham attributes its holdings but does not publish the addresses.
- **The largest addresses**, as dots on their rings: the 1,000 biggest by balance from [Blockchair's daily address dump](https://gz.blockchair.com/bitcoin/addresses/), topped up with the largest 40 of any type that falls short (Taproot). The largest of each output type is named as a sample wallet. Each shows its verdict on the snapshot date; opening one checks it live. They answer the pointer only while a wallet is open, so they never crowd out the named wallets.

If you check a public key together with an address made from it, the key's verdict wins and the coins are counted once. That is how the scanner catches the genesis address `1A1zP1…`: the address has never spent, but its key has been public since block 0, so its 57.7 BTC is exposed. The genesis block's own 50 BTC reward can never be spent, so it is left out of every total.

Everything checked during a visit is listed under the map. The list can be copied as a table for a spreadsheet, or shared as a link that reruns the same checks. The link contains the addresses.

## How the verdicts work

| You paste | Its key becomes public | Verdict |
|---|---|---|
| Legacy `1…`, native SegWit `bc1q…` (P2PKH, P2WPKH) | On the first spend | **Hidden** while never spent; **Exposed** if coins remain after a spend |
| Script `3…`, SegWit script `bc1q…` (P2SH, P2WSH) | On the first spend, which reveals the script and its keys | Same as above |
| Taproot `bc1p…` (P2TR) | Right away: the address contains the key | **Exposed** whenever funded |
| A public key | When it appears on chain in any output type | **Exposed** for everything locked to it |
| Anything with a spend waiting in the mempool | Now | **Exposed** |

Empty addresses whose key is public are flagged so nobody sends coins there again.

## Run it

```sh
pnpm install
pnpm dev      # http://localhost:5180
pnpm test     # address parsing, key derivation and the exposure rules
pnpm build    # static site in dist/
```

Requires Node 20 or later. The build is a static site with no backend.

## Privacy

Lookups go to an Esplora-compatible API, by default `https://blockstream.info/api`. That server sees every address you check, and checking several at once tells it they belong together. Public keys never leave your browser: the scanner sends only the addresses and script hashes made from them. For privacy, run your own [Esplora](https://github.com/Blockstream/esplora) or [mempool](https://github.com/mempool/mempool) instance and set it under **Lookup server**. Your browser remembers the choice.

## Limits

- An address can read as hidden while its key is public somewhere the scanner wasn't told to look: under another address type, or through a leaked xpub. Scan the public key to catch that.
- Every spend shows its key in the mempool until it confirms. Move a whole balance in one transaction, with change going to a fresh address.
- Bitcoin has no quantum-safe output type yet. [BIP-360](https://github.com/bitcoin/bips/blob/master/bip-0360.mediawiki) (P2MR) is a draft. Until something activates, the best step available is moving coins to fresh, never-used `bc1q…` addresses.
- The page quotes two outside estimates and labels them as such: Sergio Lerner's "Patoshi" estimate of about 1.1 million BTC mined by Satoshi, and Project Eleven's estimate of about 6.9 million BTC under exposed keys. The scanner doesn't compute either.

## How it works

- `src/address.ts` validates addresses (Base58Check, bech32 and bech32m, per BIP-173 and BIP-350) and identifies the output type.
- `src/pubkey.ts` recognizes public keys and derives every output that can lock to one, including the pay-to-public-key script hash Esplora indexes.
- `src/exposure.ts` turns funded and spent output counts into a verdict, with its reason and next step. It is pure and unit-tested.
- `src/esplora.ts` reads `/address/:address` and `/scripthash/:hash` with a timeout and validates the response.
- `src/presets.ts` holds the one-click checks, and `src/wallets.ts` the map's known wallets with their groups and sources.
- `src/rings.ts` gives an address or key its output type and its ring: key public from the start (P2PK, Taproot), key revealed by spending or reuse, or key still hashed. The first two are long exposure, open to an attack that takes any amount of time; the last is short exposure, open only in the minutes between a spend and its block.
- `src/rich.ts` loads the largest-address snapshot in `src/data/rich.json`, which `scripts/richlist.ts` rebuilds.
- `src/map.ts` draws the key map: slowly turning rings, one per exposure class, every wallet on its ring among the largest addresses (a wallet moves inward when a live check finds its key revealed), a wallet that lifts when pointed at and raises what is near it, joined by lines that fade with distance, and the camera that flies to each entry during a check. It is a single canvas, paused off screen, and holds still for visitors who prefer reduced motion.
- `src/main.ts` is the page. Data from the API is always rendered as text, never as HTML.

## Built with

- [`@scure/base`](https://github.com/paulmillr/scure-base) for bech32, bech32m and Base58Check
- [`@noble/hashes`](https://github.com/paulmillr/noble-hashes) for SHA-256 and RIPEMD-160
- [Vite](https://vitejs.dev), [Vitest](https://vitest.dev) and TypeScript

## License

Copyright (c) 2026 raldblox. Licensed under the [GNU Affero General Public License v3.0](LICENSE): you may use, study, change and share the code, and anyone who runs a changed version as a website must publish their full source under the same license. Versions up to 0.9.1 were released under the MIT license.

The name Bitcoin Exposure Scanner and its logo are not covered by the code license. Forks must use a different name.
