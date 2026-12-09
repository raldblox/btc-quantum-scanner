# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.10.7] - 2026-12-09

### Fixed

- On phones, the playground's curve stayed pinned after solving and covered the private key it had just found. It now lets go once the steps finish.

## [0.10.6] - 2026-12-09

### Changed

- Report reveals follow the scroll. Each block of a section (its heading, text, figure, and each card or step of a list) rises and fades in as it comes on screen, so the page arrives in reading order. Before, a whole section, up to 1,500px tall, wiped in at once as its top appeared, and its cards revealed a second time. Cards side by side start a beat apart, left to right. Browsers without scroll-linked animation play the same reveal once.
- Counters, charts, the attack diagrams and the playground start at one shared point, once their block is fully shown. Before, each used its own trigger and some played while still hidden.

### Fixed

- Counters and figures at the very end of the page now start: they could never scroll far enough up to trigger.

## [0.10.5] - 2026-12-09

### Fixed

- The map no longer lags when arranged by output type, holder or balance. Hovering a wallet drew a web to every neighbor, and the sectors pack hundreds of them together; the web now shows only on the exposure view, joined to the closest 24.
- Arranged, the map sits clear of the search and example chips, and the horizon line no longer crosses the hero text on phones.

### Changed

- The hero question follows the arrangement: "Which outputs show their key?", "Who holds the exposed coins?" and "Where the big balances sit", each with a line on what the view shows. The search stays where it is.

## [0.10.4] - 2026-12-09

### Changed

- The playground opens on the 7-bit curve again, ready to solve. The 256-bit option stays, with the scanned public key when there is one.

## [0.10.3] - 2026-12-09

### Fixed

- Phones could scroll the report sideways: the cover's full-width glow reached past the edge. The page now clips it.

### Changed

- The section rail at the side of the report is hidden on phones.

## [0.10.2] - 2026-12-09

### Changed

- The nav's source link is a quiet outlined "Source" link with the GitHub mark, so Check is the one filled button on the page. On phones it shows as the GitHub icon instead of being hidden.
- The example address chips under the search are muted until hovered.

## [0.10.1] - 2026-12-09

### Fixed

- The playground's step bar sits in its own padded panel instead of running to the edge of the stage.

## [0.10.0] - 2026-12-09

### Added

- A 256-bit option in the playground: Bitcoin's own curve. A report opens on it, with the scanned public key when the address has exposed one, or a freshly made 256-bit wallet when it has not. Solving is switched off at this size, with a note on why: the qubits it would need, the largest runs so far, and the memory a simulation would take.
- The playground banner says it is for education only, and why it is there: to show how the attack works so holders can check their exposure and move coins in good time.

### Changed

- The wallet button names the key size it makes, such as "Make a 7-bit wallet", and is drawn as a secondary button next to Solve.
- The step bar is one segment per step, with the step number and name above it.

## [0.9.8] - 2026-12-09

### Fixed

- The playground's status line stays on one line: before a run it reads "8 steps, from P alone" with no empty progress bar, and the skip link is a short "Skip".

## [0.9.7] - 2026-12-09

### Changed

- The playground has one stage for its two pictures, pinned beside the steps while they run: the register grid while solving, then the curve, where the check walks k·G out to P next to the answer. Tabs switch between the curve and the registers by hand. The step status and progress bar sit on the stage.
- On phones the stage pins to the top of the screen while solving, so the pictures stay in view as the steps arrive below.

## [0.9.6] - 2026-12-09

### Fixed

- The qubit figures in "Why yours is still safe for now" stay on one line: a range reads as two numbers with a small "to" between, and the figure shrinks to fit its box instead of wrapping.

## [0.9.5] - 2026-12-09

### Fixed

- After the playground solves, the private key rolls in at once. It could sit at k = 0 until the reader scrolled, because the figure waited to be well inside the screen.

### Changed

- The playground shows a new step every second instead of every 1.5 seconds.

## [0.9.4] - 2026-12-09

### Fixed

- The exposed amount on the cover keeps its BTC unit on the same line: the figure shrinks to fit a long balance, and the unit is set smaller beside it.

### Changed

- The one-way arrows in "How a wallet is made" are quieter: a plain badge and a muted moving line, without glow.

## [0.9.3] - 2026-12-09

### Changed

- "Running it backwards" opens with what the attack means for this scan: the exposed amount it would target, that hashed keys are out of its reach until a spend reveals them, that a shared xpub already gives every public key, or that an empty wallet has nothing to take.
- For hidden coins, "Why yours is still safe for now" adds the second layer: reversing the hash would take Grover's algorithm about 2⁸⁰ steps.
- The playground carries a banner marking it as a demo on a toy curve, separate from the scan.
- The steps in "How a wallet is made" are joined by animated one-way arrows at the grid junctions.

## [0.9.2] - 2026-12-09

### Changed

- The code is now licensed under the GNU Affero General Public License v3.0. Anyone who runs a changed version as a website must publish its full source. Versions up to 0.9.1 remain under the MIT license.
- The README notes that the name and logo are not covered by the code license.

## [0.9.1] - 2026-12-09

### Changed

- The playground says plainly that the browser simulates the quantum computer: step 1 explains that a quantum computer would hold every pair at once in its qubits, while the browser stores one amplitude per pair.

## [0.9.0] - 2026-12-08

### Added

- The report now teaches in order, using the scanned wallet throughout: how a wallet is made, what the chain shows about yours, running the attack backwards, why yours is still safe for now, what's missing, and what would happen if that machine existed.
- How a wallet is made: private key, then public key, then address, side by side for an example key made in the browser (never stored) and for this wallet's own address and key. The example key switches between hex and decimal, since both are one number. Notes on seed phrases and why an xpub gives public keys only.
- Running it backwards: a playground on five small copies of Bitcoin's curve (3 to 9 bits). Make a wallet the real way (k, then P = kG, then k is thrown away) or slide through every public key on the curve, ordered by x so the slider gives nothing away. Solving fills in the worked solution line by line, from superposition to Euclid's inverse and a double-and-add check, while the register grid follows. Pressing Solve scrolls to the solution and follows each new line until the reader scrolls; a step counter with a progress bar and a skip link stays pinned above the lines, and the register grid stays in view beside them. It ends with the private key, in decimal and hex, and for a made wallet the thrown-away k next to it. The public key is shown both as the point (x, y) and as a wallet writes it, 02 or 03 followed by x in hex, with a line explaining the prefix.
- Why yours is still safe for now: a key-size slider from 3 to 256 bits with possible keys, Pollard's rho steps, years at 10¹⁸ steps a second, logical qubits and the memory to simulate the run.
- Motion that explains: on the curve drawing a light runs from G to P one hop at a time, and along the attack, signature and block paths once they are live. In the playground, making a wallet walks G, 2G, 3G … across the field to P; solving replays the walk in amber as the check.
- What's missing: one of the largest error-corrected runs reported so far (70 logical qubits, IBM and University of Chicago, July 2026) next to what one key needs (1,200 to 2,330), on one straight scale, with the gap named and the difference between raw and error-corrected qubits explained. Replaces the log-scale qubit chart.
- What's missing opens with a quantum computer drawn with its case off, pulses running down the control lines to the chip, beside a grid of the chip's error-corrected qubits at the size one key needs: one row of 70 run so far, filling in up to 1,200 and 2,330. Both animate once when scrolled into view and hold still with reduced motion and in print.
- A map down the left edge: one mark per section, filling as you scroll, passed sections stay lit, click to jump.
- Figures roll into place like a mechanical counter; sections fade in as they scroll into view. Both stop for reduced motion and for print.
- Equations are typeset with KaTeX, loaded only when a report opens.

### Changed

- When a scan finishes, the cover's results fade in where the placeholders were instead of switching at once.
- New look across the site: a blue-black lab ground with a faint grid, bracketed instrument panels, square controls, cyan for hidden, magenta-red for exposed, amber for the attack. Chakra Petch for titles, Barlow for text, JetBrains Mono for numbers.
- The attack illustration appears twice: beside the key found on chain, and beside the signing and block steps.
- The new sections share one spacing system: the same panel padding, gaps and full-width panels, with section markers hanging in the margin so headings line up with the text.
- The 70-qubit run is described as one of the largest reported, as IBM's release puts it. The key-size notes now follow Pollard's rho costs, and Taproot's address is described as the tweaked key.
- The cover reads "exposed: the whole balance" when every coin is exposed, and finding counts carry their unit.

### Removed

- The classical speed slider and the "Only the size changes" table, replaced by the key-size slider.

## [0.8.1] - 2026-12-08

### Added

- Report section "How an attack would work": the chain from private key to coins, and the four steps an attacker would take.
- Step 1 finds the wallet's largest exposed public key on chain (P2PK output, Taproot key, or the spending input), links the transaction, and checks in the browser that the point lies on secp256k1.
- Step 2 shows the classical and quantum cost with sources: SEC 2, van Oorschot and Wiener, Shor, Roetteler et al., Litinski, and Google Quantum AI (2026).
- Shor's algorithm run in the browser on y² = x³ + 7 over p = 79 (67 points): an exact statevector simulation that recovers the private key, with a plot of every possible measurement and a table of what changes at 256 bits.
- Tests for the toy curve and for key recovery.

### Changed

- Full report opens as a full-screen cover: the wallet's name, a verdict stamp (Exposed, Partly exposed, Hidden or No coins), the exposed amount and a record row (reference, scope, addresses, date, data source). No buttons or form in the way.
- The report's controls are three icons in the bottom right corner: back to the map, share the result, save as PDF. Sharing sends the verdict in words and the reference, never the wallet.
- While the report is on screen the nav fades out, leaving a corner mark with the scanner's name, address and the report reference, so screenshots carry their source.
- The cover keeps one layout from the first frame: placeholders fill the stamp, figure and record while the scan runs, and the result only changes their text. Nothing jumps or replays an animation; the corner mark, icons and nav fade without moving.
- Arrange by is one quiet bar with a thumb that slides to the chosen option.
- The PDF reads as an audit: a cover page with contents, numbered findings (F-01…) with counts per severity, full addresses, a Method and limits section, and the reference and page numbers on every page.
- Each report has a reference such as QEA-979242-3B7899: the block height and a hash of the input, never the input itself.
- The question whether an xpub has been shared moved into the plan, where answering re-plans without scanning again.
- Section headings in the report lost their small labels.

### Removed

- The "Satoshi's coins" section and its nav link, and the nav's "Wallet report" link.

## [0.8.0] - 2026-12-08

### Added

- Full wallet report, on the home page under the map, laid out as an audit you can print or save as a PDF: a header with the wallet, block, date and data source, then findings, the plan and every address. Generate one after another without leaving the page. Paste an xpub, ypub or zpub, an output descriptor (pkh, wpkh, sh(wpkh), tr, wsh/sh multisig with multi or sortedmulti) or a list of up to 500 addresses. Addresses are derived in the browser; the xpub is never sent anywhere. Each chain is scanned until 20 unused addresses in a row, and a plain xpub is probed for the address types it was used with.
- The report shows exposed and hidden coins, findings (coins left on spent addresses, Taproot outputs, pending spends, the xpub as a master key to every public key, addresses holding several deposits, multisig spends, coins too small to move economically, addresses too large for one transaction), where to move the coins (a new seed when the xpub may be known; native SegWit only), a setup suggestion sized to the balance, the coins to move in order with live fees, a step-by-step guide, and proposals to watch (BIP-360, BIP-361, SHRINCS, PQSB, QSB, Ruffing's Taproot paper, the post-quantum recovery discussion, Google's 2026 resource estimate), each with its source.
- Export as JSON, the coins to move as CSV, or print to PDF. Files are made in the page.
- Pasting an xpub or descriptor into the home search runs the full wallet report.
- The map card's Full report button runs the full wallet report for that wallet.
- How it works moved to its own page, how.html.
- The wallet report takes public keys as well as addresses. A key is checked as a bare pay-to-public-key output and as each address it can have, so Satoshi-era keys get a full report.

- "Arrange by" on the map: Exposure, Output type, Holder and Balance. The camera rises and the nodes fly into one sector per group across the near half of the plane, each still on its ring, so distance from the center keeps showing exposure. Each sector shows its address count, its BTC and the share behind a key on chain. Wallets not yet checked on the visit count with the snapshot's verdict.

### Changed

- The example buttons under the search sit on one line. On phones the line scrolls sideways.

### Removed

- The decorative dust around each ring. Every dot on the map is now a real address; each ring is a single hairline. About 1,200 fewer points are drawn each frame.
- The map's "Simulate BIP-360" animation. The BIP-360 slider under "How the verdicts work" stays.
- The single-address report and its "Copy link to this report" button. The full wallet report covers one address or key as well. Links with ?q= still run the check on the map.

## [0.7.5] - 2026-12-07

### Added

- BIP-360 simulation. "Simulate BIP-360" on the map moves holders, one after another, from the inner rings to fresh P2MR outputs on the outer ring. The Satoshi-era keys stay, shown as exposed, since those coins have never moved. A slider under "How the verdicts work" does the same for the exposed total, using the same order of who moves first.
- The report's attack vectors switch between "Today" and "After BIP-360". After: long exposure closed (a P2MR output holds only a Merkle root), short exposure still open while spending (BIP-360 adds no post-quantum signatures), hash attack out of reach (about 2^128 steps for a 256-bit root). A note says BIP-360 is a draft, that anyone can spend coins sent to a bc1z… address until it activates, and that migration needs a fresh key.

### Changed

- The wallet report is built around the three quantum attack vectors the research names: long-exposure (Shor's algorithm on a public key already on chain), short-exposure (breaking a key in the minutes a spend waits for a block) and the hash attack (Grover's algorithm on the address hash). Each card says whether it is open, closed or out of reach for this address, with one figure and one line on why. The diagrams, the exposure window and the long captions are gone.
- What to do is a row of short numbered steps. The raw on-chain numbers sit under a collapsed "On-chain details".
- Labels use standard terms. Statuses read "Key exposed", "Key hidden" and "Key exposed, empty". Rings read "Exposed by output type", "Exposed by a spend" and "Not exposed".

## [0.7.4] - 2026-12-07

### Changed

- The explorer card is ordered by importance: the verdict, then the balance in large type, the wallet's name, one line on why, and the actions. Address type, ring and the address itself sit in a quiet footer. The card no longer scrolls.
- "Full report" opens a wallet report under the map, with two diagrams: how an attack would reach the coins (private key, public key, address, coins) and how long the key stays visible. It ends with calm, numbered steps for whoever holds the coins.
- The hero is shorter: "How exposed is your bitcoin?" and one line.
- "How the verdicts work" opens with the exposed total from the snapshot: the share of BTC in the 1,034 largest addresses that sits behind a public key already on chain.
- Binance's notes are dated, since most of the largest address's coins moved out on 7 December 2026.

### Removed

- The lookup history and its comparison table. The wallet report replaces them.

### Fixed

- On phones the card sat partly below the screen; it now stays in view.

## [0.7.3] - 2026-12-07

### Fixed

- Busy wallets whose lifetime totals pass 2^53 satoshis (about 90 million BTC received) failed with "Unexpected response from the API". Lookups now read every count and sum exactly and work out the balance from exact values; lifetime totals that large show in whole BTC.

### Changed

- The largest-address snapshot is complete: all 1,034 addresses (the 1,000 largest, with Taproot topped up to 40) are checked. Of their 6,170,788 BTC, 3,231,054 BTC sit behind a public key. Four addresses emptied between the dump and their check, and are left off the map.

## [0.7.2] - 2026-12-06

### Fixed

- A shared link stalled on "Checking…" with no panel: it opened the wallet before the panel's text had loaded. Opening a wallet by clicking was not affected.

## [0.7.1] - 2026-12-06

### Added

- The open-wallet panel gives a full analysis, all from the same lookup as the verdict:
  - Exposure: long or short, how the key became public, the attack window, and the BTC at stake behind that one key or script, compared with a 2009 mining key's 50 BTC. Script addresses note that multisig needs each signing key broken.
  - On chain: BTC received and sent, outputs paid in and spent, unspent outputs, transactions including any waiting in the mempool, and whether the address was reused after its key went public.
  - Output type: the type, the year it arrived, and what it writes on chain for an attacker to work on.
  - Snapshot: for one of the largest addresses, its rank, balance and verdict on the snapshot date, and the change since.

## [0.7.0] - 2026-12-06

### Added

- The largest bitcoin addresses on their rings, from Blockchair's address dump of 6 December 2026. Each shows its verdict from that day and is checked live when opened. They respond to the pointer only while a wallet is open. The snapshot script saves what it has when the lookup API rate-limits it, and a later run checks the rest.
- Every address type has a sample wallet: its largest address, named and always pointable.
- Bitcoin sits at the center as the mass the rings orbit, and each ring turns at its own pace, inner ones faster.
- A shorter hero: "Which bitcoin goes first?", one line of description, a shorter search placeholder and safety note, and the examples without a label.
- A diagram in "How the verdicts work" shows why a visible public key is the weak point: a private key is a number of steps around the curve, and only someone who can count them back can take the coins.

### Changed
- Copy holds to facts: the hero and description say a quantum computer could take exposed coins if one is ever built, the Satoshi section speaks of coins attributed to Satoshi and drops the claim about who moves them first, "safe at rest" becomes "key not yet public", and the exposure figure now cites CoinShares' lower count beside Project Eleven's.
- Verdict advice explains why to move coins (to put the key back behind a hash) instead of telling holders what to do, and no longer assumes early miners are gone.
- The panel's results button is now "Compare your N checks", shown once there are two, and the list it leads to has a visible heading.

- The rings sit closer together, so a lifted wallet raises its neighbors. How far each dot and address rises, and how strongly it is joined to the wallet, fades with distance.
- Opening a wallet puts its address or key in the search box.
- The rings are exposure classes, not output types: key public from the start (P2PK, Taproot), key revealed by spending or reuse, and key still hashed. The first two are long exposure, the last short exposure. A wallet moves inward when a live check finds its key revealed. Output type moves to the wallet's label and panel. The two long-exposure rings are drawn with hollow dots; red only marks exposed coins.
- Each ring is a belt: its dust and wallets scatter either side of the line, like an asteroid belt, so wallets are easier to pick out. A lifted wallet joins its neighbors with solid hairlines that reach into the next belt, and each neighbor joins its two nearest. A heavier colored line still joins a public key to its own addresses.
- Dots are round and filled; the hollow dots and the ring labels are gone. A public key's empty addresses are no longer drawn on the map.
- Checks add up over a visit instead of replacing each other.

### Removed

- The "Check a list" box and the famous-wallet buttons below the map. The search box and the Try buttons cover both. The lookup server setting moved to the bottom of the page.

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
