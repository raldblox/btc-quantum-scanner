/**
 * The middle of the report, in the order a reader needs it: how a wallet is made, what the chain shows about
 * this one, the attack run backwards on a small curve, why the real key still holds, what is missing to break
 * it, and what would happen if that machine existed. Every section uses this wallet's own addresses and keys.
 */
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex } from '@noble/hashes/utils';
import { attackFigure } from './attackviz';
import { classicalYears, findKey, N, roettelerQubits, sci, SEC2, SOURCES, timeForward, type KeyEvidence } from './attack';
import { roll, tex } from './fx';
import { keyTargets } from './pubkey';
import { btc, MAX_TX_VB, moveCost, type Group, type Plan } from './plan';
import { shorLab } from './shorlab';
import { quantumFigure } from './qcviz';
import type { ScanResult } from './walletscan';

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
function section(title: string, cls: string): HTMLElement {
  const s = el('section', `wp-sec st ${cls}`);
  s.append(el('h2', '', title));
  return s;
}
const p = (text: string, cls = '') => el('p', cls, text);
const cite = (src: { label: string; url: string }) => link(src.url, src.label);
const short = (a: string) => (a.length > 22 ? `${a.slice(0, 10)}…${a.slice(-8)}` : a);
const sats = (n: number) => `${n.toLocaleString('en-US')} sats`;
const fmt = (n: number) => n.toLocaleString('en-US');

/** The sections, in reading order. */
export function story(plan: Plan, scan: ScanResult): HTMLElement[] {
  // The wallet's own key, looked up once and shared by the sections that show it.
  const top = plan.exposed[0];
  const scanned = top && scan.addresses.find((a) => a.address === top.address);
  const key: Promise<KeyEvidence | null> = top
    ? findKey(scan.endpoint, { address: top.address, type: top.type, scripthash: scanned?.scripthash }).catch(() => null)
    : Promise.resolve(null);
  const subject = top ?? plan.hidden[0];
  return [made(subject, key), onChain(plan, top, key), backwards(plan, key), safe(plan), missing(), ifExisted(plan)];
}

/* ---------------------------------------------------------------- how a wallet is made */

function made(g: Group | undefined, key: Promise<KeyEvidence | null>): HTMLElement {
  const s = section('How a wallet is made', 'st-made');
  const ms = timeForward();
  s.append(
    p(`The private key comes first: a random number. The public key is computed from it, in ${ms < 1 ? ms.toFixed(2) : ms.toFixed(1)} ms in this browser. The address is computed from the public key. Each step only runs forward.`, 'wp-intro'),
  );

  const chain = el('div', 'wk');
  const head = el('div', 'wk-head');
  const col = (n: string, title: string, eq: HTMLElement, sub: string) => {
    const c = el('div', 'wk-col');
    c.append(el('span', 'wk-n', n), el('h3', '', title), eq, el('p', 'wk-sub', sub));
    return c;
  };
  // Between the columns: a one-way arrow, since each step only runs forward.
  const arrow = (label: string) => {
    const a = el('span', 'wk-arrow');
    a.setAttribute('aria-hidden', 'true');
    a.innerHTML =
      '<svg viewBox="0 0 44 16"><path class="wk-a-line" d="M2 8H36"/><path class="wk-a-head" d="M31 3.5L38 8L31 12.5"/></svg>';
    a.append(el('span', 'wk-a-t', label));
    return a;
  };
  head.append(
    el('span', 'wk-side'),
    col('1', 'Private key', tex('k \\in [1,\\, n-1]', 'k in [1, n − 1]'), 'A random 256-bit number'),
    col('2', 'Public key', tex('P = k \\cdot G', 'P = k·G'), 'A point (x, y), written 02 or 03 + x, or 04 + x + y'),
    col('3', 'Address', tex('\\mathrm{HASH160}(P)', 'HASH160(P)'), 'For Taproot, the key itself, tweaked'),
  );
  head.children[2]?.prepend(arrow('one way'));
  head.children[3]?.prepend(arrow('one way'));

  // An example, made here and now. Never stored, and not this wallet.
  const ex = el('div', 'wk-row is-ex');
  const exSide = el('div', 'wk-side');
  const again = el('button', 'ghost small wk-again', 'Make another');
  again.type = 'button';
  exSide.append(el('b', '', 'An example'), el('span', '', 'Made in this browser, never stored'), again);
  const kCell = el('div', 'wk-cell wk-k');
  const kVal = el('code', 'wk-v');
  const base = el('button', 'wk-base', 'Show in decimal');
  base.type = 'button';
  const kNote = el('p', 'wk-note');
  kCell.append(kVal, base, kNote);
  const pCell = el('div', 'wk-cell');
  const pVal = el('code', 'wk-v');
  pCell.append(pVal);
  const aCell = el('div', 'wk-cell');
  const aVal = el('code', 'wk-v');
  aCell.append(aVal);
  ex.append(exSide, kCell, pCell, aCell);

  let k = 0n;
  let dec = false;
  const showK = () => {
    const hex = k.toString(16).padStart(64, '0');
    kVal.textContent = dec ? k.toString(10) : hex;
    base.textContent = dec ? 'Show in hex' : 'Show in decimal';
    kNote.textContent = dec
      ? `The same number in decimal: ${k.toString(10).length} digits.`
      : 'Hex is base 16: digits 0 to 9, then a to f. It is still one number.';
  };
  const fresh = () => {
    const bytes = secp256k1.utils.randomPrivateKey();
    k = BigInt(`0x${bytesToHex(bytes)}`);
    const pub = bytesToHex(secp256k1.getPublicKey(bytes, true));
    pVal.textContent = pub;
    const targets = keyTargets({ hex: pub, compressed: true });
    aVal.textContent = targets.find((t) => t.label.startsWith('Native SegWit'))?.address ?? targets.find((t) => t.address)?.address ?? '';
    showK();
  };
  again.addEventListener('click', fresh);
  base.addEventListener('click', () => {
    dec = !dec;
    showK();
  });
  fresh();

  // This wallet: the same three slots, with what the chain holds.
  const mine = el('div', 'wk-row is-mine');
  const mSide = el('div', 'wk-side');
  mSide.append(el('b', '', 'This wallet'), el('span', '', g ? short(g.address) : 'No used address'));
  const mk = el('div', 'wk-cell wk-lock');
  mk.append(el('p', 'wk-v', 'Only the owner has this'));
  const mp = el('div', 'wk-cell');
  const mpv = el('code', 'wk-v', g?.why === 'hidden' || !g ? '' : 'Looking it up…');
  mp.append(mpv);
  if (!g || g.why === 'hidden') {
    mp.classList.add('is-hidden');
    mpv.textContent = 'Not on chain. Only HASH160(P) is.';
  } else {
    mp.classList.add('is-public');
    void key.then((kk) => (mpv.textContent = kk ? kk.hex : 'On chain, in the input of an earlier spend'));
  }
  const ma = el('div', 'wk-cell');
  if (g?.type === 'p2pk') {
    ma.classList.add('is-hidden');
    ma.append(el('p', 'wk-v', 'None. The output holds P itself, so the key was public from the first payment.'));
  } else ma.append(el('code', 'wk-v', g?.address ?? '…'));
  mine.append(mSide, mk, mp, ma);

  chain.append(head, ex, mine);
  s.append(chain);

  const notes = el('ul', 'wk-notes');
  const li = (...parts: (string | Node)[]) => {
    const l = el('li');
    l.append(...parts);
    notes.append(l);
  };
  li('A seed phrase makes a master key, and from it a new private key for every address. The keys never leave the wallet.');
  li('An xpub is the public half of that tree: it gives every public key and address, never a private key. That is why this scan can read it.');
  li('Going back, from P to k, is the hard direction. Bitcoin’s security rests on it.');
  s.append(notes);
  return s;
}

/* ---------------------------------------------------------------- what the chain shows */

function onChain(plan: Plan, top: Group | undefined, key: Promise<KeyEvidence | null>): HTMLElement {
  const s = section('What the chain shows about yours', 'st-chain');
  const split = el('div', 'st-split');
  const text = el('div', 'st-text');
  const viz = attackFigure(Boolean(top), btc(plan.totals.sats));
  if (top) {
    text.append(p(`Your public key is not secret. For the largest exposed address, ${short(top.address)}, this is where it sits.`));
    const proof = el('div', 'rv-proof');
    proof.append(p('Looking up the key on chain…', 'rv-proof-wait'));
    void key.then((k) =>
      proof.replaceChildren(
        ...(k ? keyProof(k, top) : [p('The key could not be read from this server’s transaction list. It is still on chain: open the address in a block explorer and look at the input of its first spend.')]),
      ),
    );
    text.append(proof);
    if (plan.exposed.length > 1) text.append(p(`${plan.exposed.length - 1} more ${plan.exposed.length === 2 ? 'address shows' : 'addresses show'} a key the same way. They are listed under Coins to move.`));
  } else {
    text.append(
      p('Your public key is not on chain yet. Every coin sits at an address that has never spent, so only HASH160(P), a 160-bit hash of the key, is visible.'),
      math(
        [
          ['Reverse the hash, classically', mix(tex('2^{160} \\approx 1.5 \\times 10^{48}', '2¹⁶⁰ ≈ 1.5 × 10⁴⁸'), ' tries')],
          ['Reverse it with Grover’s algorithm', mix(tex('2^{80} \\approx 1.2 \\times 10^{24}', '2⁸⁰ ≈ 1.2 × 10²⁴'), ' steps, one after another')],
        ],
        [cite(SOURCES.grover)],
        'Behind the hash',
      ),
      p('Grover’s algorithm only takes a square root, and its steps cannot be split across many machines without losing most of the gain. The key shows when you spend: see the last part below.'),
    );
  }
  const stick = el('div', 'st-fig');
  stick.append(viz.el);
  split.append(text, stick);
  s.append(split);
  onScreen(viz.el, () => {
    viz.el.classList.add('is-on');
    viz.set(1);
  });
  matchMedia('print').addEventListener('change', (e) => e.matches && (viz.el.classList.add('is-on'), viz.set(1)));
  return s;
}

/** The key, where it was found, and the check that it is a point on Bitcoin's curve. */
function keyProof(k: KeyEvidence, g: Group): Node[] {
  const out: Node[] = [];
  const where = el('p', 'rv-proof-where', k.where);
  if (k.txid) where.append(' ', link(`https://mempool.space/tx/${k.txid}`, 'See the transaction'), '.');
  out.push(where, el('code', 'rv-proof-key', k.hex));
  if (k.time) {
    const years = (Date.now() / 1000 - k.time) / (365.25 * 24 * 3600);
    out.push(
      el(
        'p',
        'rv-proof-age',
        `Public since block ${k.height?.toLocaleString('en-US')}, ${new Date(k.time * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })}: ${years >= 1 ? `${Math.floor(years)} ${Math.floor(years) === 1 ? 'year' : 'years'}` : 'under a year'} in plain view.`,
      ),
    );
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
        [tex('y^2 - x^3 - 7 \\bmod p', 'y² − x³ − 7 mod p'), k.residue === 0n ? mix(tex('= 0', '0'), ', so P lies on secp256k1') : `${k.residue.toString(16)}: not on the curve`],
      ],
      [link(SEC2, 'SEC 2: p and the curve y² = x³ + 7')],
      'Checked in this browser',
    ),
  );
  return out;
}

/* ---------------------------------------------------------------- running it backwards */

function backwards(plan: Plan, key: Promise<KeyEvidence | null>): HTMLElement {
  const s = section('Running it backwards', 'st-back');
  const how = 'Here it is on a small copy of Bitcoin’s curve: the same equation over a small prime. Your browser simulates the quantum computer, exactly and step by step. It opens on Bitcoin’s own 256-bit curve, where it cannot run. Pick 3 to 9 bits, make a wallet, and ask for its private key: Shor’s algorithm gets it from the public key alone.';
  const t = plan.totals;
  const lead =
    t.exposedSats > 0
      ? `This is the attack your exposed ${btc(t.exposedSats)} faces: its public key, shown above, is the only input it needs.`
      : t.hiddenSats > 0 && plan.newSeed
        ? 'Only a hash of each key is on chain, but anyone holding this xpub already has every public key. For them, this is the attack.'
        : t.hiddenSats > 0
          ? 'This attack cannot start on your coins: only a hash of each key is on chain, and Shor’s algorithm does not reverse hashes. It applies the moment you spend, when the transaction reveals the public key.'
          : t.exposedEmpty > 0
            ? 'This wallet holds nothing now, but some of its keys are public. Anything sent to those addresses would face this attack from the start.'
            : 'This wallet holds nothing now, so there is nothing to attack. This is what a public key on chain would face.';
  s.append(p(`${lead} ${how}`, 'wp-intro'), shorLab({ key }));
  return s;
}

/* ---------------------------------------------------------------- why yours is still safe */

const YEAR = 365.25 * 24 * 3600;

function safe(plan: Plan): HTMLElement {
  const s = section('Why yours is still safe for now', 'st-safe');
  const hashed = plan.totals.exposedSats === 0 && plan.totals.hiddenSats > 0 && !plan.newSeed;
  s.append(
    p(
      `The method above works for any key size. Drag it up to Bitcoin’s 256 bits and watch every cost grow.${hashed ? ' Your coins have a second layer on top: the hash in front of each key, which would take Grover’s algorithm about 2⁸⁰ steps to reverse.' : ''}`,
      'wp-intro',
    ),
  );

  const box = el('div', 'ks');
  const id = 'ks-bits';
  const top = el('div', 'ks-top');
  const lbl = el('label', 'ks-l');
  lbl.htmlFor = id;
  const bitsOut = el('b', 'ks-b');
  lbl.append('Key size ', bitsOut, ' bits');
  const jump = el('div', 'ks-jump');
  const range = el('input');
  range.type = 'range';
  range.id = id;
  range.min = '3';
  range.max = '256';
  const go = (b: number) => {
    range.value = String(b);
    set(false);
  };
  for (const [b, name] of [[7, 'Playground'], [256, 'Bitcoin']] as const) {
    const btn = el('button', 'ghost small', `${name}, ${b}`);
    btn.type = 'button';
    btn.addEventListener('click', () => go(b));
    jump.append(btn);
  }
  top.append(lbl, jump);

  const card = el('dl', 'ks-card');
  const cell = (k: string) => {
    const d = el('div');
    const dd = el('dd');
    d.append(el('dt', '', k), dd);
    card.append(d);
    return dd;
  };
  const cKeys = cell('Possible keys, about 2ᵇ');
  const cRho = cell('Classical steps, Pollard’s rho');
  const cYears = cell('Time at 10¹⁸ steps a second');
  const cQubits = cell('Logical qubits, Shor');
  const cMem = cell('Memory to simulate it, like the playground');
  const note = el('p', 'ks-note');

  const set = (quick: boolean) => {
    const b = Number(range.value);
    bitsOut.textContent = String(b);
    const keys = 2 ** b;
    const rho = Math.sqrt((Math.PI * keys) / 4);
    const secs = rho / 1e18;
    roll(cKeys, keys < 1e6 ? fmt(Math.round(keys)) : sci(keys), { quick });
    roll(cRho, rho < 1e6 ? fmt(Math.ceil(rho)) : sci(rho), { quick });
    roll(cYears, secs < 1 ? 'under a second' : secs < YEAR ? 'under a year' : `${sci(secs / YEAR)} years`, { quick });
    roll(cQubits, fmt(roettelerQubits(b)), { quick });
    roll(cMem, bytes(2 ** (2 * b) * 16), { quick });
    range.setAttribute('aria-valuetext', `${b} bits`);
    note.textContent =
      b <= 9
        ? 'Small enough to solve live: the playground above does it.'
        : b <= 64
          ? 'A laptop could find this key with Pollard’s rho.'
          : b >= 256
            ? 'Bitcoin. No computer can search this, and no quantum computer of the size above exists.'
            : secs < YEAR
              ? 'Too much for a laptop, within reach of the largest classical machines.'
              : secs / YEAR < 13.8e9
                ? 'Out of reach for any classical computer.'
                : 'Classically, longer than the age of the universe.';
  };
  range.addEventListener('input', () => set(true));
  range.value = '7';
  set(false);
  box.append(top, range, card, note);

  const c = classicalYears();
  s.append(
    box,
    math(
      [
        ['Possible private keys', mix(tex(`n \\approx ${texSci(Number(N), 4)}`, sci(Number(N), 4)))],
        ['Classical, Pollard’s rho', mix(tex(`\\sqrt{\\pi n / 4} \\approx ${texSci(c.ops)}`, `√(πn/4) ≈ ${sci(c.ops)}`), ' steps')],
        ['Quantum, Shor’s algorithm', mix(tex(`9b + 2\\lceil \\log_2 b \\rceil + 10 = ${roettelerQubits().toLocaleString('en-US').replace(',', '{,}')}`, `9b + 2⌈log₂b⌉ + 10 = ${fmt(roettelerQubits())}`), ' logical qubits, b = 256')],
        ['Simulating it classically', mix(tex('2^{2b} \\times 16 \\text{ bytes}', '2²ᵇ × 16 bytes'), ': one complex amplitude per pair, as in the playground')],
      ],
      [link(SEC2, 'SEC 2'), cite(SOURCES.vow), cite(SOURCES.roetteler)],
      'Bitcoin’s numbers',
    ),
  );
  return s;
}

function bytes(v: number): string {
  if (v > 1e80) return `${sci(v)} bytes, more than the atoms in the observable universe`;
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return v >= 1000 ? `${sci(v)} ${units[i]}` : `${v < 10 && i ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/* ---------------------------------------------------------------- what's missing */

function missing(): HTMLElement {
  const s = section('What’s missing', 'st-missing');
  s.append(
    p('A quantum computer big enough to run those steps on a 256-bit key, with its errors corrected for the whole run. Here is how far today’s machines are from that.', 'wp-intro'),
    qubitGap(),
  );
  return s;
}

/**
 * One comparison on one straight scale: among the most error-corrected qubits anyone has run so far, against the
 * published estimates of what breaking one Bitcoin key needs. The space between them is what's missing.
 */
const BUILT = 70;
const NEED_LOW = 1200;
const NEED_HIGH = roettelerQubits();

function qubitGap(): HTMLElement {
  const box = el('figure', 'qg');
  const pct = (n: number) => `${((n / NEED_HIGH) * 100).toFixed(2)}%`;

  // The two numbers that matter, side by side.
  const head = el('div', 'qg-head');
  // A range is two rolled numbers with a small "to" between; the figure shrinks to stay on one line.
  const stat = (cls: string, label: string, values: string[], sub: string) => {
    const d = el('div', `qg-stat ${cls}`);
    const v = el('b', 'qg-v');
    v.style.setProperty('--chars', String(values.join('').length + (values.length - 1) * 1.6));
    values.forEach((x, i) => {
      if (i) v.append(el('span', 'qg-to', 'to'));
      v.append(roll(el('span', ''), x));
    });
    d.append(el('span', 'qg-k', label), v, el('span', 'qg-sub', sub));
    head.append(d);
  };
  stat('is-built', 'Run so far', [fmt(BUILT)], 'error-corrected qubits, among the largest runs reported, July 2026');
  stat('is-need', 'Needed for one key', [fmt(NEED_LOW), fmt(NEED_HIGH)], 'error-corrected qubits, by the published estimates');
  stat('is-gap', 'Scale-up needed', [`${Math.round(NEED_LOW / BUILT)}×`, `${Math.round(NEED_HIGH / BUILT)}×`], 'the qubits of that run');

  // The scale: 0 to the highest estimate, drawn to size.
  const scale = el('div', 'qg-scale');
  scale.setAttribute('role', 'img');
  scale.setAttribute('aria-label', `On a scale to ${fmt(NEED_HIGH)}: ${BUILT} run so far, ${fmt(NEED_LOW)} to ${fmt(NEED_HIGH)} needed.`);
  const track = el('div', 'qg-track');
  const built = el('i', 'qg-built');
  built.style.width = pct(BUILT);
  const need = el('i', 'qg-need');
  need.style.left = pct(NEED_LOW);
  need.style.width = `calc(100% - ${pct(NEED_LOW)})`;
  const gap = el('i', 'qg-miss');
  gap.style.left = pct(BUILT);
  gap.style.width = pct(NEED_LOW - BUILT);
  track.append(gap, need, built);
  const marks = el('div', 'qg-marks');
  const mark = (n: number, text: string, cls: string) => {
    const m = el('span', `qg-mark ${cls}`, text);
    m.style.left = pct(n);
    marks.append(m);
  };
  mark(BUILT, `${BUILT} run`, 'is-built');
  mark(NEED_LOW, `${fmt(NEED_LOW)} needed`, 'is-need');
  marks.lastElementChild?.append(el('span', 'qg-wide', ', newest estimate'));
  mark(NEED_HIGH, fmt(NEED_HIGH), 'is-end');
  const top = el('div', 'qg-top');
  const missLbl = el('span', 'qg-miss-l', 'missing');
  missLbl.style.left = pct((BUILT + NEED_LOW) / 2);
  top.append(missLbl);
  scale.append(top, track, marks);

  const notes = el('ul', 'qg-notes');
  const li = (...parts: (string | Node)[]) => {
    const l = el('li');
    l.append(...parts);
    notes.append(l);
  };
  li('An error-corrected qubit, also called a logical qubit, is built from many raw ones so it can run for a long time without mistakes. Chips quoted with hundreds or thousands of raw qubits are not the same thing.');
  li(`The newest estimate puts the raw qubits for one key at under 500,000. The run needs millions of steps in a row without a fault.`);
  li('The playground above needed none of this: at that size, an ordinary computer can simulate the whole run.');
  const src = el('p', 'qg-src', 'Sources: ');
  [SOURCES.ibm, SOURCES.google, SOURCES.roetteler, SOURCES.litinski].forEach((x, i) => src.append(...(i ? [', ', cite(x)] : [cite(x)])));
  box.append(quantumFigure(BUILT, NEED_LOW, NEED_HIGH), head, scale, notes, src);
  return box;
}

/* ---------------------------------------------------------------- if that machine existed */

function ifExisted(plan: Plan): HTMLElement {
  const s = section('If that machine existed', 'st-if');
  const exposed = plan.exposed.length > 0;
  const groups = exposed ? plan.exposed : plan.hidden;
  const sweep = moveCost(groups.length ? groups : [], plan.fees.normal).combined;
  const coins = groups.reduce((a, g) => a + g.coins, 0);
  const value = exposed ? plan.totals.exposedSats : plan.totals.hiddenSats;
  const viz = attackFigure(exposed, btc(plan.totals.sats));

  const text = el('div', 'st-text');
  const step = (n: string, title: string, ...body: string[]) => {
    const d = el('div', 'st-step');
    d.append(el('span', 'st-step-n', n), el('h3', '', title), ...body.map((b) => p(b)));
    text.append(d);
  };
  step(
    '01',
    'Sign one transaction',
    value
      ? `With k, the attacker signs a single transaction taking ${fmt(coins)} ${coins === 1 ? 'coin' : 'coins'} worth ${btc(value)}: about ${fmt(sweep.vb)} vB, or ${sats(sweep.sats)} at today’s ${plan.fees.normal} sat/vB.${sweep.vb > MAX_TX_VB ? ` That is over the 100,000 vB relay limit, so it would take at least ${fmt(Math.ceil(sweep.vb / MAX_TX_VB))} transactions.` : ''}`
      : 'With k, the attacker would sign a transaction like any wallet does. This wallet holds nothing right now, so there is nothing to take.',
    'The signature is valid because it is made with the real key. Nothing in it marks it as stolen.',
  );
  step(
    '02',
    'Get it into a block',
    'A block comes about every 10 minutes on average. Once the transaction is in one, the coins have moved, and Bitcoin has no way to reverse it.',
    exposed
      ? 'For coins behind a visible key there is no deadline: the key will be there whenever a machine is ready. Moving them to a fresh native SegWit address hides the key again. That is the next section.'
      : 'For hidden coins the only opening is a spend: the key shows while the transaction waits for a block. Spending in one go, with a fee that confirms quickly, keeps that window short.',
  );

  const split = el('div', 'st-split');
  const fig = el('div', 'st-fig');
  fig.append(viz.el);
  split.append(text, fig);
  s.append(split);

  // Shor's step, then the signature, then the block, as the section comes into view.
  let t = 0;
  onScreen(viz.el, () => {
    viz.el.classList.add('is-on');
    viz.set(2);
    t = window.setTimeout(() => viz.set(3), 1600);
    t = window.setTimeout(() => viz.set(4), 3600);
  });
  matchMedia('print').addEventListener('change', (e) => e.matches && (clearTimeout(t), viz.el.classList.add('is-on'), viz.set(4)));
  return s;
}

/* ---------------------------------------------------------------- shared */

function onScreen(node: Element, fn: () => void): void {
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      fn();
    },
    { threshold: 0.3 },
  );
  io.observe(node);
}

/** A small table of figures, with the sources they come from. */
function math(rows: [string | Node, string | Node][], sources: Node[], caption?: string): HTMLElement {
  const box = el('div', 'rv-math');
  if (caption) box.append(el('p', 'rv-math-cap', caption));
  const dl = el('dl');
  for (const [k, v] of rows) {
    const d = el('div');
    const dt = el('dt');
    const dd = el('dd');
    dt.append(k);
    dd.append(v);
    d.append(dt, dd);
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

function mix(...parts: (string | Node)[]): HTMLSpanElement {
  const sp = el('span');
  sp.append(...parts);
  return sp;
}

function texSci(v: number, digits = 2): string {
  const [m, e] = v.toExponential(digits - 1).split('e');
  return `${m} \\times 10^{${Number(e)}}`;
}

/* ---------------------------------------------------------------- the map */

/**
 * A rail down the left edge with one mark per section: it fills as the reader scrolls, sections already
 * passed stay lit, and a click goes to that section.
 */
export function mapRail(sections: HTMLElement[]): HTMLElement {
  const nav = el('nav', 'rv-map');
  nav.setAttribute('aria-label', 'Sections of the report');
  const fill = el('i', 'rv-map-fill');
  const ol = el('ol');
  const items = sections.map((sec) => {
    const title = sec.querySelector('h2')?.textContent ?? '';
    const li = el('li');
    const b = el('button', '');
    b.type = 'button';
    b.append(el('span', 'rv-map-dot'), el('span', 'rv-map-t', title));
    b.setAttribute('aria-label', title);
    b.addEventListener('click', () => sec.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
    li.append(b);
    ol.append(li);
    return li;
  });
  nav.append(fill, ol);

  let raf = 0;
  let seen = false;
  const queue = () => (raf ||= requestAnimationFrame(sync));
  const sync = () => {
    raf = 0;
    if (!nav.isConnected) {
      if (seen) {
        removeEventListener('scroll', queue);
        removeEventListener('resize', queue);
      }
      return;
    }
    seen = true;
    const line = innerHeight * 0.4;
    let on = -1;
    sections.forEach((sec, i) => sec.getBoundingClientRect().top < line && (on = i));
    items.forEach((li, i) => {
      li.classList.toggle('is-done', i < on);
      li.classList.toggle('is-on', i === on);
    });
    // The fill reaches the current mark, plus how far through that section the reader is.
    const cur = sections[on];
    let frac = 0;
    if (cur) {
      const r = cur.getBoundingClientRect();
      frac = Math.min(1, Math.max(0, (line - r.top) / Math.max(1, r.height)));
    }
    const n = Math.max(1, sections.length - 1);
    nav.style.setProperty('--p', String(on < 0 ? 0 : Math.min(1, (on + frac) / n)));
  };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  queue();
  return nav;
}
