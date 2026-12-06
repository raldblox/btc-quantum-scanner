import './style.css';
import { AddressError, parseAddress, TYPE_LABELS, type ParsedAddress } from './address';
import { DEFAULT_ENDPOINT, fetchAddressInfo, fetchScripthashInfo, LookupError } from './esplora';
import { assess, assessKey, formatBtc, FRESH, summarize, type Assessment, type KeyPart, type Status } from './exposure';
import { createMap, normalize, RINGS, ringOf } from './map';
import { PRESETS } from './presets';
import { keyTargets, parsePublicKey, type PublicKey } from './pubkey';
import { GROUPS, WALLETS } from './wallets';

const MAX_ENTRIES = 50;
const STORE_KEY = 'qscan.endpoint';
const EXPLORER = 'https://blockstream.info/address/';

const STATUS_LABEL: Record<Status, string> = {
  exposed: 'Exposed',
  hidden: 'Hidden',
  spent: 'Empty, key public',
  unused: 'Unused',
  unknown: 'Unknown',
};

type Row = {
  input: string;
  name?: string;
  address?: ParsedAddress;
  key?: PublicKey;
  result?: Assessment;
  error?: string;
  /** Name of a checked public key that already includes this address, so its coins are counted once. */
  coveredBy?: string;
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('form');
const textarea = $<HTMLTextAreaElement>('entries');
const endpoint = $<HTMLInputElement>('endpoint');
const scanBtn = $<HTMLButtonElement>('scan');
const progress = $<HTMLSpanElement>('progress');
const list = $<HTMLOListElement>('list');
const toolMsg = $<HTMLSpanElement>('tool-msg');

/** Friendly names for known wallets, so famous keys read as names in the results. */
const names = new Map([...WALLETS.map((w) => [w.input, w.name] as const), ...PRESETS.flatMap((p) => p.entries.map((e) => [e.input, e.name] as const))]);
const known = new Map(WALLETS.map((w) => [normalize(w.input), w]));
/** Every entry checked this visit, by key or address, so any checked node on the map can be reopened. */
const cache = new Map<string, Row>();
let rows: Row[] = [];
let controller: AbortController | undefined;
/** The wallet open in the panel, and whether a running check should keep flying the camera to each entry. */
let openId: string | null = null;
let follow = true;

endpoint.value = readStore() ?? DEFAULT_ENDPOINT;
const hero = $<HTMLElement>('top');
const detail = $<HTMLElement>('detail');
const map = createMap($<HTMLCanvasElement>('field'), detail, {
  pick(id) {
    const done = cache.get(id);
    if (done) {
      void open(id);
      $('d-name').focus({ preventScroll: true });
      return;
    }
    const input = known.get(id)?.input ?? id;
    q.value = input.length > 70 ? '' : input;
    textarea.value = input;
    form.requestSubmit();
  },
  empty() {
    if (openId) close();
  },
});
$('d-close').addEventListener('click', () => {
  close();
  q.focus({ preventScroll: true });
});
$('d-all').addEventListener('click', () => showResults());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openId) close();
});

// The hero search: one address or key at a time, like a search box.
const search = $<HTMLFormElement>('search');
const q = $<HTMLInputElement>('q');
const searchMsg = $<HTMLParagraphElement>('search-msg');
const SAFE_NOTE = searchMsg.textContent ?? '';
q.addEventListener('input', () => {
  searchMsg.textContent = SAFE_NOTE;
  searchMsg.classList.remove('warn');
});
search.addEventListener('submit', (e) => {
  e.preventDefault();
  const value = q.value.trim();
  const problem = !value ? 'Paste an address or public key first.' : secretWarning(value) ?? (ringOf(value) === null ? "That isn't a Bitcoin address or public key. Check for a missing or extra character." : null);
  if (problem) {
    searchMsg.textContent = problem;
    searchMsg.classList.add('warn');
    if (secretWarning(value)) q.value = '';
    q.focus();
    return;
  }
  textarea.value = value;
  form.requestSubmit();
});
$('try').replaceChildren(
  ...PRESETS.map((p) => {
    const b = el('button', 'chip', p.title);
    b.type = 'button';
    b.addEventListener('click', () => {
      q.value = p.entries.length === 1 ? p.entries[0]!.input : '';
      textarea.value = p.entries.map((e) => e.input).join('\n');
      form.requestSubmit();
    });
    return b;
  }),
);

$('presets').replaceChildren(
  ...PRESETS.map((p) => {
    const b = el('button', 'preset');
    b.type = 'button';
    const keys = p.entries.filter((e) => parsePublicKey(e.input)).length;
    const addrs = p.entries.length - keys;
    const kind = [keys && `${keys} public ${keys === 1 ? 'key' : 'keys'}`, addrs && `${addrs} ${addrs === 1 ? 'address' : 'addresses'}`]
      .filter(Boolean)
      .join(', ');
    b.append(el('span', 'preset-title', p.title), el('span', 'preset-kind', kind), el('span', 'preset-note', p.note));
    b.addEventListener('click', () => {
      textarea.value = p.entries.map((e) => e.input).join('\n');
      form.requestSubmit();
    });
    return b;
  }),
);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  void run();
});

$('copy').addEventListener('click', () => void copy(toTable(), 'Results copied. Paste them into a spreadsheet.'));
$('share').addEventListener('click', () => {
  const url = new URL(location.href);
  url.search = new URLSearchParams({ q: rows.map((r) => r.input).join(' ') }).toString();
  url.hash = '';
  void copy(url.toString(), 'Link copied. It contains the addresses you checked.');
});

// A shared link carries its entries in ?q=, so the check runs on arrival.
const shared = new URLSearchParams(location.search).get('q');
if (shared) {
  textarea.value = shared.split(/\s+/).filter(Boolean).join('\n');
  form.requestSubmit();
}

async function run(): Promise<void> {
  const inputs = [...new Set(textarea.value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
  if (inputs.length === 0) {
    progress.textContent = 'Paste at least one address or public key.';
    textarea.focus();
    return;
  }
  if (inputs.length > MAX_ENTRIES) {
    progress.textContent = `Check up to ${MAX_ENTRIES} at a time.`;
    return;
  }

  const base = endpoint.value.trim() || DEFAULT_ENDPOINT;
  writeStore(base);
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  rows = inputs.map((input) => {
    const row: Row = { input, name: names.get(input) };
    const key = parsePublicKey(input);
    if (key) return { ...row, key };
    try {
      return { ...row, address: parseAddress(input) };
    } catch (err) {
      return { ...row, error: err instanceof AddressError ? `${err.message}.` : 'This is not a Bitcoin address or public key.' };
    }
  });

  scanBtn.disabled = true;
  $('results').setAttribute('aria-busy', 'true');
  toolMsg.textContent = '';
  $('results').hidden = false;
  const todo = rows.filter((r) => r.address || r.key);
  follow = true;
  map.prepare(todo.map((r) => ({ id: idOf(r), ring: ringOf(r.input) ?? 0, title: r.name ?? shorten(r.input), note: noteOf(r) })));
  render();

  // Bring the map into view, then fly to each entry and analyse it there.
  if (scrollY > hero.offsetHeight * 0.3) {
    scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    await pause(calm() ? 0 : 700);
  }
  for (const [i, row] of todo.entries()) {
    if (signal.aborted) return;
    progress.textContent = `Checking ${i + 1} of ${todo.length}…`;
    map.update(idOf(row), { state: 'pending' });
    if (follow) await open(idOf(row));
    if (signal.aborted) return;
    try {
      row.result = row.key ? await checkKey(base, row.key, signal) : assess(row.address!, await fetchAddressInfo(base, row.address!.address, signal));
    } catch (err) {
      if (signal.aborted) return;
      row.error = err instanceof LookupError ? err.message : 'The lookup failed. Try again.';
    }
    if (row.result) cache.set(idOf(row), row);
    if (row.key && row.result?.parts) {
      const status = row.result.status;
      map.link(
        idOf(row),
        row.result.parts.flatMap((p) =>
          p.address
            ? [{ id: p.address, ring: ringOf(p.address) ?? 1, title: p.label, note: p.address, state: p.balanceSats > 0 ? status : ('unused' as const), balance: `${formatBtc(p.balanceSats)} BTC` }]
            : [],
        ),
      );
    }
    reconcile();
    render();
    await pause(calm() ? 0 : 650);
  }
  if (signal.aborted) return;
  // The camera stays on the last entry: the visitor closes the panel or clicks open ground to step back.
  progress.textContent = todo.length ? 'Done.' : '';
  $('results').setAttribute('aria-busy', 'false');
  scanBtn.disabled = false;
}

async function checkKey(base: string, key: PublicKey, signal: AbortSignal): Promise<Assessment> {
  const parts: KeyPart[] = [];
  for (const t of keyTargets(key)) {
    const info = t.address ? await fetchAddressInfo(base, t.address, signal) : await fetchScripthashInfo(base, t.scripthash!, signal);
    parts.push({ label: t.label, address: t.address, bareKey: !t.address, info, unspendableSats: t.unspendableSats, note: t.note });
    await pause(150); // several lookups per key: stay polite to public APIs
  }
  return assessKey(parts);
}

/**
 * When a public key and an address made from it are checked together, the key's verdict wins:
 * a never-spent address is still exposed if its key is published, and its coins are counted once, under the key.
 */
function reconcile(): void {
  const owner = new Map<string, { name: string; published: boolean }>();
  for (const r of rows) {
    if (!r.key || !r.result?.parts) continue;
    const published = r.result.status === 'exposed' || r.result.status === 'spent';
    for (const p of r.result.parts) if (p.address) owner.set(p.address, { name: r.name ?? shorten(r.input), published });
  }
  for (const r of rows) {
    const o = r.address && owner.get(r.address.address);
    r.coveredBy = o ? o.name : undefined;
    if (o?.published && r.result?.status === 'hidden') {
      r.result = {
        ...r.result,
        status: 'exposed',
        exposedSats: r.result.balanceSats,
        reason: `This address has never spent, but its public key is already on chain (see "${o.name}"), so these coins are exposed.`,
        action: FRESH,
      };
    }
  }
}

function render(): void {
  const done = rows.flatMap((r) => (r.result && !r.coveredBy ? [r.result] : []));
  const s = summarize(done);
  $('exposed-btc').textContent = formatBtc(s.exposedSats);
  $('exposed-note').textContent = done.length
    ? `That is ${sharePct(s.exposedShare)} of the ${formatBtc(s.totalSats)} BTC found, held under ${s.addressesExposed} of ${done.length} ${done.length === 1 ? 'entry' : 'entries'}.`
    : 'Checking…';
  const pct = (n: number) => (s.totalSats ? `${(n / s.totalSats) * 100}%` : '0%');
  $('bar-exposed').style.width = pct(s.exposedSats);
  $('bar-hidden').style.width = pct(s.hiddenSats);
  $('lg-exposed').textContent = `${formatBtc(s.exposedSats)} BTC`;
  $('lg-hidden').textContent = `${formatBtc(s.hiddenSats)} BTC`;
  list.replaceChildren(...rows.map(renderRow));
  for (const r of rows) {
    if (!r.address && !r.key) continue;
    if (r.result) map.update(idOf(r), { state: r.result.status, balance: `${formatBtc(r.result.balanceSats)} BTC` });
    else if (r.error) map.update(idOf(r), { state: 'error', balance: undefined });
  }
  if (openId) fillDetail(openId);
}

/** Opens a wallet: the headline folds away, the panel slides in and the camera flies to the node. */
function open(id: string): Promise<void> {
  openId = id;
  hero.classList.add('is-exploring');
  fillDetail(id);
  detail.hidden = false;
  return map.focus(id);
}

function close(): void {
  openId = null;
  follow = false;
  hero.classList.remove('is-exploring');
  detail.hidden = true;
  void map.focus(null);
}

function fillDetail(id: string): void {
  const wallet = known.get(id);
  const row = rows.find((r) => idOf(r) === id) ?? cache.get(id);
  const input = wallet?.input ?? row?.input ?? id;
  const key = parsePublicKey(input);
  const ring = RINGS[ringOf(input) ?? 0]!;

  const tag = $('d-tag');
  tag.replaceChildren(`${ring.label} · ${ring.year}`);
  if (ring.keyOnChain) tag.append(' · ', el('b', '', 'key on chain'));
  if (wallet) tag.append(` · ${GROUPS[wallet.group]}`);
  $('d-name').textContent = wallet?.name ?? row?.name ?? (key ? 'Your public key' : 'Your address');
  $('d-note').textContent = wallet?.note ?? (row ? noteOf(row) : '');
  $('d-id').textContent = input;
  const links = $('d-links');
  links.replaceChildren();
  if (!key && ringOf(input) !== null && row?.address?.network !== 'testnet') links.append(link(EXPLORER + input, 'View on a block explorer'));

  const verdict = $('d-verdict');
  verdict.replaceChildren();
  const status: Status | 'error' | 'pending' = row?.result?.status ?? (row?.error ? 'error' : 'pending');
  const pill = el('span', `pill ${status}`);
  pill.append(el('i', 'dot'), row?.result ? STATUS_LABEL[row.result.status] : row?.error ? 'Not checked' : 'Checking…');
  verdict.dataset.status = status;
  verdict.append(pill);
  if (row?.result) {
    const fig = el('p', 'figure');
    fig.append(formatBtc(row.result.balanceSats), ' ', el('span', 'unit', 'BTC'));
    verdict.append(fig);
    if (row.coveredBy) verdict.append(el('p', 'hint', `Counted once, under "${row.coveredBy}".`));
    verdict.append(el('p', 'reason', row.result.reason));
    if (row.result.parts) verdict.append(renderParts(row.result.parts));
    const act = el('div', 'action');
    act.append(el('p', 'action-label', 'What to do'), el('p', '', row.result.action));
    verdict.append(act);
  } else if (row?.error) {
    verdict.append(el('p', 'reason', row.error));
  }

  const source = $('d-source');
  source.hidden = !wallet;
  if (wallet) {
    source.replaceChildren(wallet.group === 'satoshi' ? '' : 'Label: ');
    source.append(wallet.source.url ? link(wallet.source.url, wallet.source.label) : wallet.source.label);
    source.append('. Balance and verdict come from a live lookup.');
  }
  $('d-all').hidden = !rows.some((r) => r.result || r.error);
  map.reframe();
}

/** Recognizes things that must never be pasted: private keys (WIF, xprv, raw hex) and seed phrases. */
function secretWarning(v: string): string | null {
  const msg = 'That looks like a private key or seed words. Never paste those anywhere. Move the coins to a new wallet if anyone else has seen them. This page only needs an address.';
  if (/^[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(v)) return msg;
  if (/^[xyzt]prv[1-9A-HJ-NP-Za-km-z]{100,}$/.test(v)) return msg;
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(v)) return 'That looks like a transaction ID or a raw private key. If it is a private key, never paste it anywhere. This page checks addresses and public keys.';
  if (/^([a-z]+\s+){11,23}[a-z]+$/i.test(v)) return msg;
  return null;
}

function idOf(r: Row): string {
  return r.key?.hex ?? r.address?.address ?? normalize(r.input);
}

function noteOf(r: Row): string {
  if (r.key) return `Public key, ${r.key.compressed ? 'compressed' : 'uncompressed'}`;
  return r.address ? TYPE_LABELS[r.address.type] : '';
}

function calm(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function showResults(): void {
  $('results').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
}

function renderRow(row: Row): HTMLLIElement {
  const li = el('li', 'item');
  const status: Status | 'error' | 'pending' = row.result?.status ?? (row.error ? 'error' : 'pending');
  li.dataset.status = status;

  const top = el('div', 'item-top');
  const id = el('div', 'item-id');
  if (row.name) id.append(el('p', 'item-name', row.name));
  const code = el('code', 'addr', row.key ? shorten(row.input) : row.input);
  if (row.key) code.title = row.input;
  id.append(code);
  const pill = el('span', `pill ${status}`);
  pill.append(el('i', 'dot'), row.result ? STATUS_LABEL[row.result.status] : row.error ? 'Not checked' : 'Checking…');
  top.append(id, pill);
  li.append(top);

  const meta = el('p', 'meta');
  const bits: string[] = [];
  if (row.key) bits.push(`Public key, ${row.key.compressed ? 'compressed' : 'uncompressed'}`);
  if (row.address) bits.push(TYPE_LABELS[row.address.type] + (row.address.network === 'mainnet' ? '' : `, ${row.address.network}`));
  if (row.result) bits.push(`${formatBtc(row.result.balanceSats)} BTC${row.coveredBy ? ', counted once under its key' : ''}`);
  meta.textContent = bits.join(' · ');
  if (row.address?.network === 'mainnet') {
    meta.append(' · ', link(EXPLORER + row.address.address, 'View on explorer'));
  }
  li.append(meta);

  if (row.result) {
    li.append(el('p', 'reason', row.result.reason));
    if (row.result.parts) li.append(renderParts(row.result.parts));
    const act = el('div', 'action');
    act.append(el('p', 'action-label', 'What to do'), el('p', '', row.result.action));
    li.append(act);
  } else if (row.error) {
    li.append(el('p', 'reason', row.error));
  }
  return li;
}

function renderParts(parts: NonNullable<Assessment['parts']>): HTMLTableElement {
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
    if (p.address) addr.append(link(EXPLORER + p.address, p.address));
    else addr.append(el('span', 'hint', 'No address form'));
    const bal = tr.insertCell();
    bal.className = 'num';
    bal.textContent = `${formatBtc(p.balanceSats)} BTC`;
  }
  return table;
}

function toTable(): string {
  const lines = [['entry', 'name', 'type', 'verdict', 'balance_btc', 'exposed_btc', 'reason'].join('\t')];
  for (const r of rows) {
    const type = r.key ? 'public key' : r.address ? TYPE_LABELS[r.address.type] : '';
    const verdict = r.result ? STATUS_LABEL[r.result.status] : r.error ? 'not checked' : 'pending';
    const bal = r.result ? formatBtc(r.result.balanceSats).replace(/,/g, '') : '';
    const exp = r.result ? formatBtc(r.result.exposedSats).replace(/,/g, '') : '';
    lines.push([r.input, r.name ?? '', type, verdict, bal, exp, r.result?.reason ?? r.error ?? ''].join('\t'));
  }
  return lines.join('\n');
}

async function copy(text: string, ok: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toolMsg.textContent = ok;
  } catch {
    toolMsg.textContent = 'Your browser blocked copying. Select the text and copy it by hand.';
  }
}

/** Rounds down to one decimal so a share short of 100% is never shown as 100%. */
function sharePct(share: number): string {
  const tenths = Math.floor(share * 1000) / 10;
  return `${Number.isInteger(tenths) ? tenths : tenths.toFixed(1)}%`;
}

function shorten(hex: string): string {
  return `${hex.slice(0, 12)}…${hex.slice(-10)}`;
}

function pause(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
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

function readStore(): string | null {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

function writeStore(value: string): void {
  try {
    localStorage.setItem(STORE_KEY, value);
  } catch {
    /* storage unavailable: the endpoint just won't be remembered */
  }
}
