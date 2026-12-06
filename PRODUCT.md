# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Bitcoin holders who want to know, in a minute, whether a future quantum computer could take their coins, and what to do about it. They paste addresses from their wallet; most are not cryptographers.

Secondary: researchers, journalists and educators studying how much bitcoin sits under published public keys, including Satoshi-era pay-to-public-key coins.

## Product Purpose

Shows which coins sit behind a public key that is already on the chain (attackable with Shor's algorithm) and which are still hidden behind a hash, then tells the holder the one step available today: move exposed coins to a fresh, never-used address.

Success: a holder leaves knowing their exposed amount and the concrete next step; a researcher can check any address or public key, including famous early wallets, and see the same reasoning.

## Positioning

Read-only and keyless: it never asks for keys, seeds or signatures. It explains its verdict for every address in plain words, and it works against any Esplora-compatible API, including the user's own node.

## Operating Context

Used in a browser beside a wallet app. Lookups go to a public Esplora API (default blockstream.info) or a self-hosted one. Part of the post-quantum-apps family by the same author, as an independent repo.

## Capabilities and Constraints

- Inputs: Bitcoin addresses (P2PKH, P2SH, P2WPKH, P2WSH, P2TR) and raw public keys (scanned as P2PK and every address derived from the key).
- Famous-wallet presets, including Satoshi-era blocks, checked live on chain.
- Satoshi's total holdings appear only as a clearly labelled outside estimate (Sergio Lerner's "Patoshi" analysis, about 1.1M BTC); the scanner does not compute it.
- Cannot see: keys exposed through xpubs or reuse across address types; quantum-safe Bitcoin output types are not live (BIP-360 is a draft).
- Static site, no backend, no analytics.

## Evidence on Hand

No user testimonials, usage numbers or audits exist. Never invent them.

## Product Principles

1. Never ask for secrets, and say so plainly.
2. Every verdict carries its reason and one concrete action.
3. Show uncertainty and limits instead of overstating safety.
4. Holders first; research depth one step below, never in the way.

## Accessibility & Inclusion

Plain language for non-technical holders; keyboard and screen-reader usable; works on a phone.
