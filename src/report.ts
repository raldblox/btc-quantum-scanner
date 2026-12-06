/**
 * The wallet report under the map: everything the scanner knows about one address or key, drawn as an
 * attack path and an exposure window, with the on-chain facts and a calm path forward. It is built from
 * the same lookup as the verdict, so it never makes requests of its own.
 */
import { parseAddress, TYPE_LABELS, type ParsedAddress } from './address';
import { formatBtc, type Assessment, type Status } from './exposure';
import { parsePublicKey } from './pubkey';
import type { RichAddress } from './rich';
import { RINGS, ringOf, TYPES, typeOf } from './rings';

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
  exposed: 'Exposed',
  hidden: 'Hidden',
  spent: 'Empty, key public',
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

/** A 2009 block reward: the size of most Satoshi-era keys. */
const EARLY_REWARD = 50;

export function renderReport(target: HTMLElement, r: ReportInput): void {
  const a = r.result;
  const key = parsePublicKey(r.input);
  const t = key ? null : safeType(r.input);
  const script = t === 'p2sh' || t === 'p2wsh';
  const status: Status | 'error' | 'pending' = a?.status ?? (r.error ? 'error' : 'pending');
  target.dataset.status = status;

  const head = el('header', 'rp-head');
  head.append(el('p', 'rp-tag', r.tag), el('h2', 'rp-name', r.name));
  if (r.note) head.append(el('p', 'rp-note', r.note));
  head.append(el('code', 'rp-id', r.input));
  const line = el('div', 'rp-verdict');
  const pill = el('span', `pill ${status}`);
  pill.append(el('i', 'dot'), a ? STATUS_LABEL[a.status] : r.error ? 'Not checked' : 'Checking…');
  line.append(pill);
  if (a) {
    const fig = el('p', 'rp-figure');
    fig.append(formatBtc(a.balanceSats), ' ', el('span', 'unit', 'BTC'));
    line.append(fig);
  }
  head.append(line);
  head.append(el('p', 'rp-reason', a?.reason ?? r.error ?? 'Looking this up…'));

  const body = el('div', 'rp-body');
  if (a) {
    body.append(
      figure('How an attack would reach these coins', attackPath(r.input, a, key !== null, t), attackCaption(a, script)),
      figure('How long the key is visible', exposureWindow(a), windowCaption(a)),
    );
    if (a.parts) body.append(partsBlock(a.parts, r.explorer));
    body.append(facts(r, a, key !== null, t, script));
    body.append(pathForward(a, r.labelled, t));
  } else {
    body.append(facts(r, undefined, key !== null, t, script));
  }

  const foot = el('footer', 'rp-foot');
  if (r.source) foot.append(r.source);
  target.replaceChildren(head, body, foot);
}

// ── Graphics ────────────────────────────────────────────────────────────────────────────────────────

/** Private key → public key → address → coins, with the way back an attacker would need. */
function attackPath(input: string, a: Assessment, isKey: boolean, t: ParsedAddress['type'] | null): SVGSVGElement {
  const pub = a.revealedBy !== undefined;
  const taproot = t === 'p2tr';
  const bare = isKey && a.revealedBy === 'output';
  const empty = a.balanceSats === 0;
  const W = 790;
  const xs = [80, 290, 500, 710];
  const y = 46;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} 166`, class: 'rp-path', role: 'img' });
  svg.append(svgTitle(`Attack path: the public key is ${pub ? 'on chain' : 'not on chain yet'}.`));

  const nodes: { title: string; sub: string; cls: string }[] = [
    { title: 'Private key', sub: 'Only the owner has it', cls: 'n-secret' },
    { title: 'Public key', sub: pub ? 'On chain' : 'Not on chain yet', cls: pub ? 'n-open' : 'n-closed' },
    taproot
      ? { title: 'Address', sub: 'Is the key itself', cls: 'n-open' }
      : bare
        ? { title: 'Output', sub: 'Locks to the key', cls: 'n-open' }
        : { title: isKey ? 'Addresses' : 'Address', sub: script(input) ? 'Hash of a script' : 'Hash of the key', cls: pub ? 'n-plain' : 'n-shield' },
    { title: 'Coins', sub: `${short(a.balanceSats)} BTC`, cls: empty ? 'n-plain' : pub ? 'n-open' : 'n-plain' },
  ];
  const links = ['derives', taproot || bare ? 'is written in' : 'hashes to', 'holds'];

  // Forward arrows: always easy.
  for (let i = 0; i < 3; i++) {
    const x1 = xs[i]! + 70;
    const x2 = xs[i + 1]! - 70;
    svg.append(svgEl('line', { x1, y1: y, x2: x2 - 6, y2: y, class: 'fwd' }));
    svg.append(svgEl('path', { d: `M${x2 - 8},${y - 4} L${x2},${y} L${x2 - 8},${y + 4}`, class: 'fwd-head' }));
    svg.append(svgText(links[i]!, (x1 + x2) / 2, y - 10, 'lbl'));
  }
  nodes.forEach((n, i) => {
    const g = svgEl('g', { class: `node ${n.cls}` });
    g.append(svgEl('rect', { x: xs[i]! - 70, y: y - 30, width: 140, height: 60, rx: 10 }));
    g.append(svgText(n.title, xs[i]!, y - 4, 'n-title'));
    g.append(svgText(n.sub, xs[i]!, y + 15, 'n-sub'));
    svg.append(g);
  });

  // The way back, from the public key to the private key: the step a quantum computer or a curve break would take.
  const back = svgEl('path', { d: `M${xs[1]},${y + 32} C${xs[1]},${y + 92} ${xs[0]},${y + 92} ${xs[0]},${y + 34}`, class: pub ? 'back open' : 'back closed' });
  svg.append(back);
  svg.append(svgEl('path', { d: `M${xs[0]! - 5},${y + 42} L${xs[0]},${y + 33} L${xs[0]! + 5},${y + 42}`, class: pub ? 'back-head open' : 'back-head closed' }));
  svg.append(svgText(pub ? 'The way back: no computer can take it today' : 'The way back needs the public key first', (xs[0]! + xs[1]!) / 2, y + 108, pub ? 'back-lbl open' : 'back-lbl'));
  if (!pub && !taproot && !bare) {
    // The hash is the shield while the key stays hidden.
    svg.append(svgText('the only thing on chain', xs[2]!, y + 50, 'lbl shield'));
  }
  return svg;
}

/** Arrive → sit → spend → confirmed, with the stretch where the key is visible shaded. */
function exposureWindow(a: Assessment): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 720 92', class: 'rp-window', role: 'img' });
  const L = 40;
  const R = 680;
  const y = 36;
  const spend = 560;
  const conf = 610;
  const pub = a.revealedBy !== undefined;
  const empty = a.balanceSats === 0;
  const unused = a.status === 'unused';
  svg.append(svgTitle(pub ? 'The key stays visible for as long as the coins sit.' : 'The key is visible only while a spend waits for its block.'));

  svg.append(svgEl('line', { x1: L, y1: y, x2: R, y2: y, class: 'axis' }));
  if (!unused) {
    if (pub && !empty) {
      svg.append(svgEl('rect', { x: L, y: y - 9, width: R - L, height: 18, rx: 3, class: 'band open' }));
      svg.append(svgText('Key visible the whole time the coins sit', (L + R) / 2, y + 4, 'band-lbl'));
    } else if (pub && empty) {
      svg.append(svgEl('rect', { x: L, y: y - 9, width: R - L, height: 18, rx: 3, class: 'band spent' }));
      svg.append(svgText('Key visible, but nothing left to take', (L + R) / 2, y + 4, 'band-lbl'));
    } else {
      svg.append(svgEl('rect', { x: spend, y: y - 9, width: conf - spend, height: 18, rx: 3, class: 'band brief' }));
      svg.append(svgText('Only a hash is visible while the coins sit', (L + spend) / 2, y - 16, 'lbl'));
    }
  }
  const ticks: [number, string][] = [
    [L, 'Coins arrive'],
    [spend, 'Spend sent'],
    [conf, 'In a block'],
  ];
  for (const [x, label] of ticks) {
    svg.append(svgEl('line', { x1: x, y1: y + 12, x2: x, y2: y + 20, class: 'tick' }));
    svg.append(svgText(label, x, y + 36, 'lbl', x === L ? 'start' : x === conf ? 'start' : 'end'));
  }
  if (!pub && !unused) svg.append(svgText('about 10 minutes', (spend + conf) / 2, y - 16, 'lbl brief'));
  if (unused) svg.append(svgText('Nothing has arrived yet', (L + R) / 2, y - 14, 'lbl'));
  return svg;
}

function attackCaption(a: Assessment, isScript: boolean): string {
  if (!a.revealedBy) {
    return `Going forward is easy: a private key gives its public key, and the public key gives the address. Going back is the hard part, and it starts from the public key. Here only a hash of ${isScript ? 'the script' : 'it'} is on chain, so there is nothing to start from.`;
  }
  return `Going forward is easy: a private key gives its public key. Going back, from the public key to the private key, is what Shor's algorithm on a large quantum computer, or a new mathematical attack on the curve, would do. No computer can do it today. The public key here is already on chain, so ${a.balanceSats ? 'these coins would be within reach if that ever changes' : 'anything sent here later would be within reach if that ever changes'}.`;
}

function windowCaption(a: Assessment): string {
  if (a.status === 'unused') return 'Nothing has happened at this address yet.';
  if (a.revealedBy) return 'A key that is on chain stays there. An attacker would have as long as the coins sit still, which is why this is called long exposure.';
  return 'A hidden key appears only when its coins move, and stays out of reach once the spend is in a block. An attacker would need to break it in those minutes, which is why this is called short exposure.';
}

// ── Facts ───────────────────────────────────────────────────────────────────────────────────────────

function facts(r: ReportInput, a: Assessment | undefined, isKey: boolean, t: ParsedAddress['type'] | null, isScript: boolean): HTMLElement {
  const grid = el('div', 'rp-facts');
  if (a) grid.append(exposureFacts(r.input, a, isScript), activityFacts(a, isKey, t));
  const type = TYPES[typeOf(r.input) ?? 0]!;
  const key = parsePublicKey(r.input);
  grid.append(
    dl('Output type', [
      ['Type', key ? `Public key, ${key.compressed ? 'compressed' : 'uncompressed'}` : t ? TYPE_LABELS[t] : type.name],
      ['Since', key ? '2009, the first blocks' : type.year],
      ['On chain', STORES[key ? 'key' : (t ?? 'p2pkh')]!],
    ]),
  );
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
  return grid;
}

function exposureFacts(input: string, a: Assessment, isScript: boolean): HTMLElement {
  const ring = ringOf(input, a.status);
  const long = ring === 0 || ring === 1;
  const items: [string, string][] = [
    ['Ring', ring === null ? 'Unknown' : RINGS[ring]!.label],
    ['Class', a.status === 'unused' ? 'Nothing here yet' : long ? 'Long exposure' : 'Short exposure'],
    [isScript ? 'Keys' : 'Key', a.revealedBy ? (isScript ? 'Shown by an earlier spend, which publishes the script and the keys in it.' : REVEALED[a.revealedBy]) : 'Not on chain yet. Only a hash is.'],
  ];
  if (a.balanceSats > 0) {
    const ratio = a.balanceSats / 1e8 / EARLY_REWARD;
    items.push([
      'At stake',
      `${formatBtc(a.balanceSats)} BTC under ${isScript ? 'this script' : 'this one key'}${ratio >= 2 ? `, about ${Math.round(ratio).toLocaleString('en-US')} times a 2009 mining key's 50 BTC` : ''}`,
    ]);
  }
  if (isScript) items.push(['Multisig', 'A script can hold several keys. If it needs several signatures, each of those keys would have to be broken.']);
  return dl('Exposure', items);
}

function activityFacts(a: Assessment, isKey: boolean, t: ParsedAddress['type'] | null): HTMLElement {
  const act = a.activity;
  if (!act) return el('div', '');
  const n = (x: number) => x.toLocaleString('en-US');
  // Totals past 2^53 satoshis are only exact to a few satoshis, so they are shown in whole BTC.
  const btc = (sats: number) => (sats > Number.MAX_SAFE_INTEGER ? `about ${n(Math.round(sats / 1e8))}` : formatBtc(sats));
  const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`;
  const box = dl('On chain', [
    ['Received', `${btc(act.receivedSats)} BTC in ${plural(act.outputs, 'output', 'outputs')}`],
    ['Sent', act.spentOutputs ? `${btc(act.sentSats)} BTC from ${plural(act.spentOutputs, 'output', 'outputs')}` : 'Never'],
    ['Transactions', `${n(act.txs)}${act.pendingTxs ? `, plus ${n(act.pendingTxs)} waiting in the mempool` : ''}`],
    ...(!isKey && t !== 'p2tr' && act.outputs > 1
      ? [
          [
            'Reuse',
            act.spentOutputs
              ? `Paid ${n(act.outputs)} times and has spent, so whatever arrived after the first spend landed under a public key.`
              : `Paid ${n(act.outputs)} times and never spent. Reuse alone has not shown the key yet.`,
          ] as [string, string],
        ]
      : []),
  ]);
  // Outputs: spent and still unspent, as one bar.
  if (act.outputs > 0) {
    const unspent = act.outputs - act.spentOutputs;
    const bar = el('div', 'rp-bar');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', `${n(unspent)} of ${n(act.outputs)} outputs unspent`);
    const fill = el('i', 'unspent');
    fill.style.width = `${Math.max(unspent ? 1.5 : 0, (unspent / act.outputs) * 100)}%`;
    bar.append(fill);
    const legend = el('p', 'rp-bar-lbl', `${n(unspent)} unspent of ${plural(act.outputs, 'output', 'outputs')} received`);
    box.append(bar, legend);
  }
  return box;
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
  box.append(el('h3', '', labelled ? 'Path forward, for whoever holds it' : 'Path forward'));
  const fresh = t === 'p2tr' ? 'a fresh bc1q… address (a Taproot address would show its key again)' : 'a fresh address that has never received or spent';
  const bip = 'Watch BIP-360 (P2MR), a draft for a quantum-resistant output type. Once a type like it is live, moving coins into it would end this exposure.';
  const steps: Record<Status, string[]> = {
    exposed: [
      'Nothing has to happen today. No computer can work out a bitcoin private key from its public key.',
      `When it suits you, send the full balance in one transaction to ${fresh}. That puts the key back behind a hash.`,
      'Stop receiving to this address. Anything sent here lands under a key that is already public.',
      bip,
    ],
    spent: [
      'Nothing is held here, so nothing here is at risk.',
      'Do not send coins to this address again: its key is already public.',
      'Check the other addresses in the same wallet, in case any of them were reused.',
    ],
    hidden: [
      'Nothing to do while the coins sit. Only a hash of the key is on chain.',
      'When you spend, send the whole balance in one transaction, with any change to a fresh address, so nothing stays behind a key that the spend reveals.',
      'Keep the public key and any xpub private. Wallet services and watch-only apps that hold them can reveal them.',
      bip,
    ],
    unused: ['Nothing has happened at this address.', 'Use it once: receive, then spend the whole balance in one transaction.'],
    unknown: ['This output type is not defined yet, so its exposure cannot be assessed.', 'Ask your wallet provider what this address type is.'],
  };
  const ol = el('ol', '');
  for (const s of steps[a.status]) ol.append(el('li', '', s));
  box.append(ol);
  return box;
}

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────────────

function figure(title: string, art: SVGSVGElement, caption: string): HTMLElement {
  const f = el('figure', 'rp-fig');
  f.append(el('h3', '', title), art);
  const c = el('figcaption', '', caption);
  f.append(c);
  return f;
}

function dl(title: string, items: [string, string][]): HTMLElement {
  const box = el('section', 'rp-dl');
  box.append(el('h3', '', title));
  const list = el('dl', '');
  for (const [k, v] of items) list.append(el('dt', '', k), el('dd', '', v));
  box.append(list);
  return box;
}

function script(input: string): boolean {
  const t = safeType(input);
  return t === 'p2sh' || t === 'p2wsh';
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

const SVG = 'http://www.w3.org/2000/svg';
function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}
function svgText(text: string, x: number, y: number, cls: string, anchor = 'middle'): SVGTextElement {
  const t = svgEl('text', { x, y, class: cls, 'text-anchor': anchor });
  t.textContent = text;
  return t;
}
function svgTitle(text: string): SVGTitleElement {
  const t = svgEl('title', {});
  t.textContent = text;
  return t;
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
