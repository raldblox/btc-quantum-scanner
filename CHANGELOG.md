# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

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
