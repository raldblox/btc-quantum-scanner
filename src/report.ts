/**
 * The wallet report under the map: where one address or key stands on each quantum attack vector, what
 * its holder can do, and the on-chain facts behind it. It is built from
 * the same lookup as the verdict, so it never makes requests of its own.
 */
import { parseAddress, TYPE_LABELS, type ParsedAddress } from './address';
import { formatBtc, type Assessment, type Status } from './exposure';
import { parsePublicKey } from './pubkey';
import type { RichAddress } from './rich';
import { TYPES, typeOf } from './rings';

export interface ReportInput {
  input: string;
  name: string;
  note: string;
  tag: string;
  result?: Assessment;
  error?: string;
  rich?: RichAddress;
  richDate: string;
  /** Whose wallet this is, when it is a labelled one, so the steps speak to its holder rather than the visitor. */
  labelled: boolean;
  explorer?: string;
  source?: Node;
}

export const STATUS_LABEL: Record<Status, string> = {
  exposed: 'Key exposed',
  hidden: 'Key hidden',
  spent: 'Key exposed, empty',
  unused: 'Unused',
  unknown: 'Unknown',
};

/** What each output type writes on chain: the thing an attacker gets to work on. */
const STORES: Record<string, string> = {
  key: 'The public key itself, in pay-to-public-key outputs, or a hash of it in any address made from it.',
  p2pkh: 'A 20-byte hash of the public key. The key itself appears with the first spend.',
  p2sh: 'A 20-byte hash of a script. The script, and the keys in it, appear with the first spend.',
  p2wpkh: 'A 20-byte hash of the public key. The key itself appears with the first spend.',
  p2wsh: 'A 32-byte hash of a script. The script, and the keys in it, appear with the first spend.',
  p2tr: 'A 32-byte public key (tweaked by any script tree), written into the address itself.',
  'witness-unknown': 'A witness program whose rules are not defined yet.',
};

const REVEALED: Record<NonNullable<Assessment['revealedBy']>, string> = {
  output: 'Written in full into a pay-to-public-key output.',
  address: 'It is part of the address, so every deposit puts it on chain.',
  spend: 'Shown by an earlier spend, which has to publish the key to sign.',
  mempool: 'Shown by a spend now waiting in the mempool.',
};

export function renderReport(target: HTMLElement, r: ReportInput): void {
  const a = r.result;
  const key = parsePublicKey(r.input);
  const t = key ? null : safeType(r.input);
  const status: Status | 'error' | 'pending' = a?.status ?? (r.error ? 'error' : 'pending');
  target.dataset.status = status;

  const head = el('header', 'rp-head');
  const who = el('div', 'rp-who');
  who.append(el('p', 'rp-tag', r.tag), el('h2', 'rp-name', r.name), el('code', 'rp-id', r.input));
  const verdict = el('div', 'rp-verdict');
  const pill = el('span', `pill ${status}`);
  pill.append(el('i', 'dot'), a ? STATUS_LABEL[a.status] : r.error ? 'Not checked' : 'Checking…');
  verdict.append(pill);
  if (a) {
    const fig = el('p', 'rp-figure');
    fig.append(formatBtc(a.balanceSats), ' ', el('span', 'unit', 'BTC'));
    verdict.append(fig);
  }
  head.append(who, verdict);

  const body = el('div', 'rp-body');
  if (a && a.status !== 'unknown') {
    body.append(vectors(a, t), pathForward(a, r.labelled, t));
  } else {
    body.append(el('p', 'rp-reason', a?.reason ?? r.error ?? 'Looking this up…'));
  }
  body.append(details(r, a, key !== null, t));

  const foot = el('footer', 'rp-foot');
  if (r.source) foot.append(r.source);
  target.replaceChildren(head, body, foot);
}

// ── Attack vectors ──────────────────────────────────────────────────────────────────────────────────

type State = 'open' | 'window' | 'closed' | 'none';
interface Vector {
  name: string;
  how: string;
  state: State;
  chip: string;
  stat: string;
  statLbl: string;
  /** How much of the coins' life the attack has to work in, 0 to 1. */
  window: number;
  here: string;
}

const CHIP: Record<State, string> = { open: 'open', window: 'window', closed: 'closed', none: 'none' };

/**
 * The three ways a quantum computer could reach bitcoin, as the research names them, and where this
 * address stands on each. All three start from, or end at, the public key.
 */
function vectors(a: Assessment, t: ParsedAddress['type'] | null): HTMLElement {
  const pub = a.revealedBy !== undefined;
  const empty = a.balanceSats === 0;
  const keyInOutput = t === 'p2tr' || a.revealedBy === 'output' || a.revealedBy === 'address';
  const bits = t === 'p2wsh' ? 256 : 160;
  const what = t === 'p2sh' || t === 'p2wsh' ? 'script' : 'key';

  const long: Vector = pub
    ? {
        name: 'Long-exposure attack',
        how: 'Shor’s algorithm, or a new mathematical break of the curve, works out the private key from a public key that is already on chain.',
        state: empty ? 'none' : 'open',
        chip: empty ? 'Open, nothing to take' : 'Open',
        stat: 'No limit',
        statLbl: 'time to attack',
        window: 1,
        here: empty
          ? 'The key is public, but the address is empty. Coins sent here later would be exposed.'
          : `The public key is on chain${a.revealedBy === 'spend' || a.revealedBy === 'mempool' ? ' from an earlier spend' : ''}, so all ${short(a.balanceSats)} BTC sit within reach for as long as they stay.`,
      }
    : {
        name: 'Long-exposure attack',
        how: 'Shor’s algorithm, or a new mathematical break of the curve, works out the private key from a public key that is already on chain.',
        state: 'closed',
        chip: 'Closed',
        stat: 'None',
        statLbl: 'public key on chain',
        window: 0,
        here: `Only a hash of the ${what} is on chain, so there is no public key to start from.`,
      };

  const shortV: Vector = {
    name: 'Short-exposure attack',
    how: 'A spend has to publish the public key. An attacker would break it while the spend waits for a block, then race it with a higher fee.',
    state: pub ? 'none' : 'window',
    chip: pub ? 'Overtaken' : 'While spending',
    stat: '~10 min',
    statLbl: 'per spend, until the next block',
    window: 0.04,
    here: pub
      ? 'The key is already public, so the long-exposure attack would come first.'
      : 'The coins are safe while they sit. The only opening is the few minutes after each spend is sent.',
  };

  const hash: Vector = keyInOutput
    ? {
        name: 'Hash attack',
        how: 'Grover’s algorithm searches for a public key that matches an address hash. It only gives a square-root speed-up.',
        state: 'none',
        chip: 'Not relevant',
        stat: 'No hash',
        statLbl: 'protects this key',
        window: 0,
        here: t === 'p2tr' ? 'A Taproot address is the public key itself, so there is no hash to break.' : 'The key is written on chain in full, so there is no hash to break.',
      }
    : pub
      ? {
          name: 'Hash attack',
          how: 'Grover’s algorithm searches for a public key that matches an address hash. It only gives a square-root speed-up.',
          state: 'none',
          chip: 'Bypassed',
          stat: 'Bypassed',
          statLbl: 'the key is already public',
          window: 0,
          here: `The hash protected the ${what} until it was published. It no longer does.`,
        }
      : {
          name: 'Hash attack',
          how: 'Grover’s algorithm searches for a public key that matches an address hash. It only gives a square-root speed-up.',
          state: 'closed',
          chip: 'Out of reach',
          stat: `2^${bits / 2}`,
          statLbl: `steps to reverse a ${bits}-bit hash`,
          window: 0,
          here: 'Considered out of reach, even for a quantum computer. This is what keeps an unspent address safe.',
        };

  return vectorSection([long, shortV, hash]);
}

/**
 * The same three attacks for coins moved, with a fresh key, into a P2MR output (BIP-360, a draft).
 * The output holds only the Merkle root of its spending scripts, so no key waits on chain; a spend
 * still shows one Schnorr key, since BIP-360 adds no post-quantum signatures.
 */
const AFTER: Vector[] = [
  {
    name: 'Long-exposure attack',
    how: 'Shor’s algorithm, or a new mathematical break of the curve, works out the private key from a public key that is already on chain.',
    state: 'closed',
    chip: 'Closed',
    stat: 'None',
    statLbl: 'public key on chain',
    window: 0,
    here: 'A P2MR output holds only the Merkle root of its spending scripts. There is no key-path spend, so no key waits on chain.',
  },
  {
    name: 'Short-exposure attack',
    how: 'A spend has to publish the public key. An attacker would break it while the spend waits for a block, then race it with a higher fee.',
    state: 'window',
    chip: 'While spending',
    stat: '~10 min',
    statLbl: 'per spend, until the next block',
    window: 0.04,
    here: 'A spend still shows one script and its Schnorr key. BIP-360 adds no post-quantum signatures; that is left to a later proposal.',
  },
  {
    name: 'Hash attack',
    how: 'Grover’s algorithm searches for scripts that match the committed hash. It only gives a square-root speed-up.',
    state: 'closed',
    chip: 'Out of reach',
    stat: '2^128',
    statLbl: 'steps to reverse a 256-bit Merkle root',
    window: 0,
    here: 'The root is a 256-bit hash, longer than the 160-bit hash in a legacy address.',
  },
];

function vectorSection(today: Vector[]): HTMLElement {
  const box = el('section', 'rp-vectors');
  const bar = el('div', 'rp-vbar');
  bar.append(el('h3', '', 'Attack vectors'));
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Show attack vectors');
  const now = el('button', '', 'Today');
  const after = el('button', '', 'After BIP-360');
  for (const b of [now, after]) b.type = 'button';
  seg.append(now, after);
  bar.append(seg);
  const grid = el('div', 'rp-vgrid');
  const note = el('p', 'rp-today');
  const show = (sim: boolean) => {
    now.setAttribute('aria-pressed', String(!sim));
    after.setAttribute('aria-pressed', String(sim));
    box.classList.toggle('is-p2mr', sim);
    grid.replaceChildren(...(sim ? AFTER : today).map(vectorCard));
    note.replaceChildren(
      ...(sim
        ? [
            el('b', '', 'Simulation. '),
            'BIP-360 (P2MR, bc1z… addresses) is a draft and not active. Until a soft fork activates it, anyone can spend coins sent to a bc1z… address. Once it does, move to it with a fresh key: a script tree built from a key that is already public can be rebuilt by an attacker.',
          ]
        : ['Each attack needs a large, error-corrected quantum computer, or a new mathematical break of the curve bitcoin signs with. Neither exists today.']),
    );
  };
  now.addEventListener('click', () => show(false));
  after.addEventListener('click', () => show(true));
  show(false);
  box.append(bar, grid, note);
  return box;
}

function vectorCard(v: Vector): HTMLElement {
  const card = el('article', `rp-v ${CHIP[v.state]}`);
  const top = el('div', 'rp-v-top');
  top.append(el('h4', '', v.name), el('span', 'rp-chip', v.chip));
  const stat = el('p', 'rp-v-stat');
  const value = el('b', '');
  const sup = /^2\^(\d+)$/.exec(v.stat);
  if (sup) value.append('2', el('sup', '', sup[1]));
  else value.append(v.stat);
  stat.append(value, el('span', '', v.statLbl));
  const meter = el('div', 'rp-meter');
  meter.setAttribute('aria-hidden', 'true');
  const fill = el('i', '');
  fill.style.width = `${v.window * 100}%`;
  meter.append(fill);
  card.append(top, stat, meter, el('p', 'rp-v-here', v.here), el('p', 'rp-v-how', v.how));
  return card;
}

// ── Details ─────────────────────────────────────────────────────────────────────────────────────────

function details(r: ReportInput, a: Assessment | undefined, isKey: boolean, t: ParsedAddress['type'] | null): HTMLElement {
  const box = el('details', 'rp-more');
  box.append(el('summary', '', 'On-chain details'));
  const grid = el('div', 'rp-facts');
  if (a) grid.append(activityFacts(a, isKey, t));
  const type = TYPES[typeOf(r.input) ?? 0]!;
  const key = parsePublicKey(r.input);
  const isScript = t === 'p2sh' || t === 'p2wsh';
  const typeItems: [string, string][] = [
    ['Type', key ? `Public key, ${key.compressed ? 'compressed' : 'uncompressed'}` : t ? TYPE_LABELS[t] : type.name],
    ['Since', key ? '2009, the first blocks' : type.year],
    ['On chain', STORES[key ? 'key' : (t ?? 'p2pkh')]!],
  ];
  if (a) typeItems.push([isScript ? 'Keys' : 'Key', a.revealedBy ? (isScript ? 'Shown by an earlier spend, which publishes the script and the keys in it.' : REVEALED[a.revealedBy]) : 'Not on chain yet. Only a hash is.']);
  if (isScript) typeItems.push(['Multisig', 'A script can hold several keys. If it needs several signatures, each of those keys would have to be broken.']);
  grid.append(dl('Output type', typeItems));
  if (r.rich) {
    const items: [string, string][] = [
      ['Rank', `Number ${r.rich.rank.toLocaleString('en-US')} by balance among all addresses`],
      ['Then', `${formatBtc(r.rich.sats)} BTC, ${STATUS_LABEL[r.rich.status].toLowerCase()}`],
    ];
    if (a) {
      const d = a.balanceSats - r.rich.sats;
      items.push(['Change', d === 0 ? 'None' : `${d > 0 ? '+' : '−'}${formatBtc(Math.abs(d))} BTC`]);
    }
    grid.append(dl(`Snapshot, ${r.richDate}`, items));
  }
  box.append(grid);
  if (a?.parts) box.append(partsBlock(a.parts, r.explorer));
  return box;
}

function activityFacts(a: Assessment, isKey: boolean, t: ParsedAddress['type'] | null): HTMLElement {
  const act = a.activity;
  if (!act) return el('div', '');
  const n = (x: number) => x.toLocaleString('en-US');
  // Totals past 2^53 satoshis are only exact to a few satoshis, so they are shown in whole BTC.
  const btc = (sats: number) => (sats > Number.MAX_SAFE_INTEGER ? `about ${n(Math.round(sats / 1e8))}` : formatBtc(sats));
  const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`;
  return dl('Activity', [
    ['Received', `${btc(act.receivedSats)} BTC in ${plural(act.outputs, 'output', 'outputs')}`],
    ['Sent', act.spentOutputs ? `${btc(act.sentSats)} BTC from ${plural(act.spentOutputs, 'output', 'outputs')}` : 'Never'],
    ['Transactions', `${n(act.txs)}${act.pendingTxs ? `, plus ${n(act.pendingTxs)} waiting in the mempool` : ''}`],
    ...(!isKey && t !== 'p2tr' && act.outputs > 1
      ? [['Reuse', act.spentOutputs ? `Paid ${n(act.outputs)} times and has spent, so coins that arrived after the first spend sit under a public key.` : `Paid ${n(act.outputs)} times and never spent. Reuse alone has not shown the key yet.`] as [string, string]]
      : []),
  ]);
}

function partsBlock(parts: NonNullable<Assessment['parts']>, explorer?: string): HTMLElement {
  const box = el('div', 'rp-parts');
  box.append(el('h3', '', 'Where this key holds coins'));
  const table = el('table', 'parts');
  const head = table.createTHead().insertRow();
  for (const h of ['Locked as', 'Address', 'Balance']) {
    const th = el('th', '', h);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const p of parts) {
    const tr = body.insertRow();
    const label = tr.insertCell();
    label.textContent = p.label;
    if (p.note) label.append(el('span', 'part-note', p.note));
    const addr = tr.insertCell();
    if (p.address && explorer) addr.append(link(explorer + p.address, p.address));
    else addr.append(el('span', 'hint', p.address ?? 'No address form'));
    const bal = tr.insertCell();
    bal.className = 'num';
    bal.textContent = `${formatBtc(p.balanceSats)} BTC`;
  }
  box.append(table);
  return box;
}

// ── Path forward ────────────────────────────────────────────────────────────────────────────────────

function pathForward(a: Assessment, labelled: boolean, t: ParsedAddress['type'] | null): HTMLElement {
  const box = el('section', 'rp-forward');
  box.append(el('h3', '', labelled ? 'What its holder can do' : 'What you can do'));
  const fresh = t === 'p2tr' ? 'a fresh bc1q… address' : 'a fresh, never-used address';
  const bip = 'Follow BIP-360, a draft output type that keeps keys off chain while coins sit. Once it is live, moving coins into it with a fresh key ends the long exposure.';
  const steps: Record<Status, string[]> = {
    exposed: ['Nothing is urgent. No computer can do this today.', `Send the full balance in one transaction to ${fresh}. That hides the key behind a hash again.`, 'Stop receiving to this address.', bip],
    spent: ['Nothing is held here, so nothing is at risk.', 'Don’t send coins here again: the key is public.', 'Check the wallet’s other addresses for reuse.'],
    hidden: ['Nothing to do while the coins sit.', 'When you spend, send the whole balance in one transaction, change to a fresh address.', 'Keep the public key and xpub private.', bip],
    unused: ['Nothing has happened here yet.', 'Use it once: receive, then spend the whole balance in one transaction.'],
    unknown: ['This output type is not defined yet.', 'Ask your wallet provider what it is.'],
  };
  const ol = el('ol', '');
  for (const s of steps[a.status]) ol.append(el('li', '', s));
  box.append(ol);
  return box;
}

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────────────


function dl(title: string, items: [string, string][]): HTMLElement {
  const box = el('section', 'rp-dl');
  box.append(el('h3', '', title));
  const list = el('dl', '');
  for (const [k, v] of items) list.append(el('dt', '', k), el('dd', '', v));
  box.append(list);
  return box;
}


function safeType(input: string): ParsedAddress['type'] | null {
  try {
    return parseAddress(input).type;
  } catch {
    return null;
  }
}

function short(sats: number): string {
  const btc = sats / 1e8;
  if (btc === 0) return '0';
  if (btc >= 1000) return Math.round(btc).toLocaleString('en-US');
  if (btc >= 1) return btc.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return btc.toLocaleString('en-US', { maximumSignificantDigits: 3 });
}


function link(href: string, text: string): HTMLAnchorElement {
  const a = el('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
