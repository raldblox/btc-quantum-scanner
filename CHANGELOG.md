# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-06

### Added

- Address checks for P2PKH, P2SH, P2WPKH, P2WSH and P2TR, with checksum validation.
- Public-key checks across pay-to-public-key, legacy, native SegWit and wrapped SegWit outputs.
- Famous-wallet presets: Satoshi's block 1 reward, the block 170 payment to Hal Finney, the genesis key and a large reused address.
- A verdict, reason and next step for every entry, plus totals for exposed and hidden coins.
- Copyable results table and shareable links.
- Configurable Esplora-compatible lookup server.
