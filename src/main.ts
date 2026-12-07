import './style.css';
import { AddressError, parseAddress, TYPE_LABELS, type ParsedAddress } from './address';
import { DEFAULT_ENDPOINT, fetchAddressInfo, fetchScripthashInfo, LookupError } from './esplora';
import { assess, assessKey, formatBtc, FRESH, type Assessment, type KeyPart } from './exposure';
import { createMap, migrates, normalize, RINGS, ringOf, STATS } from './map';
import { renderReport, STATUS_LABEL } from './report';
import { TYPES, typeOf } from './rings';
import { PRESETS } from './presets';
import { keyTargets, parsePublicKey, type PublicKey } from './pubkey';
import { RICH, RICH_BY_ADDRESS, RICH_DATE, RICH_SOURCE, richName, richNote } from './rich';
import { GROUPS, WALLETS } from './wallets';

const MAX_ENTRIES = 50;
const STORE_KEY = 'qscan.endpoint';
const EXPLORER = 'https://blockstream.info/address/';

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
const endpoint = $<HTMLInputElement>('endpoint');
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
let reportId: string | null = null;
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
    void run([known.get(id)?.input ?? id]);
  },
  empty() {
    if (openId) close();
  },
});
$('d-close').addEventListener('click', () => {
  close();
  q.focus({ preventScroll: true });
});
$('d-report').addEventListener('click', () => {
  $('report').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
});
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
  void run([value]);
});
$('try').replaceChildren(
  ...PRESETS.map((p) => {
    const b = el('button', 'chip', p.title);
    b.type = 'button';
    b.addEventListener('click', () => {
      void run(p.entries.map((e) => e.input));
    });
    return b;
  }),
);

$('share').addEventListener('click', () => {
  if (!reportId) return;
  const url = new URL(location.href);
  url.search = new URLSearchParams({ q: inputOf(reportId) }).toString();
  url.hash = '';
  void copy(url.toString(), 'Link copied. It contains this address or key.');
});

// How it works: what the snapshot of the largest addresses found, and the BIP-360 simulation that
// moves it. The map and this figure use the same order of who moves first (see migrates).
(() => {
  const exposedList = RICH.filter((r) => r.status === 'exposed');
  const total = STATS.reduce((a, r) => a + r.total, 0);
  const btc = (n: number) => Math.round(n).toLocaleString('en-US');
  const stat = $('stat');
  const big = el('p', 'stat-figure');
  const bar = el('div', 'stat-bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = el('i', '');
  bar.append(fill);
  const cap = el('figcaption', '');
  const sim = el('div', 'stat-sim');
  const label = el('label', '');
  label.htmlFor = 'share';
  const range = el('input', '');
  range.type = 'range';
  range.id = 'share';
  range.min = '0';
  range.max = '100';
  range.step = '5';
  range.value = '0';
  const out = el('output', '');
  out.htmlFor.add('share');
  label.append('Simulate BIP-360: holders who move to P2MR ', out);
  sim.append(label, range, el('p', 'hint', 'Coins whose keys are lost, such as the early P2PK coins attributed to Satoshi, cannot move at any share.'));
  stat.append(big, bar, cap, sim);

  const toggle = $('sim');
  const msg = $('sim-msg');
  let anim = 0;
  const set = (share: number) => {
    const exposed = exposedList.reduce((a, r) => a + (migrates(r.address, share) ? 0 : r.sats), 0) / 1e8;
    const pct = total ? exposed / total : 0;
    big.replaceChildren(btc(exposed), ' ', el('span', 'unit', 'BTC'));
    fill.style.width = `${pct * 100}%`;
    cap.replaceChildren(
      `sit behind a public key that is already on chain: ${Math.floor(pct * 100)}% of the ${btc(total)} BTC held by the `,
      link(RICH_SOURCE.url, `${RICH.length.toLocaleString('en-US')} largest addresses`),
      share > 0 ? ` on ${RICH_DATE}, if ${Math.round(share * 100)}% of their holders moved to fresh P2MR outputs.` : ` on ${RICH_DATE}. Every one was checked against the chain for this page.`,
    );
    range.value = String(Math.round(share * 100));
    out.value = `${Math.round(share * 100)}%`;
    stat.classList.toggle('is-sim', share > 0);
    toggle.setAttribute('aria-pressed', String(share > 0));
    toggle.textContent = share > 0 ? 'Back to today' : 'Simulate BIP-360';
    msg.textContent = share > 0 ? 'Simulation: holders move to fresh P2MR outputs (BIP-360, a draft). Satoshi-era keys stay.' : '';
    map.simulate(share);
  };
  range.addEventListener('input', () => {
    cancelAnimationFrame(anim);
    set(Number(range.value) / 100);
  });
  toggle.addEventListener('click', () => {
    cancelAnimationFrame(anim);
    if (toggle.getAttribute('aria-pressed') === 'true') return set(0);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return set(1);
    // Holders move one after another over a few seconds, so the rings visibly empty.
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 3000);
      set(p);
      if (p < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  });
  set(0);
})();


/** Checks entries one by one, flying to each. Results add up over the visit; a repeat is checked again. */
async function run(entries: string[]): Promise<void> {
  const inputs = [...new Set(entries.map((s) => s.trim()).filter(Boolean))];
  if (inputs.length === 0) return;

  const base = endpoint.value.trim() || DEFAULT_ENDPOINT;
  writeStore(base);
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  const fresh = inputs.map((input) => {
    const row: Row = { input, name: names.get(input) ?? richLabel(input) };
    const key = parsePublicKey(input);
    if (key) return { ...row, key };
    try {
      return { ...row, address: parseAddress(input) };
    } catch (err) {
      return { ...row, error: err instanceof AddressError ? `${err.message}.` : 'This is not a Bitcoin address or public key.' };
    }
  });
  const ids = new Set(fresh.map(idOf));
  rows = [...rows.filter((r) => !ids.has(idOf(r))), ...fresh];

  toolMsg.textContent = '';
  const todo = fresh.filter((r) => r.address || r.key);
  follow = true;
  map.prepare(todo.map((r) => ({ id: idOf(r), ring: ringOf(r.input) ?? 0, title: r.name ?? shorten(r.input), note: noteOf(r) })));
  render();

  // Bring the map into view, then fly to each entry and analyse it there.
  if (scrollY > hero.offsetHeight * 0.3) {
    scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    await pause(calm() ? 0 : 700);
  }
  for (const row of todo) {
    if (signal.aborted) return;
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
          p.address && p.balanceSats > 0
            ? [{ id: p.address, ring: ringOf(p.address, p.balanceSats > 0 ? status : 'unused') ?? 2, title: p.label, note: p.address, state: p.balanceSats > 0 ? status : ('unused' as const), balance: `${formatBtc(p.balanceSats)} BTC` }]
            : [],
        ),
      );
    }
    reconcile();
    render();
    await pause(calm() ? 0 : 650);
  }
  // The camera stays on the last entry: the visitor closes the panel or clicks open ground to step back.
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
  for (const r of rows) {
    if (!r.address && !r.key) continue;
    if (r.result) map.update(idOf(r), { state: r.result.status, balance: `${formatBtc(r.result.balanceSats)} BTC` });
    else if (r.error) map.update(idOf(r), { state: 'error', balance: undefined });
  }
  if (openId) fillDetail(openId);
  if (reportId) fillReport(reportId);
}

/** Opens a wallet: the headline folds away, the panel slides in and the camera flies to the node. */
function open(id: string): Promise<void> {
  openId = id;
  // The search box shows what is open, so it can be copied or edited from there.
  q.value = known.get(id)?.input ?? rows.find((r) => idOf(r) === id)?.input ?? cache.get(id)?.input ?? id;
  hero.classList.add('is-exploring');
  fillDetail(id);
  detail.hidden = false;
  fillReport(id);
  return map.focus(id);
}

function close(): void {
  openId = null;
  follow = false;
  hero.classList.remove('is-exploring');
  detail.hidden = true;
  void map.focus(null);
}

/** Everything known about a wallet: its label, its check, and its snapshot entry. */
function about(id: string) {
  const wallet = known.get(id);
  const row = rows.find((r) => idOf(r) === id) ?? cache.get(id);
  const input = wallet?.input ?? row?.input ?? id;
  const key = parsePublicKey(input);
  const rich = RICH_BY_ADDRESS.get(input);
  const type = TYPES[typeOf(input) ?? 0]!;
  const ring = RINGS[ringOf(input, row?.result?.status ?? rich?.status) ?? 0]!;
  const name = wallet?.name ?? (rich ? richName(rich) : undefined) ?? row?.name ?? (key ? 'Your public key' : 'Your address');
  const note = wallet?.note ?? (rich ? richNote(rich) : row ? noteOf(row) : '');
  const tag = [key ? 'Public key' : `${type.label} · ${type.year}`, ring.label, wallet ? GROUPS[wallet.group] : ''].filter(Boolean).join(' · ');
  const explorer = !key && ringOf(input) !== null && row?.address?.network !== 'testnet' ? EXPLORER + input : undefined;
  return { wallet, row, input, key, rich, ring, name, note, tag, explorer };
}

function inputOf(id: string): string {
  return about(id).input;
}

/** The card beside the wallet on the map: short enough never to scroll. The report below has the rest. */
function fillDetail(id: string): void {
  const w = about(id);
  const tag = $('d-tag');
  const [first, ...rest] = w.tag.split(' · ');
  tag.replaceChildren(first ?? '');
  if (w.key === null) tag.append(` · ${rest.shift() ?? ''}`);
  const ringLabel = rest.shift();
  if (ringLabel) tag.append(' · ', w.ring.keyOnChain ? el('b', '', ringLabel) : ringLabel);
  if (rest.length) tag.append(` · ${rest.join(' · ')}`);
  $('d-name').textContent = w.name;
  $('d-id').textContent = w.input.length > 34 ? shorten(w.input) : w.input;
  $('d-id').title = w.input;

  const result = w.row?.result;
  const status = result?.status ?? (w.row?.error ? 'error' : 'pending');
  const pill = el('span', `pill ${status}`);
  pill.append(el('i', 'dot'), result ? STATUS_LABEL[result.status] : w.row?.error ? 'Not checked' : 'Checking…');
  $('d-verdict').replaceChildren(pill);
  const fig = $('d-figure');
  fig.dataset.status = status;
  fig.replaceChildren(...(result ? [formatBtc(result.balanceSats), ' ', el('span', 'unit', 'BTC')] : []));
  fig.hidden = !result;
  $('d-reason').textContent = result ? firstSentence(result.reason) : (w.row?.error ?? 'Looking this address up on chain.');
  const ex = $<HTMLAnchorElement>('d-explorer');
  ex.hidden = !w.explorer;
  if (w.explorer) ex.href = w.explorer;
  map.reframe();
}

/** The wallet report under the map. It follows the last wallet opened, and stays after the card closes. */
function fillReport(id: string): void {
  reportId = id;
  const w = about(id);
  let source: Node | undefined;
  if (w.wallet) {
    const p = el('p', '');
    p.append(w.wallet.group === 'satoshi' ? '' : 'Label: ', w.wallet.source.url ? link(w.wallet.source.url, w.wallet.source.label) : w.wallet.source.label, '. Balance and verdict come from a live lookup.');
    source = p;
  } else if (w.rich) {
    const p = el('p', '');
    p.append('Listed in the ', link(RICH_SOURCE.url, RICH_SOURCE.label), '. Balance and verdict come from a live lookup.');
    source = p;
  }
  if (w.row?.coveredBy) {
    const p = el('p', '', `Its coins are counted once, under "${w.row.coveredBy}".`);
    source = source ?? p;
  }
  renderReport($('report-body'), {
    input: w.input,
    name: w.name,
    note: w.note,
    tag: w.tag,
    result: w.row?.result,
    error: w.row?.error,
    rich: w.rich,
    richDate: RICH_DATE,
    labelled: Boolean(w.wallet || w.rich),
    explorer: EXPLORER,
    source,
  });
  $('report').hidden = false;
}

function firstSentence(text: string): string {
  const m = /^.*?[.!?](?=\s|$)/.exec(text);
  return m ? m[0] : text;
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

async function copy(text: string, ok: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toolMsg.textContent = ok;
  } catch {
    toolMsg.textContent = 'Your browser blocked copying. Select the text and copy it by hand.';
  }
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

function richLabel(input: string): string | undefined {
  const r = RICH_BY_ADDRESS.get(input);
  return r ? richName(r) : undefined;
}

// A shared link carries its entries in ?q=, so the check runs on arrival. Last in the file, so everything
// it touches is already defined.
const shared = new URLSearchParams(location.search).get('q');
if (shared) {
  void run(shared.split(/\s+/).filter(Boolean).slice(0, MAX_ENTRIES));
}
