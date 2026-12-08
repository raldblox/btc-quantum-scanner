import { TYPE_LABELS } from './address';
import { DEFAULT_ENDPOINT } from './esplora';
import { btc, buildPlan, groupFee, MAX_TX_VB, moveCost, txCount, type Finding, type Group, type Plan, type XpubShared } from './plan';
import { scanWallet, GAP, type ScanResult } from './walletscan';
import { parseWalletInput, SCRIPT_LABEL, type WalletInput } from './xpub';
import { thumb } from './seg';
import { runShor, show as showPt, type ShorRun } from './shor';
import { classicalYears, findKey, N, roettelerQubits, sci, SEC2, SOURCES, timeForward, type KeyEvidence } from './attack';

declare const __VERSION__: string;

const EXPLORER = 'https://mempool.space/address/';
const SITE = 'btc-quantum-scanner.vercel.app';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = $('report');
const out = $('w-report');
const endpoint = $<HTMLInputElement>('endpoint');
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function link(href: string, text: string): HTMLAnchorElement {
  const a = el('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
function button(text: string, cls: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
/** An address as a link: shortened on screen, in full on paper. */
function addrLink(address: string): HTMLAnchorElement {
  const a = link(EXPLORER + address, '');
  a.append(el('span', 'rv-short', short(address)), el('span', 'rv-full', address));
  return a;
}
const short = (a: string) => (a.length > 22 ? `${a.slice(0, 10)}…${a.slice(-8)}` : a);
const sats = (n: number) => `${n.toLocaleString('en-US')} sats`;

/** What the report is about: the pasted text, and a name when the map knows the wallet. */
interface Subject {
  text: string;
  name?: string;
}
let controller: AbortController | undefined;
let last: { scan: ScanResult; input: WalletInput; plan: Plan; shared: XpubShared; subject: Subject; id: string } | undefined;

/** A short, stable reference for one report: the block it was read at and a hash of what was scanned. Never the input itself. */
function reportId(text: string, height: number): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `QEA-${height || 0}-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6)}`;
}

function kindOf(wallet: WalletInput): string {
  if (wallet.kind === 'list') {
    if (wallet.addresses.length === 1) return /^0[234]/.test(wallet.addresses[0] ?? '') ? 'Public key' : 'Address';
    return `${wallet.addresses.length} addresses and keys`;
  }
  return `${wallet.typed ? SCRIPT_LABEL[wallet.script] : 'Extended public key'}${wallet.threshold ? `, ${wallet.threshold}-of-${wallet.keys.length} multisig` : ''}`;
}

function refOf(text: string): string {
  const first = text.split(/\s+/)[0] ?? '';
  return first.length > 40 ? `${first.slice(0, 18)}…${first.slice(-14)}` : first;
}

/** The overall verdict on the cover, in plain words. */
function verdictOf(plan: Plan): { word: string; tone: 'red' | 'amber' | 'violet' | 'mute'; line: string } {
  const t = plan.totals;
  if (!t.sats) return { word: 'No coins', tone: 'mute', line: t.exposedEmpty ? 'Empty now. Some of its addresses have keys on chain: never receive to them again.' : 'Nothing is held here right now.' };
  if (t.exposedSats >= t.sats) return { word: 'Exposed', tone: 'red', line: 'Every coin sits behind a public key that is on chain.' };
  if (t.exposedSats > 0) return { word: 'Partly exposed', tone: 'amber', line: `${Math.round((t.exposedSats / t.sats) * 1000) / 10}% of the coins sit behind a public key that is on chain.` };
  if (plan.newSeed && plan.hidden.length) return { word: 'Hidden', tone: 'violet', line: 'Every key is behind a hash on chain. Anyone holding the xpub can still compute them.' };
  return { word: 'Hidden', tone: 'violet', line: 'Every coin sits behind a hash. No public key is on chain.' };
}

/** The mark every screenshot carries: the scanner's name and address, as a seal in the corner. */
function seal(id?: string): HTMLElement {
  const s = el('div', 'rv-seal');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML =
    '<svg viewBox="0 0 20 20" width="18" height="18"><circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="10" cy="10" r="4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/><circle cx="10" cy="10" r="1.4" fill="currentColor"/></svg>';
  const t = el('span', 'rv-seal-t');
  t.append(el('b', '', 'Exposure Scanner'), el('span', '', id ? `${SITE} · ${id}` : SITE));
  s.append(t);
  return s;
}

/** Runs a report for a wallet and opens the report view. Used by the map card and the hero search. */
export function runWalletReport(text: string, name?: string): void {
  let wallet: WalletInput;
  const subject: Subject = { text: text.trim(), name };
  view.hidden = false;
  try {
    wallet = parseWalletInput(subject.text);
  } catch (err) {
    out.replaceChildren(cover(subject, undefined, { error: err instanceof Error ? err.message : String(err) }));
    show();
    return;
  }
  void scan(subject, wallet);
}

function show(): void {
  requestAnimationFrame(() => view.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }));
}

async function scan(subject: Subject, wallet: WalletInput, shared: XpubShared = 'unsure'): Promise<void> {
  controller?.abort();
  const ctl = (controller = new AbortController());
  setMark();
  dock.classList.remove('is-ready');
  for (const b of dock.querySelectorAll<HTMLButtonElement>('.rv-icon:not(:first-of-type)')) b.disabled = true;
  const progress = el('p', 'rv-progress', 'Reading the chain…');
  out.replaceChildren(cover(subject, wallet, { progress, stop: () => ctl.abort() }));
  show();
  try {
    const result = await scanWallet(
      wallet,
      endpoint.value.trim() || DEFAULT_ENDPOINT,
      (p) => (progress.textContent = `Checked ${p.checked} ${p.checked === 1 ? 'address' : 'addresses'}, ${p.found} used. ${p.note}`),
      ctl.signal,
    );
    last = { scan: result, input: wallet, plan: buildPlan(result, wallet, shared), shared, subject, id: reportId(subject.text, result.height) };
    render();
  } catch (err) {
    if (ctl !== controller) return;
    out.replaceChildren(cover(subject, wallet, { error: ctl.signal.aborted ? 'Stopped. Nothing was saved.' : err instanceof Error ? err.message : String(err) }));
  }
}

/*
 * While the report fills the screen the nav steps aside, leaving only a mark in the top right corner: the
 * scanner's name, address and the report reference, so any screenshot says where it came from.
 */
const mark = el('a', 'rv-mark');
mark.href = '#top';
mark.setAttribute('aria-label', 'Bitcoin Exposure Scanner, back to the map');
mark.append(seal());
document.body.append(mark);
mark.inert = true;
new IntersectionObserver(
  ([e]) => {
    const on = Boolean(e?.isIntersecting) && !view.hidden;
    document.body.classList.toggle('in-report', on);
    mark.inert = !on;
    dock.inert = !on;
  },
  { rootMargin: '-64px 0px -40% 0px' },
).observe(view);
const ICON = {
  up: '<path d="M10 16V4m0 0-5 5m5-5 5 5"/>',
  share: '<path d="M10 12.5V3m0 0L6.5 6.5M10 3l3.5 3.5M6 9.5H5a1.5 1.5 0 0 0-1.5 1.5v4.5A1.5 1.5 0 0 0 5 17h10a1.5 1.5 0 0 0 1.5-1.5V11A1.5 1.5 0 0 0 15 9.5h-1"/>',
  save: '<path d="M10 3v9.5m0 0-4-4m4 4 4-4M4 14.5v1A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-1"/>',
};
function iconButton(name: keyof typeof ICON, label: string, onClick: () => void): HTMLButtonElement {
  const b = button('', 'rv-icon', onClick);
  b.setAttribute('aria-label', label);
  b.title = label;
  b.innerHTML = `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  return b;
}
const dockMsg = el('span', 'rv-dock-msg');
dockMsg.setAttribute('role', 'status');
const dock = el('nav', 'rv-dock');
dock.setAttribute('aria-label', 'Report');
dock.append(
  dockMsg,
  iconButton('up', 'Back to the map', () => document.getElementById('top')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' })),
  iconButton('share', 'Share the result', () => void share()),
  iconButton('save', 'Save as PDF', () => window.print()),
);
document.body.append(dock);
dock.inert = true;

/** Shares the verdict in words: the wallet's name, the figures and the reference. Never the input itself. */
async function share(): Promise<void> {
  if (!last) return;
  const { plan, subject, id, input, scan } = last;
  const t = plan.totals;
  const text = `${subject.name ?? kindOf(input)}: ${btc(t.exposedSats)} of ${btc(t.sats)} sits behind a public key on chain (${verdictOf(plan).word.toLowerCase()}). Quantum exposure audit ${id}, block ${scan.height.toLocaleString('en-US')}.`;
  const url = `https://${SITE}/`;
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Quantum exposure audit', text, url });
      return;
    }
    await copyText(`${text} ${url}`);
    flash('Copied');
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') flash('Could not share');
  }
}
async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = el('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) throw new Error('copy failed');
  }
}
let flashTimer = 0;
function flash(text: string): void {
  dockMsg.textContent = text;
  dock.classList.add('has-msg');
  clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => dock.classList.remove('has-msg'), 1800);
}

function setMark(id?: string): void {
  mark.replaceChildren(seal(id));
}

/* ---------------------------------------------------------------- report */

const WHY: Record<Group['why'], { chip: string; text: string }> = {
  'in-output': { chip: 'Key in output', text: 'A pay-to-public-key output holds the key itself.' },
  'spent-before': { chip: 'Spent before', text: 'An earlier spend from this address published its key.' },
  taproot: { chip: 'Taproot', text: 'A Taproot address is its public key.' },
  mempool: { chip: 'Spending now', text: 'A spend waiting in the mempool shows its key.' },
  hidden: { chip: 'Hidden', text: 'Never spent from: only a hash of the key is on chain.' },
};

function render(): void {
  if (!last) return;
  const { scan, input: wallet, plan, shared, subject, id } = last;
  out.replaceChildren(
    cover(subject, wallet, { scan, plan, id }),
    summary(plan),
    findings(plan.findings),
    attack(plan, scan),
    where(plan, wallet, shared),
    moves(plan),
    steps(plan, wallet),
    watch(),
    method(scan, wallet, id),
    addresses(scan),
    colophon(scan, id),
  );
  printFooter(id);
  setMark(id);
  dock.classList.add('is-ready');
  for (const b of dock.querySelectorAll<HTMLButtonElement>('.rv-icon')) b.disabled = false;
}

/**
 * The cover: what was scanned, the verdict and the record of when and where. While the scan runs it carries
 * the progress line; if it fails, the reason.
 */
function cover(
  subject: Subject,
  wallet: WalletInput | undefined,
  o: { scan?: ScanResult; plan?: Plan; id?: string; progress?: HTMLElement; stop?: () => void; error?: string },
): HTMLElement {
  const c = el('header', 'rv-cover');
  const v = o.plan ? verdictOf(o.plan) : undefined;
  if (v) c.dataset.tone = v.tone;
  const main = el('div', 'rv-cover-main');
  main.append(el('h2', 'rv-title', subject.name ?? (wallet ? kindOf(wallet) : 'Wallet')));
  main.append(el('p', 'rv-ref', refOf(subject.text)));
  c.append(main);

  // The cover keeps one shape from the first frame to the last: while the scan runs the stamp, figure and
  // record hold placeholders, and the finished report only changes their text. Nothing moves.
  const verdict = el('div', 'rv-verdict');
  const stamp = el('div', `rv-stamp${v ? '' : ' is-pending'}`);
  const height = o.scan?.height ? `Block ${o.scan.height.toLocaleString('en-US')}` : 'Block …';
  stamp.append(el('span', 'rv-stamp-k', 'Verdict'), el('strong', '', v ? v.word : o.error ? 'None' : 'Reading'), el('span', 'rv-stamp-k', height));
  const fig = el('div', 'rv-fig');
  if (v && o.plan) {
    fig.append(el('p', 'rv-big', btc(o.plan.totals.exposedSats)), el('p', 'rv-line', `exposed of ${btc(o.plan.totals.sats)}. ${v.line}`));
  } else if (o.error) {
    fig.append(el('p', 'rv-big is-pending', 'Not scanned'), el('p', 'rv-line rv-error', o.error));
  } else {
    const line = el('div', 'rv-line rv-run');
    if (o.progress) line.append(o.progress);
    if (o.stop) line.append(button('Stop', 'rv-stop', o.stop));
    fig.append(el('p', 'rv-big is-pending', 'Scanning'), line);
  }
  verdict.append(stamp, fig);
  c.append(verdict);

  const dl = el('dl', 'rv-meta');
  const row = (k: string, val: string) => {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', val));
    dl.append(d);
  };
  const host = (() => {
    try {
      return new URL(o.scan?.endpoint ?? (endpoint.value.trim() || DEFAULT_ENDPOINT)).host;
    } catch {
      return '…';
    }
  })();
  row('Reference', o.id ?? '…');
  row('Scope', wallet ? kindOf(wallet) : '…');
  row('Addresses used', o.scan ? String(o.scan.addresses.length) : '…');
  row('Date', o.scan ? new Date(o.scan.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '…');
  row('Data', host);
  if (o.plan) {
    // Contents, for the printed copy.
    const toc = el('ol', 'rv-toc');
    for (const t of ['Summary', 'Findings', 'How an attack would work', 'Where the coins should go', 'Coins to move', 'Step by step', 'What to watch', 'Method and limits', 'Appendix: every used address']) toc.append(el('li', '', t));
    c.append(toc);
  }
  c.append(dl, seal(o.id));
  return c;
}

/** How the scan was done, and what it can't see: the part of an audit a reader checks first. */
function method(scan: ScanResult, wallet: WalletInput, id: string): HTMLElement {
  const s = section('Method and limits');
  const grid = el('div', 'rv-method');
  const how = el('div', 'wp-card');
  how.append(el('h3', '', 'What was checked'));
  const ul = el('ul', 'wp-list');
  if (wallet.kind === 'hd') {
    ul.append(
      el('li', '', `Addresses were derived from the public key in this browser, never sent anywhere, and checked until ${GAP} unused in a row on each chain (receive and change).`),
      el('li', '', wallet.typed ? `Address type: ${SCRIPT_LABEL[wallet.script]}.` : 'The xpub carried no type, so legacy, nested SegWit, native SegWit and Taproot were each probed.'),
    );
  } else {
    ul.append(el('li', '', 'Each address was looked up as given. Each public key was checked as a bare pay-to-public-key output and as every address it can have.'));
  }
  ul.append(
    el('li', '', `Balances, spends and unspent coins read from ${new URL(scan.endpoint).host} at block ${scan.height ? scan.height.toLocaleString('en-US') : 'unknown'}, including the mempool.`),
    el('li', '', 'An address counts as exposed when its public key is on chain: a pay-to-public-key output, any earlier spend, a Taproot output, or a spend waiting in the mempool.'),
    el('li', '', 'Fees are the server’s estimates for confirmation within about a day (low) and an hour (normal), at the time of the scan.'),
  );
  how.append(ul);
  const not = el('div', 'wp-card');
  not.append(el('h3', '', 'What it can’t see'));
  const ul2 = el('ul', 'wp-list');
  ul2.append(
    el('li', '', 'Keys shown off chain: an xpub given to an app or service, a signed message, a Lightning channel, or a key reused in another wallet.'),
    el('li', '', wallet.kind === 'hd' ? `Addresses beyond a gap of ${GAP} unused, or on derivation paths other than the standard ones.` : 'Other addresses of the same wallet that were not listed.'),
    el('li', '', 'Who owns the coins. Labels on the map come from public sources and can be wrong.'),
    el('li', '', 'When a quantum computer able to break a key will exist. No machine today can.'),
  );
  not.append(ul2);
  const check = el('div', 'wp-card');
  check.append(el('h3', '', 'Check it yourself'));
  const ul3 = el('ul', 'wp-list');
  const src = el('li');
  src.append('The scanner is open source: ', link('https://github.com/raldblox/btc-quantum-scanner', 'read the code'), `. This report was made by version ${__VERSION__}.`);
  ul3.append(
    src,
    el('li', '', `Run it again on the same input against your own node: every figure up to block ${scan.height ? scan.height.toLocaleString('en-US') : 'unknown'} should match, until coins move.`),
    el('li', '', `Reference ${id} is a hash of the input and the block, so it identifies this report without revealing the wallet.`),
  );
  check.append(ul3);
  grid.append(how, not, check);
  s.append(grid);
  return s;
}

/** The closing block: who made the report and what it is not. */
function colophon(scan: ScanResult, id: string): HTMLElement {
  const f = el('footer', 'rv-colophon');
  const exp = exportBar();
  f.append(
    exp,
    el('p', '', `Report ${id}. Generated ${new Date(scan.at).toUTCString()} by Bitcoin Exposure Scanner ${__VERSION__}, in the reader’s own browser. Read-only: nothing here can move coins. Not financial advice.`),
    seal(id),
  );
  return f;
}

/** Puts the report reference and page numbers in the margins of every printed page. */
function printFooter(id: string): void {
  let style = document.getElementById('rv-page') as HTMLStyleElement | null;
  if (!style) {
    style = el('style');
    style.id = 'rv-page';
    document.head.append(style);
  }
  const box = 'font: 7.5pt "Fragment Mono", ui-monospace, monospace; color: #777; letter-spacing: 0.04em;';
  style.textContent = `@page { @bottom-left { content: "QUANTUM EXPOSURE AUDIT · ${id}"; ${box} } @bottom-right { content: "${SITE} · " counter(page) " / " counter(pages); ${box} } }
@page :first { @bottom-left { content: none; } @bottom-right { content: none; } }`;
}

function section(title: string): HTMLElement {
  const s = el('section', 'wp-sec');
  s.append(el('h2', '', title));
  return s;
}

function summary(plan: Plan): HTMLElement {
  const t = plan.totals;
  const s = el('section', 'wp-sum frame');
  const share = t.sats ? t.exposedSats / t.sats : 0;
  const meter = el('div', 'wp-meter');
  meter.setAttribute('role', 'img');
  meter.setAttribute('aria-label', `${btc(t.exposedSats)} exposed, ${btc(t.hiddenSats)} hidden`);
  const red = el('i', 'red');
  red.style.width = `${share * 100}%`;
  const vio = el('i', 'vio');
  vio.style.width = `${t.sats ? (t.hiddenSats / t.sats) * 100 : 0}%`;
  meter.append(red, vio);
  const legend = el('p', 'wp-legend');
  legend.append(el('span', 'k red', `Exposed ${btc(t.exposedSats)}`), el('span', 'k vio', `Hidden ${btc(t.hiddenSats)}`));
  const dl = el('dl', 'wp-stats');
  const stat = (k: string, v: string) => {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', v));
    dl.append(d);
  };
  stat('Used addresses', String(t.used));
  stat('Unspent coins', String(t.utxos));
  stat('Reused addresses', String(t.reused));
  stat('Fees now', plan.fees.normal <= plan.fees.low ? `${plan.fees.low} sat/vB` : `${plan.fees.low} to ${plan.fees.normal} sat/vB`);
  s.append(el('h2', '', 'Summary'), meter, legend, dl, el('p', 'hint', 'Fees: low clears in about a day, normal in about an hour.'));
  return s;
}

const LEVEL: Record<Finding['level'], string> = { high: 'High', medium: 'Medium', info: 'Info' };

/** Findings, numbered like an audit's, with a count per severity first. */
function findings(list: Finding[]): HTMLElement {
  const s = section('What the scan found');
  const counts = el('dl', 'rv-sev');
  for (const level of ['high', 'medium', 'info'] as const) {
    const d = el('div', `is-${level}`);
    d.append(el('dt', '', LEVEL[level]), el('dd', '', String(list.filter((f) => f.level === level).length)));
    counts.append(d);
  }
  s.append(counts);
  const ul = el('ul', 'wp-finds');
  list.forEach((f, i) => {
    const li = el('li', `wp-find is-${f.level}`);
    const head = el('div', 'wp-find-head');
    head.append(el('span', 'rv-fid', `F-${String(i + 1).padStart(2, '0')}`), el('span', 'wp-chip', LEVEL[f.level]), el('h3', '', f.title));
    li.append(head);
    if (f.figure) li.append(el('p', 'wp-find-fig', f.figure));
    li.append(el('p', '', f.detail));
    ul.append(li);
  });
  s.append(ul);
  return s;
}

function where(plan: Plan, wallet: WalletInput, shared: XpubShared): HTMLElement {
  const s = section('Where the coins should go');
  s.id = 'rv-where';
  const grid = el('div', 'wp-where');

  if (wallet.kind === 'hd') {
    // Whether the xpub has been shared decides the destination. Answering re-plans without scanning again.
    const ask = el('div', 'rv-ask');
    ask.append(el('p', '', 'Has this xpub ever been given to an app or service? Watch-only apps, trackers, tax tools, wallet servers, exchanges.'));
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'group');
    for (const [v, t] of [['unsure', 'Not sure'], ['yes', 'Yes'], ['no', 'Never']] as const) {
      const b = button(t, '', () => {
        if (!last) return;
        last = { ...last, shared: v, plan: buildPlan(last.scan, last.input, v) };
        render();
        document.getElementById('rv-where')?.scrollIntoView({ block: 'start' });
      });
      b.setAttribute('aria-pressed', String(v === shared));
      seg.append(b);
    }
    ask.append(seg);
    requestAnimationFrame(() => thumb(seg));
    s.append(ask);
  }
  const dest = el('div', 'wp-card');
  dest.append(el('h3', '', plan.newSeed ? 'A new wallet, with a new seed' : wallet.kind === 'list' ? 'Fresh addresses of a wallet whose xpub stayed private' : 'Fresh addresses of this wallet are enough'));
  dest.append(
    el(
      'p',
      '',
      plan.newSeed
        ? shared === 'yes'
          ? 'Your xpub has been shared, so whoever holds it can compute every key this seed will ever produce, including fresh ones. Moving to new addresses of the same wallet would not hide anything from them. A new seed starts a key tree nobody has seen.'
          : 'You are not sure whether the xpub has been shared. If it has, fresh addresses of the same seed are no protection against its holder. A new seed removes the question.'
        : wallet.kind === 'list'
          ? 'Send to new addresses from a wallet whose xpub has never been given to any app or service.'
          : 'Your xpub has never left your devices, so a fresh address of this wallet hides its key as well as a new seed would. A new seed is still the cleaner choice if this wallet ever lived on an everyday phone or computer.',
    ),
  );
  const types = el('ul', 'wp-ticks');
  for (const [ok, text] of [
    [true, 'Native SegWit, bc1q…: the key stays behind a hash until the coins move. Single signature (42 characters) or multisig (62 characters).'],
    [false, 'Taproot, bc1p…: the address is the public key, exposed from the first deposit.'],
    [false, 'bc1z… (BIP-360, P2MR): a draft. Until a soft fork activates it, anyone can take coins sent to one.'],
    [false, 'Any address that has already spent, or one an exchange or app asked you to reuse.'],
  ] as const) {
    const li = el('li', ok ? 'ok' : 'no', text);
    types.append(li);
  }
  dest.append(el('p', 'label', 'Address type'), types);

  const tier = el('div', 'wp-card');
  tier.append(el('p', 'label', `Suggested setup for ${btc(plan.totals.sats)}`), el('h3', '', plan.tier.name), el('p', '', plan.tier.why));
  const setup = el('ul', 'wp-list');
  for (const x of plan.tier.setup) setup.append(el('li', '', x));
  tier.append(setup, el('p', 'hint', `${plan.tier.examples} Examples only, with no affiliation. Check each maker's current documentation.`));
  grid.append(dest, tier);
  s.append(grid);
  return s;
}

function moves(plan: Plan): HTMLElement {
  const s = section('Coins to move, in order');
  const later = plan.newSeed ? plan.hidden : [];
  if (!plan.exposed.length && !later.length) {
    s.append(
      el(
        'p',
        'wp-none',
        !plan.totals.sats
          ? `Nothing to move: this wallet holds no coins right now.${plan.totals.exposedEmpty ? ` ${plan.totals.exposedEmpty} of its used addresses have public keys on chain, so never receive to them again.` : ''}`
          : 'Nothing has to move. Every coin is behind a hash, and the xpub has stayed private.',
      ),
    );
    return s;
  }
  s.append(
    el(
      'p',
      'wp-intro',
      'Each row is one address. Move all coins at an address in the same transaction: once one of them spends, the key is public for the rest. Exposed addresses come first, largest first. Fees use today’s low rate; the move is not urgent, so there is no reason to pay more.',
    ),
  );
  const table = el('table', 'wp-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of ['#', 'Address', 'Why', 'Coins', 'Amount', 'Fee, low', 'Do']) hr.append(Object.assign(el('th', '', h), { scope: 'col' }));
  thead.append(hr);
  const tb = el('tbody');
  let i = 0;
  const row = (g: Group, priority: 1 | 2) => {
    const fee = groupFee(g, plan.fees.low);
    const tr = el('tr', priority === 1 ? 'p1' : 'p2');
    const addr = el('td');
    addr.append(addrLink(g.address));
    if (g.path) addr.append(el('span', 'wp-path', ` ${g.path}`));
    const why = el('td');
    why.append(el('span', `wp-tag is-${g.why}`, WHY[g.why].chip));
    const uneconomic = fee > g.sats * 0.05;
    tr.append(
      el('td', 'num', String(++i)),
      addr,
      why,
      el('td', 'num', g.coins.toLocaleString('en-US')),
      el('td', 'num', btc(g.sats)),
      el('td', 'num', sats(fee)),
      el('td', '', (priority === 2 ? 'Move after the exposed ones' : uneconomic ? 'Wait for low fees, or combine' : 'Move now') + (txCount(g) > 1 ? `, in ${txCount(g)} transactions` : '')),
    );
    tb.append(tr);
  };
  plan.exposed.forEach((g) => row(g, 1));
  if (later.length) {
    const tr = el('tr', 'wp-divider');
    const td = el('td', '', 'Hidden on chain, but readable by anyone with the old xpub. No rush: move them after the exposed ones, or whenever you next spend.');
    td.colSpan = 7;
    tr.append(td);
    tb.append(tr);
    later.forEach((g) => row(g, 2));
  }
  table.append(thead, tb);
  const scroller = el('div', 'wp-scroll');
  scroller.append(table);
  s.append(scroller);

  // Two ways to send them.
  const all = [...plan.exposed, ...later];
  const low = moveCost(plan.exposed, plan.fees.low);
  const allLow = moveCost(all, plan.fees.low);
  const cmp = el('div', 'wp-where');
  const card = (title: string, body: string, c: { vb: number; sats: number }, c2?: { vb: number; sats: number }) => {
    const d = el('div', 'wp-card');
    d.append(el('h3', '', title), el('p', 'wp-cost', `${sats(c.sats)} for the exposed coins (${c.vb.toLocaleString('en-US')} vB at ${plan.fees.low} sat/vB)`));
    if (c2 && later.length) d.append(el('p', 'hint', `${sats(c2.sats)} including the hidden ones.`));
    if (title.startsWith('Everything') && c.vb > MAX_TX_VB) d.append(el('p', 'hint', `Too large for one transaction: nodes relay up to 100,000 vB, so at least ${Math.ceil(c.vb / MAX_TX_VB)} are needed.`));
    d.append(el('p', '', body));
    return d;
  };
  cmp.append(
    card(
      'One transaction per address (recommended)',
      'Each address goes to its own fresh address in the new wallet, ideally hours apart. Nobody watching the chain learns that the coins belong together. Costs a little more, and takes more signing.',
      low.separate,
      allLow.separate,
    ),
    card(
      'Everything in one transaction',
      'Cheapest and quickest, but it tells the world every one of these addresses has one owner, and links your old history to the new wallet. Fine when privacy from chain analysis does not matter to you.',
      low.combined,
      allLow.combined,
    ),
  );
  s.append(cmp);
  return s;
}

function steps(plan: Plan, wallet: WalletInput): HTMLElement {
  const s = section('Step by step');
  const hd = wallet.kind === 'hd';
  const big = plan.totals.sats >= 1e8;
  const items: [string, string[]][] = [
    [
      'Get the tools ready',
      [
        'Update the firmware of any hardware wallet and the wallet software you will use, from the maker’s own site. Check the download signature where the maker publishes one.',
        'Use software with coin control, so you choose exactly which coins each transaction spends: Sparrow (UTXOs tab), Electrum (Coins tab), Bitcoin Core (Settings, Options, Wallet, enable coin control), or Nunchuk.',
        'If you can, connect that software to your own node (Bitcoin Core, or an Electrum server on top of it), so no outside server learns your addresses while you move.',
      ],
    ],
    [
      plan.newSeed ? 'Create the new wallet' : 'Pick fresh receive addresses',
      plan.newSeed
        ? [
            `Set up the destination as described above (${plan.tier.name.toLowerCase()}). Generate the seed on the device, offline.`,
            'Write the seed down by hand, on paper or steel. Never photograph it, type it into a computer or store it in the cloud.',
            'Choose native SegWit (BIP-84, "bc1q") as the address type when the wallet asks.',
            'Do not give the new xpub to any app, tracker or service, including this page. Keeping it private is what keeps hidden coins hidden.',
          ]
        : [
            'Use receive addresses this wallet has never shown before. Most wallets show the next unused one by default.',
            'Check each address on the hardware wallet’s screen, not only on the computer.',
          ],
    ],
    [
      'Prove you can recover it, before it holds anything',
      [
        'Restore the new seed (and passphrase, if any) on a second device or in the wallet’s backup check, and confirm it shows the same first receive address.',
        ...(big ? ['For a multisig, export and back up the wallet descriptor with every key, then rebuild the wallet from the backups alone.'] : []),
        'Only then send coins to it. A backup that has never been tested is a guess.',
      ],
    ],
    [
      'Send a small test',
      [
        plan.exposed.length
          ? 'Send a small amount from one of the exposed addresses first. Taking part of an exposed address changes nothing: its key is already public. Never test from a hidden address, which would publish its key with coins still behind it.'
          : 'Send a small amount first, from the address at the top of the table, and move the rest of that address right after it confirms. A partial spend publishes the key, so do not leave coins behind it for long.',
        'Wait for one confirmation and check it arrived at the address the device showed.',
        ...(big ? ['For large amounts, also spend that test out of the new wallet once, so you know signing works end to end.'] : []),
      ],
    ],
    [
      'Move the exposed coins',
      [
        'Work down the table above. For each address: open coin control, select every coin at that address, and send the whole amount (use "send max" so no change is created).',
        'Paste a fresh address of the new wallet, and compare it on the device screen before signing.',
        plan.fees.normal <= plan.fees.low
          ? `Set the fee yourself. Fees are at the floor today: ${plan.fees.low} sat/vB should confirm within about an hour. Turn on Replace-By-Fee so you can raise it if it stalls.`
          : `Set the fee yourself: ${plan.fees.low} sat/vB clears within about a day today, ${plan.fees.normal} within about an hour. Turn on Replace-By-Fee so you can raise it if it stalls.`,
        'One address per transaction keeps them unlinked. Space them out if privacy matters to you.',
        ...(plan.uneconomic.length ? ['Leave the small coins flagged "wait for low fees" for a weekend or a quiet mempool, when 1 to 2 sat/vB clears.'] : []),
        ...(plan.newSeed && plan.hidden.length ? ['Then move the hidden coins the same way. Their keys are not on chain, so this can wait for low fees.'] : []),
      ],
    ],
    [
      'Check the result',
      [
        `Wait for confirmations: one is enough for small amounts, six for ${big ? 'amounts like this one' : 'large ones'}.`,
        hd ? 'Run this report again on the old xpub. Every row should be gone, and the old wallet should show 0.' : 'Run this report again on the old addresses. Every row should be gone.',
        'Do not paste the new wallet’s xpub here or anywhere else to check it. Use the wallet itself, ideally on your own node.',
      ],
    ],
    [
      'Retire the old wallet',
      [
        'Stop receiving to it. Update anywhere an old address is saved: exchange withdrawal whitelists, payroll, donation pages, invoices.',
        ...(hd ? ['Remove the old xpub from every watch-only app, tracker and tax tool that has it.'] : []),
        'Keep the old seed safe until you are sure nothing else will arrive. A late payment to an old address is still yours to move.',
      ],
    ],
    [
      'Keep the new wallet hidden',
      [
        'Use each receive address once. Let the wallet create a fresh change address on every spend (all modern wallets do).',
        'When you spend, spend every coin at an address together, so no coin is left behind a key the spend just published.',
        'Every spend shows its key for the minutes it waits in the mempool. No computer can use that today. If attacks ever become practical, a high fee and private submission straight to a miner shrink that window.',
        'Prefer native SegWit for savings until a post-quantum output type is active, then move again as its wallets mature.',
      ],
    ],
  ];
  // With nothing to move, only the habits that keep it that way apply.
  const moving = plan.exposed.length || (plan.newSeed && plan.hidden.length);
  const todo = moving ? items : [['Keep this wallet hidden', items[items.length - 1]![1]] as [string, string[]]];
  const ol = el('ol', 'wp-steps');
  todo.forEach(([title, lines], i) => {
    const li = el('li');
    const head = el('label', 'wp-step-head');
    const box = el('input');
    box.type = 'checkbox';
    box.setAttribute('aria-label', `Mark step ${i + 1} done`);
    head.append(box, el('span', 'wp-step-n', String(i + 1).padStart(2, '0')), el('h3', '', title));
    const ul = el('ul', 'wp-list');
    for (const l of lines) ul.append(el('li', '', l));
    li.append(head, ul);
    ol.append(li);
  });
  s.append(ol);
  return s;
}

/** Proposals and research worth following. Every line is from the source linked, as of December 2026. */
const WATCH: { name: string; who: string; status: string; tone: 'draft' | 'research' | 'live' | 'estimate'; what: string; why: string; url: string; src: string }[] = [
  {
    name: 'BIP-360: Pay to Merkle Root (P2MR)',
    who: 'Hunter Beast, Ethan Heilman, Isabel Foxen Duke',
    status: 'Draft, v0.12.1 (July 2026). Not activated.',
    tone: 'draft',
    what: 'A new SegWit v2 output type, like Taproot without the key-path spend. The output commits only to a script tree, so no public key sits on chain while coins wait.',
    why: 'Closes the long-exposure case once active. It adds no post-quantum signatures, so spends still show a key for a few minutes. Do not use bc1z… addresses before activation: anyone can spend them.',
    url: 'https://github.com/bitcoin/bips/blob/master/bip-0360.mediawiki',
    src: 'BIP text',
  },
  {
    name: 'BIP-361: Post Quantum Migration and Legacy Signature Sunset',
    who: 'Jameson Lopp and co-authors',
    status: 'Draft, number assigned February 2026. Not activated.',
    tone: 'draft',
    what: 'A phased plan: first, coins could only be sent from old output types to post-quantum ones, for about three years; then nodes would stop accepting the old signatures.',
    why: 'If anything like it gains support, coins that never move would have a deadline. It depends on a post-quantum signature BIP that does not exist yet.',
    url: 'https://github.com/bitcoin/bips/blob/master/bip-0361.mediawiki',
    src: 'BIP text',
  },
  {
    name: 'SHRINCS and OP_CHECKSHRINCS',
    who: 'Jonas Nick, Mikhail Kudinov (Blockstream Research)',
    status: 'Research and a draft opcode spec (May 2026). Unaudited. No BIP number.',
    tone: 'research',
    what: 'A hash-based signature scheme sized for Bitcoin: a compact stateful signature of about 550 bytes, with a larger stateless fallback. Security rests only on hash functions.',
    why: 'A leading candidate for the post-quantum signature that BIP-360 and BIP-361 leave open. Signature size decides what migration would cost in fees.',
    url: 'https://blog.blockstream.com/op_checkshrincs-a-hash-based-signature-opcode-for-post-quantum-bitcoin/',
    src: 'Blockstream',
  },
  {
    name: 'PQSB: Practical Quantum Safe Bitcoin',
    who: 'Espresso Systems',
    status: 'Research, unaudited. Mainnet test in December 2026. Wallet in development.',
    tone: 'research',
    what: 'Hash-based one-time signatures used inside today’s Bitcoin scripts, with no soft fork. One variant is nonstandard and has to be sent straight to a miner.',
    why: 'If it holds up, it would give quantum-safe spending before any soft fork. Reported here from press coverage; the method has not been reviewed independently.',
    url: 'https://theblock.co/news/ecosystems/2026-12-04-espresso-reveals-quantum-safe-bitcoin-method-behind-unusual-mainnet-transaction-450625',
    src: 'The Block',
  },
  {
    name: 'Quantum Safe Bitcoin (QSB) transaction',
    who: 'Avihu Levy (StarkWare), mined by MARA Pool',
    status: 'Experiment, mined August 2026 through MARA Slipstream.',
    tone: 'research',
    what: 'A nonstandard transaction using hash-based signatures in script, sent directly to a miner because public nodes would not relay it.',
    why: 'Shows that private submission to miners (Slipstream) is already a working path for transactions the public mempool will not carry, and for keeping spends out of view.',
    url: 'https://foundation.mara.com/articles/first-quantum-resistant-bitcoin-transaction-mined-by-mara-slipstream',
    src: 'MARA Foundation',
  },
  {
    name: 'Taproot as a commitment scheme',
    who: 'Tim Ruffing',
    status: 'Paper, July 2025.',
    tone: 'research',
    what: 'Shows a Taproot output still commits securely to its script tree against a quantum attacker, if the key-path spend were switched off.',
    why: 'Taproot coins with a script tree may have a rescue path after a soft fork. Key-path-only Taproot (most single-sig wallets) has none.',
    url: 'https://eprint.iacr.org/2025/1307',
    src: 'IACR ePrint',
  },
  {
    name: 'Post Quantum Recovery Framework',
    who: 'adiabat, on Delving Bitcoin',
    status: 'Open discussion, November 2026.',
    tone: 'research',
    what: 'Compares commit-reveal and zero-knowledge ways for owners of exposed coins to prove ownership after old signatures are switched off, for example from a BIP-32 seed.',
    why: 'Decides whether coins that cannot move in time, such as lost or inherited ones, could still be recovered by their owner.',
    url: 'https://delvingbitcoin.org/t/post-quantum-recovery-framework/3099',
    src: 'Delving Bitcoin',
  },
  {
    name: 'How big a quantum computer would have to be',
    who: 'Google Quantum AI and co-authors (Babbush, Gidney, Boneh and others)',
    status: 'Resource estimate, March 2026.',
    tone: 'estimate',
    what: 'Breaking a 256-bit elliptic-curve key would take under 1,200 logical qubits, which they put at under 500,000 physical qubits, running for minutes.',
    why: 'No machine near that size exists today. Estimates have been falling, which is why moving exposed coins early, calmly and at low fees makes sense.',
    url: 'https://arxiv.org/abs/2603.28846',
    src: 'arXiv',
  },
];

function watch(): HTMLElement {
  const s = section('What to watch');
  s.append(
    el(
      'p',
      'wp-intro',
      'Signals to act sooner: a post-quantum output type or signature reaching activation, a sunset plan like BIP-361 gaining support, or a credible break of a smaller elliptic-curve key. None of these has happened as of December 2026.',
    ),
  );
  const grid = el('div', 'wp-watch');
  for (const w of WATCH) {
    const d = el('article', `wp-card wp-w is-${w.tone}`);
    const top = el('div', 'wp-w-top');
    top.append(el('h3', '', w.name), el('span', 'wp-chip', w.tone === 'draft' ? 'Draft BIP' : w.tone === 'estimate' ? 'Estimate' : 'Research'));
    d.append(top, el('p', 'wp-w-who', w.who), el('p', 'wp-w-status', w.status), el('p', '', w.what));
    const why = el('p', 'wp-w-why');
    why.append(el('b', '', 'Why it matters: '), w.why);
    const src = el('p', 'hint');
    src.append('Source: ', link(w.url, w.src));
    d.append(why, src);
    grid.append(d);
  }
  s.append(grid);
  return s;
}

function addresses(scan: ScanResult): HTMLElement {
  const d = el('details', 'wp-sec rp-more');
  d.append(el('summary', '', `Appendix: every used address (${scan.addresses.length})`));
  const table = el('table', 'wp-table');
  const hr = el('tr');
  for (const h of ['Address', 'Path', 'Type', 'Verdict', 'Balance', 'Txs']) hr.append(Object.assign(el('th', '', h), { scope: 'col' }));
  table.append(Object.assign(el('thead'), {}), el('tbody'));
  table.tHead!.append(hr);
  const rows = [...scan.addresses].sort((a, b) => (a.chain ?? 0) - (b.chain ?? 0) || (a.index ?? 0) - (b.index ?? 0));
  for (const a of rows) {
    const tr = el('tr');
    const c = el('td');
    c.append(addrLink(a.address));
    tr.append(
      c,
      el('td', 'num', a.chain !== undefined ? `${a.chain === 1 ? 'change' : 'receive'} ${a.index}` : ''),
      el('td', '', a.type === 'p2pk' ? 'P2PK' : TYPE_LABELS[a.type]),
      el('td', `wp-v is-${a.verdict.status}`, { exposed: 'Key exposed', hidden: 'Key hidden', spent: 'Exposed, empty', unused: 'Unused', unknown: 'Unknown' }[a.verdict.status]),
      el('td', 'num', a.verdict.balanceSats ? btc(a.verdict.balanceSats) : ''),
      el('td', 'num', String(a.info.chain_stats.tx_count + a.info.mempool_stats.tx_count)),
    );
    table.tBodies[0]!.append(tr);
  }
  const scroller = el('div', 'wp-scroll');
  scroller.append(table);
  d.append(scroller);
  return d;
}

function download(name: string, type: string, body: string): void {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportBar(): HTMLElement {
  const s = el('div', 'wp-export');
  const json = el('button', 'ghost small', 'Download report (JSON)');
  json.type = 'button';
  json.addEventListener('click', () => {
    if (!last) return;
    const { scan, plan, shared } = last;
    download(
      `wallet-report-${scan.height || 'now'}.json`,
      'application/json',
      JSON.stringify(
        {
          generated: scan.at,
          blockHeight: scan.height,
          endpoint: scan.endpoint,
          xpubShared: shared,
          totals: plan.totals,
          fees: plan.fees,
          findings: plan.findings,
          toMove: [...plan.exposed, ...(plan.newSeed ? plan.hidden : [])].map((g) => ({ address: g.address, path: g.path, why: g.why, sats: g.sats, utxos: g.utxos.map((u) => `${u.txid}:${u.vout}`) })),
          addresses: scan.addresses.map((a) => ({ address: a.address, path: a.chain !== undefined ? `${a.chain}/${a.index}` : undefined, status: a.verdict.status, balanceSats: a.verdict.balanceSats })),
        },
        null,
        2,
      ),
    );
  });
  const csv = el('button', 'ghost small', 'Download coins to move (CSV)');
  csv.type = 'button';
  csv.addEventListener('click', () => {
    if (!last) return;
    const { plan } = last;
    const lines = ['order,address,path,why,txid,vout,sats'];
    let i = 0;
    for (const g of [...plan.exposed, ...(plan.newSeed ? plan.hidden : [])]) {
      i++;
      if (!g.utxos.length) lines.push([i, g.address, g.path ?? '', g.why, '', '', g.sats].join(','));
      for (const u of g.utxos) lines.push([i, g.address, g.path ?? '', g.why, u.txid, u.vout, u.value].join(','));
    }
    download('coins-to-move.csv', 'text/csv', lines.join('\n'));
  });
  const print = el('button', 'ghost small', 'Save as PDF');
  print.type = 'button';
  print.addEventListener('click', () => window.print());
  s.append(json, csv, print, el('p', 'hint', 'Files are made in this page. Nothing is uploaded.'));
  return s;
}

// The appendix prints in full, even when it is folded on screen.
addEventListener('beforeprint', () => document.querySelectorAll<HTMLDetailsElement>('details.rp-more').forEach((d) => (d.open = true)));

/* ---------------------------------------------------------------- the attack, step by step */

/**
 * How an attack on this wallet would go: the chain from private key to coins, which link is already broken,
 * and the four steps an attacker would take, with this wallet's own numbers and the arithmetic behind each.
 */
function attack(plan: Plan, scan: ScanResult): HTMLElement {
  const s = section('How an attack would work');
  const exposed = plan.exposed.length > 0;
  s.append(
    el(
      'p',
      'wp-intro',
      'Bitcoin locks coins to a public key. Whoever holds the matching private key can spend them, and the network has no way to tell that person from the owner. These are the steps an attacker would take against this wallet, with the arithmetic behind each one.',
    ),
  );

  // The chain: private key → public key → address → coins.
  const chain = el('div', `rv-chain ${exposed ? 'is-exposed' : 'is-hidden'}`);
  const node = (cls: string, name: string, formula: string, state: string) => {
    const d = el('div', `rv-node ${cls}`);
    d.append(el('p', 'rv-node-name', name), el('p', 'rv-node-f', formula), el('p', 'rv-node-s', state));
    return d;
  };
  chain.append(
    node('is-k', 'Private key', 'k, a 256-bit number', 'Known only to the owner'),
    node('is-p', 'Public key', 'P = k · G', exposed ? 'On chain, readable by anyone' : 'Not on chain yet'),
    node('is-a', 'Address', 'HASH160(P)', exposed ? 'Already bypassed' : 'All anyone can see'),
    node('is-c', 'Coins', btc(plan.totals.sats), exposed ? `${btc(plan.totals.exposedSats)} behind a visible key` : 'Behind a hash'),
  );
  const fwd = el('p', 'rv-chain-fwd', 'Each arrow forward takes a computer milliseconds. The attack runs them backwards.');
  const back = el('div', 'rv-chain-back');
  back.append(
    Object.assign(el('p', `rv-arc is-shor${exposed ? ' is-live' : ''}`), {
      textContent: exposed ? 'P → k: Shor’s algorithm. The only step left.' : 'P → k: Shor’s algorithm, once P is known.',
    }),
    Object.assign(el('p', `rv-arc is-hash${exposed ? '' : ' is-live'}`), {
      textContent: exposed ? 'Address → P: not needed, P is public.' : 'Address → P: reverse a hash. Out of reach.',
    }),
  );
  s.append(chain, back, fwd);

  // The four steps.
  const ol = el('ol', 'rv-steps');
  const step = (title: string, ...body: Node[]) => {
    const li = el('li');
    li.append(el('h3', '', title), ...body);
    ol.append(li);
    return li;
  };
  const p = (text: string) => el('p', '', text);
  const cite = (src: { label: string; url: string }) => link(src.url, src.label);

  // 1. Find the key.
  const top = plan.exposed[0];
  const proof = el('div', 'rv-proof');
  if (top) {
    proof.append(el('p', 'rv-proof-wait', 'Looking up the key on chain…'));
    const scanned = scan.addresses.find((a) => a.address === top.address);
    void findKey(scan.endpoint, { address: top.address, type: top.type, scripthash: scanned?.scripthash })
      .then((k) => proof.replaceChildren(...(k ? keyProof(k, top) : [p('The key could not be read from this server’s transaction list. It is still on chain: open the address in a block explorer and look at the input of its first spend.')])))
      .catch(() => proof.replaceChildren(p('The server did not answer in time. The key is still on chain; open the address in a block explorer.')));
    step('Find the public key', p(`Nothing to break into: the key is public. For the largest exposed address here, ${short(top.address)}, this is where it sits.`), proof);
  } else {
    step(
      'Find the public key',
      p('There is none to find. Every coin here sits at an address that has never spent, so only HASH160(P) is on chain: a 160-bit hash of the key.'),
      math([
        ['Reverse the hash, classically', '2¹⁶⁰ tries, about 1.5 × 10⁴⁸'],
        ['Reverse it with Grover’s algorithm', '2⁸⁰ steps, about 1.2 × 10²⁴, one after another'],
      ], [cite(SOURCES.grover)]),
      p('Grover’s algorithm only takes a square root, and its steps cannot be split across many machines without losing most of the gain. That is why a hash keeps a key safe even from a quantum computer. The weak moment is a spend: see step 4.'),
    );
  }

  // 2. Solve for k.
  const ms = timeForward();
  const c = classicalYears();
  step(
    'Solve for the private key',
    p(`Going forward is easy: this browser just turned a random private key into its public key in ${ms < 1 ? ms.toFixed(2) : ms.toFixed(1)} ms. Going back means finding k from P, the elliptic-curve discrete logarithm problem.`),
    math(
      [
        ['Possible private keys, n', `${sci(Number(N), 4)} (exact value in SEC 2)`],
        ['Best classical attack, Pollard’s rho', `√(πn/4) ≈ ${sci(c.ops)} steps`],
        ['At 10¹⁸ steps a second', `${sci(c.years)} years, ${Math.round(c.universes).toLocaleString('en-US')} times the age of the universe`],
        ['Shor’s algorithm, logical qubits', `9n + 2⌈log₂n⌉ + 10 = ${roettelerQubits().toLocaleString('en-US')} for n = 256 bits`],
        ['Later estimate, gates', 'about 50 million Toffoli gates'],
        ['Latest estimate, machine size', 'under 1,200 logical qubits, under 500,000 physical qubits, minutes of run time'],
      ],
      [link(SEC2, 'SEC 2'), cite(SOURCES.vow), cite(SOURCES.shor), cite(SOURCES.roetteler), cite(SOURCES.litinski), cite(SOURCES.google)],
    ),
    p('No quantum computer of that size exists, and none has run Shor’s algorithm on a key of useful size. This step is the only barrier left, and the estimates for it have been falling.'),
    shorDemo(),
  );

  // 3. Sign.
  const sweep = moveCost(plan.exposed.length ? plan.exposed : [...plan.hidden], plan.fees.normal).combined;
  const coins = (plan.exposed.length ? plan.exposed : plan.hidden).reduce((a, g) => a + g.coins, 0);
  const value = plan.exposed.length ? plan.totals.exposedSats : plan.totals.hiddenSats;
  step(
    'Sign one transaction',
    p(
      value
        ? `With k, the attacker signs a single transaction taking ${coins.toLocaleString('en-US')} ${coins === 1 ? 'coin' : 'coins'} worth ${btc(value)}: about ${sweep.vb.toLocaleString('en-US')} vB, or ${sats(sweep.sats)} at today’s ${plan.fees.normal} sat/vB.${sweep.vb > MAX_TX_VB ? ' That is over the 100,000 vB relay limit, so it would take a few transactions.' : ''}`
        : 'With k, the attacker would sign a transaction like any wallet does. This wallet holds nothing right now, so there is nothing to take.',
    ),
    p('The signature is valid because it is made with the real key. Nothing in it marks it as stolen.'),
  );

  // 4. Get it mined.
  step(
    'Get it into a block',
    p('A block comes about every 10 minutes on average. Once the transaction is in one, the coins have moved, and Bitcoin has no way to reverse it.'),
    p(
      exposed
        ? 'For coins already behind a visible key, the attacker has no deadline: the key will be there whenever a machine is ready. Moving them to an address that has never spent hides the key again.'
        : 'For hidden coins the only opening is a spend: the key shows while the transaction waits for a block, about 10 minutes on average. An attacker able to break a key in minutes could race it with a higher fee. Spending in one go, with a fee that confirms quickly, keeps that window short.',
    ),
  );
  s.append(ol);
  return s;
}

/** The key, where it was found, and the check that it is a point on Bitcoin's curve. */
function keyProof(k: KeyEvidence, g: Group): Node[] {
  const out: Node[] = [];
  const where = el('p', 'rv-proof-where', k.where);
  if (k.txid) {
    where.append(' ', link(`https://mempool.space/tx/${k.txid}`, 'See the transaction'), '.');
  }
  out.push(where);
  out.push(el('code', 'rv-proof-key', k.hex));
  if (k.time) {
    const years = (Date.now() / 1000 - k.time) / (365.25 * 24 * 3600);
    out.push(el('p', 'rv-proof-age', `Public since block ${k.height?.toLocaleString('en-US')}, ${new Date(k.time * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })}: ${years >= 1 ? `${Math.floor(years)} ${Math.floor(years) === 1 ? 'year' : 'years'}` : 'under a year'} in plain view.`));
  } else if (g.type === 'p2tr') {
    out.push(el('p', 'rv-proof-age', 'Public since the first coin was sent to this address.'));
  }
  const cut = (v: bigint) => {
    const h = v.toString(16).padStart(64, '0');
    return `0x${h.slice(0, 8)}…${h.slice(-8)}`;
  };
  out.push(
    math(
      [
        ['x', cut(k.x)],
        ['y', cut(k.y)],
        ['y² − x³ − 7 mod p', k.residue === 0n ? '0, so P lies on secp256k1' : `${k.residue.toString(16)}: not on the curve`],
      ],
      [link(SEC2, 'SEC 2: p and the curve y² = x³ + 7')],
      'Checked in this browser',
    ),
  );
  return out;
}

/** A small table of figures, with the sources they come from. */
function math(rows: [string, string][], sources: Node[], caption?: string): HTMLElement {
  const box = el('div', 'rv-math');
  if (caption) box.append(el('p', 'rv-math-cap', caption));
  const dl = el('dl');
  for (const [k, v] of rows) {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', v));
    dl.append(d);
  }
  box.append(dl);
  if (sources.length) {
    const src = el('p', 'rv-math-src', 'Sources: ');
    sources.forEach((n, i) => src.append(...(i ? [', ', n] : [n])));
    box.append(src);
  }
  return box;
}

/**
 * Shor's algorithm, run in this browser on a toy copy of Bitcoin's curve. The figure is the measurement:
 * every outcome the algorithm can give lies on the line v = k·u, so one outcome reveals k.
 */
function shorDemo(): HTMLElement {
  const box = el('figure', 'rv-shor');
  const draw = () => box.replaceChildren(...shorView(runShor(), draw));
  draw();
  return box;
}

function shorView(run: ShorRun, again: () => void): Node[] {
  const head = el('div', 'rv-shor-head');
  head.append(el('h4', '', 'Run it: Shor’s algorithm on a small copy of Bitcoin’s curve'));
  const re = button('', 'rv-icon', again);
  re.setAttribute('aria-label', 'Run again with a new key');
  re.title = 'Run again with a new key';
  re.innerHTML =
    '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 10a6 6 0 1 1-1.76-4.24M16 3.5V7h-3.5"/></svg>';
  head.append(re);

  // The measurement grid: r × r outcomes (u, v). Dots where the probability is not zero; the measured one ringed.
  const r = run.r;
  const cell = 6;
  const size = r * cell;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `-34 -8 ${size + 42} ${size + 44}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `All ${r} possible outcomes lie on the line v = ${run.recovered}·u mod ${r}. The measured outcome was (${run.measured[0]}, ${run.measured[1]}).`);
  const mk = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text) n.textContent = text;
    svg.append(n);
    return n;
  };
  mk('rect', { class: 'frame', x: 0, y: 0, width: size, height: size });
  for (const [u, v] of run.support) mk('circle', { class: 'dot', cx: u * cell + cell / 2, cy: size - (v * cell + cell / 2), r: 1.9 });
  const [mu, mv] = run.measured;
  mk('circle', { class: 'hit', cx: mu * cell + cell / 2, cy: size - (mv * cell + cell / 2), r: 6 });
  mk('text', { class: 'ax', x: size / 2, y: size + 26, 'text-anchor': 'middle' }, 'u, first register');
  mk('text', { class: 'ax', x: -16, y: size / 2, 'text-anchor': 'middle', transform: `rotate(-90 -16 ${size / 2})` }, 'v, second register');

  const cap = el('figcaption');
  cap.append(
    math(
      [
        ['Curve', `y² = x³ + 7 over p = ${run.p}, the same equation as Bitcoin’s`],
        ['Points on it, r', `${r}, a prime, so G = ${showPt(run.G)} reaches every point`],
        ['Public key, P = kG', `${showPt(run.P)}, with k thrown away`],
        ['Oracle register measured', `${showPt(run.collapsed)}, leaving ${r} pairs (a, b) on one line`],
        ['Fourier transform, then measure (u, v)', `(${mu}, ${mv})${run.tries > 1 ? `, after ${run.tries} runs` : ''}`],
        ['k = v · u⁻¹ mod r', `${run.recovered}`],
        ['Check k·G = P', run.ok ? 'Holds: the private key is recovered' : 'Fails'],
      ],
      [],
      `Simulated in this browser in ${Math.max(1, Math.round(run.ms))} ms`,
    ),
    math(
      [
        ['Size of the key space', `${r} here; ${sci(Number(N), 4)} for Bitcoin`],
        ['Exponent register qubits', `${run.exponentQubits} here; 512 for Bitcoin`],
        ['Logical qubits, whole circuit', `${run.circuitQubits} here; ${roettelerQubits().toLocaleString('en-US')} for Bitcoin`],
        ['Simulated amplitudes', `${run.amplitudes.toLocaleString('en-US')} here; a 256-bit key is far past any classical simulation`],
      ],
      [cite2(SOURCES.shor), cite2(SOURCES.roetteler)],
      'Only the size changes',
    ),
    el(
      'p',
      'hint',
      'The dots are every outcome the quantum computer can return; they all lie on the line v = k·u (mod r), so a single measurement gives the key. The steps are the ones a real attack on Bitcoin would run. What is missing is a machine with enough error-corrected qubits to run them at 256 bits.',
    ),
  );
  const body = el('div', 'rv-shor-body');
  const plot = el('div', 'rv-shor-plot');
  plot.append(svg);
  body.append(plot, cap);
  return [head, body];
}

const cite2 = (src: { label: string; url: string }) => link(src.url, src.label);
