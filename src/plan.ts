import type { AddressType } from './address';
import type { Utxo } from './esplora';
import type { Scanned, ScanResult } from './walletscan';
import type { Script, WalletInput } from './xpub';

/**
 * The full wallet report: what is exposed and why, the findings an expert would raise, and a migration
 * plan sized to this wallet, with fees from the live mempool. Pure: everything here is computed from the
 * scan, so it can be tested and reproduced.
 */

export type XpubShared = 'yes' | 'no' | 'unsure';

/** Why a coin's key is, or is not, public. */
export type Why = 'in-output' | 'spent-before' | 'taproot' | 'mempool' | 'hidden';

export interface Group {
  address: string;
  type: AddressType | 'p2pk';
  script?: Script;
  path?: string;
  why: Why;
  /** The coins, when the server listed them. */
  utxos: Utxo[];
  /** How many unspent coins sit here, from the address statistics. */
  coins: number;
  sats: number;
  /** Size of spending every coin at this address, in virtual bytes, inputs only. */
  inputVb: number;
}

export interface Finding {
  level: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  /** A figure that backs the finding, e.g. "0.42 BTC in 3 addresses". */
  figure?: string;
}

export interface Tier {
  name: string;
  why: string;
  setup: string[];
  examples: string;
}

export interface Plan {
  totals: {
    sats: number;
    exposedSats: number;
    hiddenSats: number;
    utxos: number;
    used: number;
    reused: number;
    exposedEmpty: number;
  };
  groups: Group[];
  exposed: Group[];
  hidden: Group[];
  findings: Finding[];
  newSeed: boolean;
  tier: Tier;
  fees: { low: number; normal: number; fast: number };
  /** Cost of moving every exposed coin, one transaction per address, or all in one. */
  cost: { separate: { vb: number; sats: number }; combined: { vb: number; sats: number } };
  /** Addresses whose coins cost more than this share of their value to move at the low rate. */
  uneconomic: Group[];
}

/** Virtual bytes to spend one input of each type, including its signature data. */
export function inputVbytes(type: AddressType | 'p2pk', script?: Script, m = 2, n = 3): number {
  if (script === 'wsh-multi' || script === 'sh-wsh-multi' || script === 'sh-multi' || (!script && (type === 'p2wsh' || type === 'p2sh'))) {
    const redeem = 3 + 34 * n;
    if (script === 'sh-multi' || (!script && type === 'p2sh')) return 41 + 1 + m * 74 + 3 + redeem; // all in scriptSig
    const witness = 1 + 1 + m * 73 + 1 + redeem;
    return 41 + (script === 'sh-wsh-multi' ? 35 : 0) + witness / 4;
  }
  switch (type) {
    case 'p2pk':
      return 114; // a signature only, no key in the input
    case 'p2pkh':
      return 148;
    case 'p2sh':
      return 91; // P2SH-P2WPKH
    case 'p2wpkh':
      return 68;
    case 'p2tr':
      return 57.5;
    default:
      return 68;
  }
}
const TX_OVERHEAD = 10.5;
/** Nodes relay transactions up to 400,000 weight units, 100,000 vB. Leave room for outputs. */
export const MAX_TX_VB = 99_000;
/** How many standard transactions it takes to spend every coin at an address. */
export const txCount = (g: Group) => Math.max(1, Math.ceil(g.inputVb / (MAX_TX_VB - TX_OVERHEAD - OUT_P2WPKH)));
const OUT_P2WPKH = 31;

export const btc = (sats: number) => {
  const v = sats / 1e8;
  return `${v.toLocaleString('en-US', { maximumFractionDigits: v < 0.01 ? 8 : 4 })} BTC`;
};

function feesOf(raw: Record<number, number>) {
  const pick = (targets: number[], fallback: number) => {
    for (const t of targets) if (raw[t] !== undefined && raw[t]! > 0) return Math.max(1, Math.round(raw[t]! * 10) / 10);
    return fallback;
  };
  return { low: pick([144, 504, 1008, 25], 2), normal: pick([6, 3, 12], 5), fast: pick([2, 1, 3], 10) };
}

/** Thresholds are rough. The right setup depends on what a loss would mean to the holder, not the BTC figure alone. */
function tierFor(sats: number, multisigAlready: boolean): Tier {
  const b = sats / 1e8;
  if (b < 0.02)
    return {
      name: 'Spending wallet',
      why: 'For an amount you could replace, a well-kept mobile or desktop wallet is reasonable, as long as it uses native SegWit (bc1q) and lets you pick which coins to spend.',
      setup: [
        'A mobile or desktop wallet that defaults to native SegWit (bc1q…) addresses and has coin control.',
        'A new seed, written on paper and kept offline. Not a screenshot, not a cloud note.',
        'Fresh receive address for every payment; the wallet does this by default.',
      ],
      examples: 'Examples with coin control: BlueWallet, Nunchuk (mobile); Sparrow, Electrum (desktop).',
    };
  if (b < 1 && !multisigAlready)
    return {
      name: 'Hardware wallet, single signature',
      why: 'At this size the private key should never touch an internet-connected computer. A hardware wallet signs on the device and shows the destination on its own screen.',
      setup: [
        'A hardware wallet bought directly from the maker, set up from scratch (never one that arrives with a seed).',
        'A new seed generated on the device, backed up on paper or steel, stored away from the device.',
        'Optionally a passphrase (BIP-39 "25th word"), backed up separately. It protects against someone who finds the seed, and a lost passphrase means lost coins.',
        'Desktop software with coin control to build the transactions: the device only signs.',
      ],
      examples: 'Devices: Coldcard, Trezor, BitBox02, Blockstream Jade, Keystone, Foundation Passport, Ledger. Software: Sparrow, Bitcoin Core, Electrum, Nunchuk.',
    };
  if (b < 10 && !multisigAlready)
    return {
      name: '2-of-3 multisig',
      why: 'At this size a single seed is a single point of failure, for theft and for loss. A 2-of-3 multisig survives one lost or stolen key. A native SegWit multisig (P2WSH) also keeps all three keys behind a hash until the first spend.',
      setup: [
        'Three hardware wallets, ideally from two or three different makers, each with its own seed.',
        'A native SegWit multisig wallet (P2WSH, bc1q… with 62 characters), built in coordinator software from the three xpubs.',
        'Back up the wallet descriptor with every seed: without it, two seeds alone are hard to recover from.',
        'Keep the three keys in different places. Practise a recovery before moving the bulk of the coins.',
      ],
      examples: 'Coordinators: Sparrow, Nunchuk, Bitcoin Core (descriptor wallets). Assisted custody, if you want help: Unchained, Casa, Nunchuk.',
    };
  return {
    name: '2-of-3 multisig, keys on separate vendors and sites',
    why: 'At this size the setup matters more than the device. Multisig across vendors removes the single seed and the single maker as points of failure, and a P2WSH output keeps every key off chain until it spends.',
    setup: [
      'Three or more keys on hardware wallets from different makers, in different locations, with a documented inheritance plan.',
      'A native SegWit multisig (P2WSH), with the descriptor backed up beside every key.',
      'A full node of your own to build and check transactions, so no outside server sees the wallet.',
      'A written runbook: who signs, where the keys are, how to recover. Rehearse it once with a small amount.',
    ],
    examples: 'Coordinators: Sparrow, Nunchuk, Bitcoin Core. Assisted or collaborative custody: Unchained, Casa, Nunchuk. Talk to more than one before choosing.',
  };
}

function whyOf(s: Scanned): Why {
  if (s.type === 'p2pk') return 'in-output';
  if (s.type === 'p2tr') return 'taproot';
  const m = s.info.mempool_stats;
  if (m.spent_txo_count > 0 && s.info.chain_stats.spent_txo_count === 0) return 'mempool';
  if (s.info.chain_stats.spent_txo_count + m.spent_txo_count > 0) return 'spent-before';
  return 'hidden';
}

export function buildPlan(scan: ScanResult, input: WalletInput, shared: XpubShared): Plan {
  const hd = input.kind === 'hd' ? input : null;
  const m = hd?.threshold ?? 2;
  const n = hd?.keys.length ?? 3;
  const fees = feesOf(scan.fees);

  const groups: Group[] = scan.addresses
    .filter((s) => s.verdict.balanceSats > 0)
    .map((s) => {
      const c = s.info.chain_stats;
      const m0 = s.info.mempool_stats;
      // The genesis reward is counted by the API but can never move.
      const never = s.unspendableSats ? 1 : 0;
      const coins = s.utxos.length || Math.max(1, c.funded_txo_count + m0.funded_txo_count - c.spent_txo_count - m0.spent_txo_count - never);
      return {
        address: s.address,
        type: s.type,
        script: s.script,
        path: s.chain !== undefined ? `${s.chain}/${s.index}` : undefined,
        why: whyOf(s),
        utxos: s.utxos,
        coins,
        sats: s.utxos.length ? s.utxos.reduce((a, u) => a + u.value, 0) : s.verdict.balanceSats,
        inputVb: coins * inputVbytes(s.type, s.script, m, n),
      };
    })
    .sort((a, b) => b.sats - a.sats);

  const exposed = groups.filter((g) => g.why !== 'hidden');
  const hidden = groups.filter((g) => g.why === 'hidden');
  const sum = (gs: Group[]) => gs.reduce((a, g) => a + g.sats, 0);
  const totals = {
    sats: sum(groups),
    exposedSats: sum(exposed),
    hiddenSats: sum(hidden),
    utxos: groups.reduce((a, g) => a + g.coins, 0),
    used: scan.addresses.length,
    reused: scan.addresses.filter((s) => s.info.chain_stats.funded_txo_count + s.info.mempool_stats.funded_txo_count > 1).length,
    exposedEmpty: scan.addresses.filter((s) => s.verdict.status === 'spent').length,
  };

  const vbSeparate = exposed.reduce((a, g) => a + TX_OVERHEAD + g.inputVb + OUT_P2WPKH, 0);
  const vbCombined = exposed.length ? TX_OVERHEAD + exposed.reduce((a, g) => a + g.inputVb, 0) + OUT_P2WPKH : 0;
  const cost = {
    separate: { vb: Math.ceil(vbSeparate), sats: Math.ceil(vbSeparate * fees.low) },
    combined: { vb: Math.ceil(vbCombined), sats: Math.ceil(vbCombined * fees.low) },
  };
  const uneconomic = exposed.filter((g) => (TX_OVERHEAD + g.inputVb + OUT_P2WPKH) * fees.low > g.sats * 0.05);

  // Findings, most serious first.
  const f: Finding[] = [];
  const by = (w: Why) => exposed.filter((g) => g.why === w);
  const bare = by('in-output');
  if (bare.length) {
    f.push({
      level: 'high',
      title: 'Coins in pay-to-public-key outputs',
      figure: `${btc(sum(bare))} in ${bare.reduce((a, g) => a + g.coins, 0).toLocaleString('en-US')} ${bare.reduce((a, g) => a + g.coins, 0) === 1 ? 'output' : 'outputs'}`,
      detail:
        'A pay-to-public-key output, the kind early mining rewards used in 2009 and 2010, writes the public key itself into the blockchain. These coins have been exposed since the block that created them. Only whoever holds the private key can move them; until then they stay exposed.',
    });
  }
  const spentBefore = by('spent-before');
  if (spentBefore.length) {
    f.push({
      level: 'high',
      title: 'Coins left on addresses that have already spent',
      figure: `${btc(sum(spentBefore))} in ${spentBefore.length} ${spentBefore.length === 1 ? 'address' : 'addresses'}`,
      detail:
        'Spending from an address publishes its public key in the transaction. Whatever stayed at that address, or arrived later, now sits under a key anyone can read: the long-exposure case, where an attacker has unlimited time. This usually happens when a wallet sends change back to the same address, or when an address is reused for deposits. These coins are first in the plan.',
    });
  }
  const tap = by('taproot');
  if (tap.length) {
    f.push({
      level: 'high',
      title: 'Coins in Taproot outputs',
      figure: `${btc(sum(tap))} in ${tap.length} ${tap.length === 1 ? 'address' : 'addresses'}`,
      detail:
        'A Taproot (bc1p…) address is the tweaked public key itself, so the key has been public since the first deposit, whether or not the address ever spent. Taproot is efficient and private for everyday use, but for long-term storage under a quantum threat model it offers no hash protection. Move these to native SegWit (bc1q…) until a post-quantum output type is active.',
    });
  }
  const pending = by('mempool');
  if (pending.length) {
    f.push({
      level: 'medium',
      title: 'A spend is waiting in the mempool',
      figure: `${btc(sum(pending))} still at ${pending.length} ${pending.length === 1 ? 'address' : 'addresses'}`,
      detail:
        'An unconfirmed transaction is spending from these addresses, so their keys are visible right now while coins remain. If that spend leaves coins behind, they join the exposed set once it confirms. If it was meant to empty the address, check that it sends everything.',
    });
  }
  if (hd) {
    f.push({
      level: shared === 'yes' ? 'high' : shared === 'unsure' ? 'medium' : 'info',
      title: shared === 'yes' ? 'The xpub has been shared, so every key in this wallet is readable' : 'The xpub is a master key to every public key here',
      figure: shared === 'yes' ? `${btc(totals.sats)} under keys an xpub holder can compute` : undefined,
      detail:
        `An extended public key lets anyone compute every public key of the account, past and future. So the "hidden" coins in this report are hidden only from people who do not have the xpub. ` +
        `There is a second, sharper problem: with ordinary (unhardened) BIP-32 derivation, the xpub together with any single private key of the account gives the account's private key. Someone who holds the xpub and breaks one exposed key, with a quantum computer or a new attack, can then spend every coin in the account, including those that never left a hash. ` +
        (shared === 'no'
          ? 'You said the xpub has never left your devices, so this only matters if that changes. Keep it that way: watch-only apps, portfolio trackers, accountants and some wallet servers ask for it.'
          : 'Wallet servers (Electrum public servers, vendor apps), watch-only apps, portfolio trackers, tax tools and some exchanges may have it. That is the reason this plan moves exposed coins to a new seed, not to fresh addresses of the same one.'),
    });
  }
  const reusedFunded = scan.addresses.filter((s) => s.verdict.balanceSats > 0 && s.info.chain_stats.funded_txo_count + s.info.mempool_stats.funded_txo_count > 1 && whyOf(s) === 'hidden');
  if (reusedFunded.length) {
    f.push({
      level: 'medium',
      title: 'Addresses holding several deposits',
      figure: `${reusedFunded.length} ${reusedFunded.length === 1 ? 'address' : 'addresses'}`,
      detail:
        'These are still hidden, but the first time any one coin at the address is spent, the key becomes public for all the others. Always spend every coin at an address together. In Sparrow, select all UTXOs of the address; most wallets have an option to avoid spending from an address partially.',
    });
  }
  const multisig = groups.filter((g) => g.script?.includes('multi') || g.type === 'p2wsh');
  if (multisig.length && spentBefore.some((g) => g.script?.includes('multi') || g.type === 'p2wsh' || g.type === 'p2sh')) {
    f.push({
      level: 'info',
      title: 'A multisig spend publishes every cosigner key',
      detail:
        'Spending from a multisig address reveals the whole script, with all its public keys, not only the ones that signed. Any coins left at a multisig address that has spent are exposed under all of them. Multisig change addresses avoid this when the wallet uses a fresh change address each time, as standard coordinators do.',
    });
  }
  if (uneconomic.length) {
    f.push({
      level: 'info',
      title: 'Small coins that cost a lot to move',
      figure: `${uneconomic.length} ${uneconomic.length === 1 ? 'address' : 'addresses'}, ${btc(sum(uneconomic))}`,
      detail: `At today's low fee rate (${fees.low} sat/vB), moving each of these costs more than 5% of its value. Leave them for a quiet, low-fee day, or move them together in one transaction, knowing that combining coins tells observers they belong to one owner.`,
    });
  }
  const huge = exposed.filter((g) => txCount(g) > 1);
  if (huge.length) {
    f.push({
      level: 'info',
      title: 'Too many coins at one address for a single transaction',
      figure: huge.map((g) => `${g.coins.toLocaleString('en-US')} coins → ${txCount(g)} transactions`).join(', '),
      detail:
        'Nodes only relay transactions up to 100,000 vB. These addresses hold more coins than fit in one, so each has to be emptied in several transactions. Their keys are already public, so splitting costs nothing in exposure. Coin control lets you select a batch at a time.',
    });
  }
  if (totals.exposedEmpty) {
    f.push({
      level: 'info',
      title: 'Empty addresses with public keys',
      figure: `${totals.exposedEmpty} ${totals.exposedEmpty === 1 ? 'address' : 'addresses'}`,
      detail: 'These hold nothing now, so nothing is at risk, but their keys are public. Never receive to them again: anything sent there would be exposed from the start. Some wallets let you freeze or hide used addresses.',
    });
  }
  if (!exposed.length && totals.sats > 0) {
    f.push({
      level: 'info',
      title: 'Every coin here is behind a hash',
      detail: 'No funded address in this wallet has shown its key on chain. Nothing needs to move today. The plan below covers how to keep it that way when you spend.',
    });
  }

  const multisigAlready = !!hd?.threshold;
  return {
    totals,
    groups,
    exposed,
    hidden,
    findings: f,
    newSeed: !!hd && shared !== 'no',
    tier: tierFor(totals.sats, multisigAlready),
    fees,
    cost,
    uneconomic,
  };
}

/** Size and fee of moving these coins at a rate: one transaction per address, or all in one. */
export function moveCost(groups: Group[], rate: number) {
  const separate = groups.reduce((a, g) => a + txCount(g) * (TX_OVERHEAD + OUT_P2WPKH) + g.inputVb, 0);
  const combined = groups.length ? TX_OVERHEAD + groups.reduce((a, g) => a + g.inputVb, 0) + OUT_P2WPKH : 0;
  return {
    separate: { vb: Math.ceil(separate), sats: Math.ceil(separate * rate) },
    combined: { vb: Math.ceil(combined), sats: Math.ceil(combined * rate) },
  };
}

/** Fee to move one address's coins in a transaction of its own. */
export const groupFee = (g: Group, rate: number) => Math.ceil((txCount(g) * (TX_OVERHEAD + OUT_P2WPKH) + g.inputVb) * rate);
