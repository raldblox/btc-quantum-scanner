# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.6.0] - 2026-12-06

### Changed

- Only the wallet under the pointer lifts, with the ring around it. Open ground no longer swells on its own.
- The open-wallet panel sits on the left, as in map apps, with the wallet in the open ground to its right.
- Color has one meaning on the map: red is coins behind a public key already on chain. Rings, unchecked wallets and safe verdicts are white.
- Ring labels read down the front of the rings like a ruler, one line each: type, year and whether the key is on chain or hashed.

### Removed

- The group constellation lines and the lines between raised dots.

## [0.5.1] - 2026-12-06

### Fixed

- Pointing no longer flickers. The nearest wallet within reach takes the pointer, measured to where it stands and where it has risen, and another wallet only takes over when it is clearly closer.

### Changed

- The ground itself rises: a soft swell follows the pointer anywhere over the map, and the dots around a wallet rise with it and join up. The stem and ground marker are gone, and only the wallet you point at lifts.
- With a wallet open, the camera sits further back so neighboring wallets stay in view. Selecting another one moves the panel to it without closing; earlier checks stay on the map.

## [0.5.0] - 2026-12-06

### Added

- Known wallets on the map, grouped and joined into constellations: the Satoshi era, exchanges (Binance, Robinhood, Bitfinex), funds and issuers (BlackRock IBIT, Tether) and hacked and seized coins (U.S. government Bitfinex recovery, Mt. Gox). Every label outside the Satoshi era is an Arkham Intelligence attribution, cited with a link in the wallet's panel.
- Opening a wallet folds the headline away, moves the search to the top and shows a panel with the full address or key, the verdict, what to do and the label's source. Close it with the button, Escape or a click on open ground.

### Changed

- Pointing at a wallet lifts it off its ring. The glow under it is gone.
- The rings turn slowly and stop while a wallet has attention.
- After a check the camera stays on the last entry instead of pulling back.
- The map shows only the rings and their wallets; the filler lattice is gone.

## [0.4.0] - 2026-12-06

### Changed

- The page now covers any break of Bitcoin's signature cryptography, a quantum computer or a new attack on the curve, since both expose the same coins.
- The hero is a search box: paste one address or public key and press Enter. Famous wallets are one click away underneath. Lists of entries still work further down.
- The map follows a low camera over a dense lattice of dots. Pointing at a wallet lights the dots around it into a constellation, with a card on a leader line. Rings are still one per output type, and every wallet lands on the ring of its type.
- The scene is static and redraws only while something moves.

### Added

- The search box refuses anything that looks like a private key, an extended private key or seed words, and says why.

## [0.3.0] - 2026-12-06

### Added

- A key map in the hero. Each ring is an output type, oldest at the center, and rings that write the key on chain are red. Famous wallets sit on their ring as nodes: pointing at one lifts the map around it and opens a card, and selecting it checks that wallet.
- During a check the camera flies to each entry's node and analyses it there. A public key gains links to every address made from it, each on its own ring, and every node takes its verdict's color.
- Selecting a checked node scrolls to its result.

### Removed

- The decorative field of dots from 0.2.0, replaced by the map.

## [0.2.0] - 2026-12-06

### Changed

- New dark control-room interface: a field of keys running to a lit horizon, with exposed keys in red; instrument frames for the scanner and the results readout; Outfit for text and Fragment Mono for data.
- Famous-wallet presets now say whether they check public keys or addresses.
- The results meter shows a sweep while a check is running, and the results region reports when it is busy.
- The hero animation pauses off screen and in background tabs, and stays still for visitors who prefer reduced motion.

## [0.1.0] - 2026-12-06

### Added

- Address checks for P2PKH, P2SH, P2WPKH, P2WSH and P2TR, with checksum validation.
- Public-key checks across pay-to-public-key, legacy, native SegWit and wrapped SegWit outputs.
- Famous-wallet presets: Satoshi's block 1 reward, the block 170 payment to Hal Finney, the genesis key and a large reused address.
- A verdict, reason and next step for every entry, plus totals for exposed and hidden coins.
- Copyable results table and shareable links.
- Configurable Esplora-compatible lookup server.
