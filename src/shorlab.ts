/**
 * The playground: Shor's algorithm, simulated exactly, run backwards from a public key, on a small copy of Bitcoin's curve.
 * The visitor makes a wallet the real way (a random k, then P = kG, then k is thrown away) or picks any public
 * key on the curve, then asks for the private key. The worked solution fills in line by line while the register
 * grid follows it. Every number on screen comes from the exact simulation in shor.ts, which only sees P.
 */
import { roll, tex } from './fx';
import { add, doubleAndAdd, euclid, mul, points, solveShor, show, TOY_CURVES, type ShorRun } from './shor';
import { secp256k1 } from '@noble/curves/secp256k1';
import { roettelerQubits, type KeyEvidence } from './attack';

type Pt = ReturnType<typeof points>[number];
type RGB = [number, number, number];

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const CYAN: RGB = [0, 229, 255];
const MAGENTA: RGB = [255, 46, 99];
const AMBER: RGB = [255, 210, 63];
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ramp = (i: number, n: number): RGB => {
  const t = i / Math.max(1, n - 1);
  return t < 0.5 ? mixRGB(CYAN, MAGENTA, t * 2) : mixRGB(MAGENTA, AMBER, (t - 0.5) * 2);
};
const fmt = (n: number) => n.toLocaleString('en-US');
const LINE_MS = 1000;

interface Line {
  /** Which picture of the registers goes with this line. */
  grid: number;
  name: string;
  eq: (r: ShorRun) => [string, string];
  note: (r: ShorRun) => string;
}

const LINES: Line[] = [
  {
    grid: 0,
    name: 'Every pair at once',
    eq: (r) => [`\\lvert\\psi\\rangle = \\tfrac{1}{${r.r}} \\textstyle\\sum_{a,b=0}^{${r.r - 1}} \\lvert a\\rangle \\lvert b\\rangle`, `|ψ⟩ = (1/${r.r}) Σ |a⟩|b⟩`],
    note: (r) => `A quantum computer would hold all ${fmt(r.amplitudes)} pairs (a, b) at once in ${r.exponentQubits} qubits. This browser simulates that by storing one amplitude per pair. Each square on the grid is one pair.`,
  },
  {
    grid: 1,
    name: 'Compute from P alone',
    eq: (r) => [`f(a,b) = aG + bP,\\quad f(${r.a0},${r.b0}) = ${show(r.collapsed)}`, `f(${r.a0},${r.b0}) = ${r.a0}G + ${r.b0}P = ${show(r.collapsed)}`],
    note: (r) => `Point additions only; k is never used. Colour shows which of the ${r.r} points each pair gives.`,
  },
  {
    grid: 2,
    name: 'Measure f',
    eq: (r) => [`f = ${show(r.collapsed)} \\;\\Rightarrow\\; a + b\\,k \\equiv c \\pmod{${r.r}}`, `f = ${show(r.collapsed)} ⇒ a + b·k ≡ c (mod ${r.r})`],
    note: (r) => `${r.line.length} pairs are left, on one line. Its slope is set by k, but no single pair shows it.`,
  },
  {
    grid: 3,
    name: 'Fourier transform',
    eq: (r) => [`\\text{only } v \\equiv k\\,u \\pmod{${r.r}} \\text{ survive}`, `only v ≡ k·u (mod ${r.r}) survive`],
    note: (r) => `Interference cancels everything else: ${r.support.length} of ${fmt(r.amplitudes)} outcomes are left.`,
  },
  {
    grid: 4,
    name: 'Measure',
    eq: (r) => [`(u, v) = (${r.measured[0]}, ${r.measured[1]})`, `(u, v) = (${r.measured[0]}, ${r.measured[1]})`],
    note: (r) => (r.tries > 1 ? `Took ${r.tries} runs: u = 0 says nothing, so the run is repeated.` : 'One run was enough.'),
  },
  {
    grid: 4,
    name: 'Invert u',
    eq: (r) => {
      const e = euclid(r.measured[0], r.r);
      return [`u^{-1} \\equiv ${e.inverse} \\pmod{${r.r}},\\quad ${r.measured[0]} \\cdot ${e.inverse} \\bmod ${r.r} = 1`, `u⁻¹ ≡ ${e.inverse} (mod ${r.r})`];
    },
    note: (r) =>
      `Euclid: ${euclid(r.measured[0], r.r)
        .steps.map(([a, q, b, m]) => `${a} = ${q}·${b} + ${m}`)
        .join(', ')}.`,
  },
  {
    grid: 4,
    name: 'Read k',
    eq: (r) => {
      const i = euclid(r.measured[0], r.r).inverse;
      return [`k \\equiv v \\cdot u^{-1} = ${r.measured[1]} \\cdot ${i} \\bmod ${r.r} = ${r.recovered}`, `k = ${r.measured[1]}·${i} mod ${r.r} = ${r.recovered}`];
    },
    note: () => 'One multiplication, modulo the number of points.',
  },
  {
    grid: 4,
    name: 'Check',
    eq: (r) => [`${r.recovered}\\,G = ${show(mul(r.recovered, r.G, r.p))} ${r.ok ? '= P' : '\\neq P'}`, `${r.recovered}·G = ${show(mul(r.recovered, r.G, r.p))}${r.ok ? ' = P' : ''}`],
    note: (r) => {
      const d = doubleAndAdd(r.recovered);
      return `Forward again, by double-and-add: ${r.recovered} is ${d.bits} in binary, so ${d.doublings} ${d.doublings === 1 ? 'doubling' : 'doublings'} and ${d.additions} ${d.additions === 1 ? 'addition' : 'additions'}.`;
    },
  },
];

const NS = 'http://www.w3.org/2000/svg';

/**
 * The lab opens on the 7-bit curve. Its 256-bit option is Bitcoin's own curve, with the scanned public key
 * when there is one; solving is switched off there, and the toy sizes run the real steps.
 */
export function shorLab(opts: { key?: Promise<KeyEvidence | null> } = {}): HTMLElement {
  let big = false;
  let yours: KeyEvidence | null = null;
  let curve: (typeof TOY_CURVES)[number] = TOY_CURVES[2]!;
  let all: Pt[] = [];
  let order: NonNullable<Pt>[] = [];
  let P: Pt = null;
  let thrown: number | undefined;
  let run: ShorRun | undefined;
  let shown = -1;
  let timer = 0;

  const fig = document.createElement('figure');
  fig.className = 'lab';
  fig.setAttribute('aria-label', 'Shor’s algorithm, simulated in this browser on a small curve');

  /* ---------------- setup: the curve, the wallet, the public key */
  const sizes = div('lab-sizes');
  sizes.setAttribute('role', 'radiogroup');
  sizes.setAttribute('aria-label', 'Key size');
  const sizeBtns = TOY_CURVES.map((c, i) => {
    const b = button('lab-size', '');
    b.setAttribute('role', 'radio');
    b.append(h('b', `${c.bits}-bit`), h('span', `${c.r - 1} keys`));
    b.addEventListener('click', () => pickCurve(i));
    sizes.append(b);
    return b;
  });
  const bigBtn = button('lab-size is-big', '');
  bigBtn.setAttribute('role', 'radio');
  bigBtn.append(h('b', '256-bit'), h('span', 'Bitcoin'));
  bigBtn.addEventListener('click', () => pickBig());
  sizes.append(bigBtn);
  const curveLine = h('p', '');
  curveLine.className = 'lab-curve';

  const make = button('lab-make', 'Make a wallet');
  const makeLabel = () => (make.textContent = `Make a ${big ? 256 : curve.bits}-bit wallet`);
  make.addEventListener('click', () => makeWallet());

  const keys = document.createElement('dl');
  keys.className = 'lab-keys';
  const kRow = div('lab-krow is-k');
  const kVal = h('dd', '');
  kRow.append(h('dt', 'Private key k'), kVal);
  const pRow = div('lab-krow is-p');
  const pVal = h('dd', '');
  const pkLbl = h('dt', 'Public key P, as a point');
  pRow.append(pkLbl, pVal);
  // The same key the way a wallet writes it: 02 or 03 for even or odd y, then x in hex.
  const wRow = div('lab-krow is-w');
  const wVal = h('dd', '');
  wRow.append(h('dt', 'Public key, as a wallet writes it'), wVal);
  const wNote = h('p', '');
  wNote.className = 'lab-wnote';
  keys.append(kRow, pRow, wRow, wNote);

  // Every public key on the curve, ordered by x so the slider's position says nothing about k.
  const field = div('lab-field');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('role', 'img');
  const dots = document.createElementNS(NS, 'g');
  const gMark = document.createElementNS(NS, 'g');
  const pMark = document.createElementNS(NS, 'g');
  const trail = document.createElementNS(NS, 'g');
  svg.append(dots, trail, gMark, pMark);
  const sliderId = `lab-pk-${Math.random().toString(36).slice(2, 7)}`;
  const sLbl = document.createElement('label');
  sLbl.htmlFor = sliderId;
  sLbl.textContent = 'Or slide through every public key on the curve';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.id = sliderId;
  slider.min = '0';
  const huge = div('lab-huge');
  huge.append(h('b', '1.16 × 10⁷⁷'), h('span', 'points on Bitcoin’s curve. Too many to draw: the 9-bit curve has 313.'));
  field.append(svg, huge, sLbl, slider);

  const solve = button('lab-go', 'Solve for the private key');
  solve.addEventListener('click', () => start());
  const skip = button('lab-skip', 'Skip');
  skip.setAttribute('aria-label', 'Show every step now');
  skip.addEventListener('click', () => finish());

  const actions = div('lab-actions');
  actions.append(solve);
  const warn = div('lab-warn');
  warn.setAttribute('role', 'note');
  warn.append(
    h('b', 'Not possible at 256 bits'),
    h('p', `The same 8 steps need about ${fmt(roettelerQubits())} error-corrected qubits, and the newest estimate is still about 1,200. Among the largest runs so far: 70. Simulating it in a browser would take about 10¹⁵⁴ amplitudes, more bytes than there are atoms in the observable universe.`),
    h('p', 'Pick 3 to 9 bits above to watch the same steps solve a small key.'),
  );

  /* ---------------- the solution: register grid and worked lines */
  const plot = div('lab-plot');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'The two registers, one square per pair');
  const xLbl = div('lab-ax lab-ax-x');
  const yLbl = div('lab-ax lab-ax-y');
  plot.append(canvas, xLbl, yLbl);
  const work = document.createElement('ol');
  work.className = 'lab-work';
  work.setAttribute('aria-live', 'polite');
  const wait = h('li', 'Press Solve. The steps appear here as they are computed.');
  wait.className = 'lab-wait';
  const result = div('lab-result');
  const kBig = h('p', '');
  kBig.className = 'lab-k-big';
  const kNote = h('p', '');
  kNote.className = 'lab-k-note';
  result.append(kBig, kNote);
  // Where the run is: the step being worked, a bar, and a way to skip ahead. Stays in view while lines arrive.
  const status = div('lab-status');
  const statusText = h('p', '');
  statusText.setAttribute('aria-live', 'polite');
  // One segment per step: filled once done, lit while being worked.
  const bar = div('lab-bar');
  const segs = LINES.map(() => {
    const i = document.createElement('i');
    bar.append(i);
    return i;
  });
  status.append(statusText, skip, bar);
  // One stage for both pictures, pinned beside the steps: the curve while making a wallet and checking the
  // answer, the registers while solving. The reader can switch it by hand.
  const tabs = div('lab-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Picture');
  const tabBtns = (['curve', 'grid'] as const).map((v) => {
    const b = button('lab-tab', v === 'curve' ? 'The curve' : 'The registers');
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => view(v));
    tabs.append(b);
    return [v, b] as const;
  });
  const views = div('lab-views');
  views.append(field, plot);
  const stage = div('lab-stage');
  stage.append(status, tabs, views);
  function view(v: 'curve' | 'grid'): void {
    if (big) v = 'curve';
    fig.dataset.view = v;
    for (const [k, b] of tabBtns) {
      b.classList.toggle('is-on', k === v);
      b.setAttribute('aria-selected', String(k === v));
    }
    field.inert = v !== 'curve';
    plot.inert = v !== 'grid';
  }
  const side = div('lab-side');
  side.append(sizes, curveLine, make, keys, actions, warn, work, result);
  const body = div('lab-body');
  body.append(stage, side);
  view('curve');

  const honest = h('p', '');
  honest.className = 'lab-honest';

  // A banner, so nobody mistakes the playground for part of their own scan.
  const banner = div('lab-banner');
  const tag = document.createElement('span');
  tag.className = 'lab-tag';
  tag.textContent = 'Playground';
  const edu = document.createElement('span');
  edu.className = 'lab-tag is-edu';
  edu.textContent = 'For education only';
  const say = document.createElement('p');
  say.textContent = 'Shor’s algorithm, simulated in your browser on small curves. It shows how the attack works, so you can check your exposure and move coins in good time. It only uses public keys and cannot recover a real Bitcoin key.';
  banner.append(tag, edu, say);
  fig.append(banner, body, honest);

  /* ---------------- the curve */
  function pickCurve(i: number): void {
    curve = TOY_CURVES[i]!;
    big = false;
    fig.classList.remove('is-big');
    bigBtn.classList.remove('is-on');
    bigBtn.setAttribute('aria-checked', 'false');
    tabBtns[1]![1].disabled = false;
    pkLbl.textContent = 'Public key P, as a point';
    makeLabel();
    all = points(curve.p);
    order = all.filter((q): q is NonNullable<Pt> => q !== null).sort((a, b) => a.x - b.x || a.y - b.y);
    sizeBtns.forEach((b, k) => {
      b.classList.toggle('is-on', k === i);
      b.setAttribute('aria-checked', String(k === i));
    });
    curveLine.replaceChildren(tex(`y^2 = x^3 + 7 \\pmod{${curve.p}}`, `y² = x³ + 7 (mod ${curve.p})`), ` has ${curve.r} points, so ${curve.r - 1} possible private keys.`);
    slider.max = String(order.length - 1);
    const rad = dotR();
    const pad = rad * 4;
    svg.setAttribute('viewBox', `${-pad} ${-pad} ${curve.p + 2 * pad} ${curve.p + 2 * pad}`);
    dots.replaceChildren(
      ...order.map((q) => {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', String(q.x + 0.5));
        c.setAttribute('cy', String(curve.p - q.y - 0.5));
        c.setAttribute('r', String(rad));
        c.setAttribute('class', 'lab-dot');
        return c;
      }),
    );
    gMark.replaceChildren(mark(all[0]!, 'lab-g', 'G'));
    honest.textContent = `With ${curve.r - 1} keys, a laptop could also just try them all. Bitcoin has about 1.16 × 10⁷⁷. The same steps on it need about ${fmt(roettelerQubits())} error-corrected qubits, and no machine that size exists.`;
    makeWallet(seen);
  }

  function pickBig(): void {
    big = true;
    fig.classList.add('is-big');
    sizeBtns.forEach((b) => {
      b.classList.remove('is-on');
      b.setAttribute('aria-checked', 'false');
    });
    bigBtn.classList.add('is-on');
    bigBtn.setAttribute('aria-checked', 'true');
    makeLabel();
    curveLine.replaceChildren(tex('y^2 = x^3 + 7 \\pmod{p}', 'y² = x³ + 7 (mod p)'), ', Bitcoin’s own curve: p and the number of keys are both about 1.16 × 10⁷⁷.');
    honest.textContent = 'This is the size that matters. The toy curves run the same steps; at 256 bits they need a machine that does not exist yet.';
    reset();
    if (yours) showBig(yours.x, yours.y, true);
    else makeWallet();
  }

  /** A 256-bit public key, shown the way the toy keys are. Solving stays off at this size. */
  function showBig(x: bigint, y: bigint, mine: boolean): void {
    cancelAnimationFrame(walkRaf);
    trail.replaceChildren();
    thrown = undefined;
    const xh = x.toString(16).padStart(64, '0');
    const yh = y.toString(16).padStart(64, '0');
    const pre = y % 2n === 0n ? '02' : '03';
    pkLbl.textContent = mine ? 'Your public key P, from the scan' : 'Public key P, as a point';
    pVal.textContent = `(${xh.slice(0, 6)}…${xh.slice(-4)}, ${yh.slice(0, 6)}…${yh.slice(-4)})`;
    const code = document.createElement('code');
    code.append(h('b', pre), xh);
    wVal.replaceChildren(code);
    if (mine) {
      kVal.replaceChildren(h('span', 'Unknown. Only the owner has it'));
      kRow.classList.add('is-gone');
    } else {
      kVal.replaceChildren(h('span', 'Made, used once, thrown away'));
      kRow.classList.remove('is-gone');
    }
    wNote.textContent = mine
      ? `The real public key from your scan. ${yours?.where ?? ''} Shor’s algorithm would start from exactly this.`.replace('  ', ' ')
      : `${pre} because y is ${y % 2n === 0n ? 'even' : 'odd'}, then x in 64 hex digits: a real Bitcoin key, made in this browser.`;
    reset();
  }

  const dotR = () => Math.max(0.6, curve.p / 90);

  function mark(Q: NonNullable<Pt>, cls: string, label: string): SVGGElement {
    const rad = dotR();
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', cls);
    const cx = Q.x + 0.5;
    const cy = curve.p - Q.y - 0.5;
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', String(cx));
    c.setAttribute('cy', String(cy));
    c.setAttribute('r', String(rad * 2.8));
    c.setAttribute('stroke-width', String(rad * 0.7));
    const t = document.createElementNS(NS, 'text');
    const right = cx < curve.p * 0.82;
    t.setAttribute('x', String(right ? cx + rad * 4 : cx - rad * 4));
    t.setAttribute('y', String(cy + rad * 1.8));
    t.setAttribute('text-anchor', right ? 'start' : 'end');
    t.setAttribute('font-size', String(curve.p / 12));
    t.textContent = label;
    g.append(c, t);
    return g;
  }

  /* ---------------- the wallet */
  function makeWallet(animate = true): void {
    if (big) {
      const sk = secp256k1.utils.randomPrivateKey();
      const Q = secp256k1.ProjectivePoint.fromPrivateKey(sk).toAffine();
      showBig(Q.x, Q.y, false);
      return;
    }
    const k = 1 + Math.floor(Math.random() * (curve.r - 1));
    setP(mul(k, all[0]!, curve.p));
    thrown = k;
    kVal.replaceChildren(h('span', 'Made, used once, thrown away'));
    if (animate) walk(k, 'is-make');
  }

  /*
   * P = k·G drawn on the field: G, 2G, 3G … each one point addition from the last, landing somewhere that
   * looks random. That scatter is why the walk cannot be run backwards by looking at it.
   */
  let walkRaf = 0;
  function walk(k: number, cls: string): void {
    cancelAnimationFrame(walkRaf);
    trail.replaceChildren();
    trail.setAttribute('class', `lab-trail ${cls}`);
    const G = all[0]!;
    const pts: NonNullable<Pt>[] = [G];
    let Q: Pt = G;
    for (let j = 2; j <= k; j++) {
      Q = add(Q, G, curve.p);
      if (Q) pts.push(Q);
    }
    const at = (q: NonNullable<Pt>) => [q.x + 0.5, curve.p - q.y - 0.5] as const;
    const rad = dotR();
    const head = document.createElementNS(NS, 'circle');
    head.setAttribute('class', 'lab-head');
    head.setAttribute('r', String(rad * 1.8));
    const segs = document.createElementNS(NS, 'g');
    trail.append(segs, head);
    fig.classList.add('is-walking');
    let drawn = 1;
    const line = (i: number) => {
      const [x1, y1] = at(pts[i - 1]!);
      const [x2, y2] = at(pts[i]!);
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', String(x1));
      l.setAttribute('y1', String(y1));
      l.setAttribute('x2', String(x2));
      l.setAttribute('y2', String(y2));
      l.setAttribute('stroke-width', String(rad * 0.45));
      segs.append(l);
    };
    const end = () => {
      head.remove();
      fig.classList.remove('is-walking');
    };
    if (calm() || pts.length < 2) {
      for (let i = 1; i < pts.length; i++) line(i);
      end();
      return;
    }
    const dur = Math.min(2400, 500 + pts.length * 70);
    const t0 = performance.now();
    const step = (t: number) => {
      const want = Math.min(pts.length, 1 + Math.floor(((t - t0) / dur) * (pts.length - 1)));
      while (drawn < want) line(drawn++);
      const [x, y] = at(pts[drawn - 1]!);
      head.setAttribute('cx', String(x));
      head.setAttribute('cy', String(y));
      if (drawn < pts.length) walkRaf = requestAnimationFrame(step);
      else end();
    };
    walkRaf = requestAnimationFrame(step);
  }

  function setP(Q: Pt): void {
    if (!Q) return;
    P = Q;
    thrown = undefined;
    kVal.replaceChildren(h('span', 'Unknown'));
    kRow.classList.add('is-gone');
    cancelAnimationFrame(walkRaf);
    trail.replaceChildren();
    fig.classList.remove('is-walking');
    roll(pVal, show(Q), { quick: true });
    const pre = Q.y % 2 === 0 ? '02' : '03';
    const x = hex(Q.x, curve.p);
    const code = document.createElement('code');
    code.append(h('b', pre), x);
    wVal.replaceChildren(code);
    wNote.textContent = `${pre} because y = ${Q.y} is ${Q.y % 2 ? 'odd' : 'even'}, then x = ${Q.x} in hex. A real Bitcoin key is written the same way, 02 or 03 and then 64 hex digits, like the one under How a wallet is made.`;
    const idx = order.findIndex((q) => q.x === Q.x && q.y === Q.y);
    slider.value = String(idx);
    slider.setAttribute('aria-valuetext', `P = ${show(Q)}`);
    pMark.replaceChildren(mark(Q, 'lab-p', 'P'));
    svg.setAttribute('aria-label', `${order.length} public keys on the curve, with P = ${show(Q)} marked.`);
    reset();
  }
  slider.addEventListener('input', () => setP(order[Number(slider.value)]!));

  /* ---------------- solving */
  function reset(): void {
    clearTimeout(timer);
    view('curve');
    run = undefined;
    shown = -1;
    work.replaceChildren(wait);
    setStatus(-2);
    result.classList.remove('is-on');
    fig.classList.remove('is-solving', 'is-solved');
    solve.disabled = big;
    solve.textContent = 'Solve for the private key';
    tabBtns[1]![1].disabled = big;
    skip.hidden = true;
    xLbl.textContent = 'a';
    yLbl.textContent = 'b';
    grid(-1);
  }

  let following = false;
  function stopFollowing(): void {
    following = false;
    for (const ev of ['wheel', 'touchmove', 'keydown'] as const) removeEventListener(ev, stopFollowing);
  }

  /** -2 idle, -1 computing, 0…7 the line just written, 8 done. */
  function setStatus(i: number): void {
    const n = LINES.length;
    status.classList.toggle('is-idle', i === -2);
    status.classList.toggle('is-blocked', i === -2 && big);
    status.classList.toggle('is-done', i >= n);
    const count = (k: number) => h('b', `${String(k).padStart(2, '0')}/${String(n).padStart(2, '0')}`);
    statusText.replaceChildren(
      ...(i === -2
        ? [count(0), big ? 'Too large to run' : `${n} steps, from P alone`]
        : i === -1
          ? [count(0), `Computing ${fmt(curve.r * curve.r)} amplitudes`]
          : i >= n
            ? [count(n), 'Solved. Private key below']
            : [count(i + 1), LINES[i]!.name]),
    );
    segs.forEach((g, k) => {
      g.classList.toggle('is-done', k < i || i >= n);
      g.classList.toggle('is-now', k === Math.max(0, i) && i >= -1 && i < n);
    });
  }

  const compute = (): ShorRun => (run ??= solveShor(P, curve.p));

  function start(): void {
    const keep = thrown;
    reset();
    thrown = keep;
    fig.classList.add('is-solving');
    solve.disabled = true;
    skip.hidden = false;
    work.replaceChildren();
    setStatus(-1);
    // Take the reader to the solution, and keep the newest line in view until they scroll themselves.
    following = true;
    for (const ev of ['wheel', 'touchmove', 'keydown'] as const) addEventListener(ev, stopFollowing, { passive: true, once: true });
    view('grid');
    work.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    // Give the button a frame to show it was pressed before the simulation runs.
    timer = window.setTimeout(() => {
      compute();
      next();
    }, 40);
  }

  function next(): void {
    shown++;
    addLine(shown);
    if (shown < LINES.length - 1) timer = window.setTimeout(next, calm() ? 250 : LINE_MS);
    else done();
  }

  function addLine(i: number): void {
    const r = run!;
    const l = LINES[i]!;
    const li = document.createElement('li');
    li.className = 'lab-line';
    const [src, plain] = l.eq(r);
    const eq = div('lab-eq');
    eq.append(tex(src, plain));
    li.append(h('span', String(i + 1).padStart(2, '0')), h('b', l.name), eq, h('p', l.note(r)));
    work.append(li);
    setStatus(i);
    if (following && i > 0) li.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
    work.querySelectorAll('.lab-line').forEach((n, k) => n.classList.toggle('is-now', k === i));
    if (l.grid >= 3) {
      xLbl.textContent = 'u';
      yLbl.textContent = 'v';
    }
    grid(l.grid);
  }

  function finish(): void {
    clearTimeout(timer);
    if (shown < 0) work.replaceChildren();
    compute();
    while (shown < LINES.length - 1) addLine(++shown);
    done();
  }

  function done(): void {
    const r = run!;
    clearTimeout(timer);
    skip.hidden = true;
    solve.disabled = false;
    solve.textContent = 'Solve again';
    fig.classList.remove('is-solving');
    fig.classList.add('is-solved');
    work.querySelectorAll('.lab-line').forEach((n) => n.classList.remove('is-now'));
    result.classList.add('is-on');
    setStatus(LINES.length);
    if (following) result.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
    stopFollowing();
    roll(kBig, `k = ${r.recovered}`, { quick: true, now: true });
    kVal.replaceChildren(h('b', String(r.recovered)), h('span', ` = 0x${hex(r.recovered, curve.r)} in hex`));
    kRow.classList.remove('is-gone');
    // The last step, checked on the curve: k·G walked out until it lands on P.
    view('curve');
    walk(r.recovered, 'is-check');
    kNote.textContent =
      thrown !== undefined
        ? r.recovered === thrown
          ? `The wallet threw away k = ${thrown}. Same number, found from P alone.`
          : `The wallet threw away k = ${thrown}.`
        : `${r.recovered}·G = P, so this is the private key of the point you picked.`;
  }

  /* ---------------- the register grid: every cell eases toward its target colour and brightness */
  let n = 0;
  let cur = { a: new Float32Array(0), c: new Float32Array(0) };
  let tgt = { a: new Float32Array(0), c: new Float32Array(0) };
  let ring = 0;
  let ringTgt = 0;
  let raf = 0;
  let last = 0;

  function grid(stage: number): void {
    if (curve.r !== n) {
      n = curve.r;
      cur = { a: new Float32Array(n * n), c: new Float32Array(n * n * 3) };
      tgt = { a: new Float32Array(n * n), c: new Float32Array(n * n * 3) };
    }
    const r = run;
    const max = r ? r.probs.reduce((m, x) => Math.max(m, x), 0) || 1 : 1;
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        const k = a * n + b;
        let col: RGB = CYAN;
        let al = 0;
        if (stage === 0) al = 0.34;
        else if (r && stage === 1) {
          col = ramp(r.oracle[k]!, n);
          al = 0.85;
        } else if (r && stage === 2) {
          col = ramp(r.collapsedIndex, n);
          al = r.oracle[k] === r.collapsedIndex ? 1 : 0.05;
        } else if (r && stage >= 3) {
          col = MAGENTA;
          al = r.probs[k]! / max > 1e-6 ? (stage === 4 && n <= 80 ? 0.5 : 1) : 0;
          if (stage === 4 && a === r.measured[0] && b === r.measured[1]) {
            col = AMBER;
            al = 1;
          }
        }
        tgt.a[k] = al;
        tgt.c.set(col, k * 3);
      }
    ringTgt = stage === 4 ? 1 : 0;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(t: number): void {
    const dt = last ? Math.min(64, t - last) : 16;
    last = t;
    const f = calm() ? 1 : 1 - Math.exp(-dt / 140);
    let moving = false;
    for (let k = 0; k < cur.a.length; k++) {
      const d = tgt.a[k]! - cur.a[k]!;
      if (Math.abs(d) > 0.002) moving = true;
      cur.a[k] = cur.a[k]! + d * f;
    }
    for (let k = 0; k < cur.c.length; k++) {
      const d = tgt.c[k]! - cur.c[k]!;
      if (Math.abs(d) > 0.5) moving = true;
      cur.c[k] = cur.c[k]! + d * f;
    }
    const dr = ringTgt - ring;
    if (Math.abs(dr) > 0.002) moving = true;
    ring += dr * f;
    paint();
    raf = moving ? requestAnimationFrame(frame) : 0;
    if (!moving) last = 0;
  }

  // Large grids are drawn a pixel per cell and scaled up; small ones as separate squares.
  const off = document.createElement('canvas');
  function paint(): void {
    const css = canvas.clientWidth || 360;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const px = Math.round(css * dpr);
    if (canvas.width !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx || !n) return;
    ctx.clearRect(0, 0, px, px);
    const cell = px / n;
    if (cell >= 4) {
      const gap = Math.max(1, cell * 0.16);
      ctx.fillStyle = 'rgba(140,190,255,0.05)';
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) ctx.fillRect(a * cell + gap / 2, px - (b + 1) * cell + gap / 2, cell - gap, cell - gap);
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) {
          const k = a * n + b;
          const al = cur.a[k]!;
          if (al < 0.01) continue;
          ctx.fillStyle = `rgba(${cur.c[k * 3]! | 0},${cur.c[k * 3 + 1]! | 0},${cur.c[k * 3 + 2]! | 0},${al.toFixed(3)})`;
          ctx.fillRect(a * cell + gap / 2, px - (b + 1) * cell + gap / 2, cell - gap, cell - gap);
        }
    } else {
      off.width = n;
      off.height = n;
      const o = off.getContext('2d')!;
      const img = o.createImageData(n, n);
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) {
          const k = a * n + b;
          const i = ((n - 1 - b) * n + a) * 4;
          const lit = cur.a[k]! >= 0.03;
          img.data[i] = lit ? cur.c[k * 3]! : 140;
          img.data[i + 1] = lit ? cur.c[k * 3 + 1]! : 190;
          img.data[i + 2] = lit ? cur.c[k * 3 + 2]! : 255;
          img.data[i + 3] = Math.round((lit ? cur.a[k]! : 0.05) * 255);
        }
      o.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, px, px);
    }
    if (ring > 0.01 && run) {
      const [u, v] = run.measured;
      const cx = (u + 0.5) * cell;
      const cy = px - (v + 0.5) * cell;
      ctx.strokeStyle = `rgba(255,210,63,${ring.toFixed(3)})`;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(cell, 4 * dpr) * (1.8 + 2.2 * (1 - ring)), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  let seen = false;
  pickCurve(2);
  // The 7-bit curve is the default; the 256-bit option shows the scanned key when there is one.
  if (opts.key) {
    void opts.key.then((ev) => {
      yours = ev;
      if (ev && big) showBig(ev.x, ev.y, true);
    });
  }
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      seen = true;
      if (!big && thrown !== undefined) walk(thrown, 'is-make');
    },
    { threshold: 0.4 },
  );
  io.observe(field);
  new ResizeObserver(() => paint()).observe(canvas);
  // On paper, the whole solution.
  matchMedia('print').addEventListener('change', (e) => {
    if (!e.matches || fig.classList.contains('is-solved')) return;
    finish();
    cur = { a: tgt.a.slice(), c: tgt.c.slice() };
    ring = 1;
    paint();
  });
  return fig;
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  if (cls) d.className = cls;
  return d;
}
function h<K extends keyof HTMLElementTagNameMap>(tag: K, text: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}
function button(cls: string, text: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  return b;
}

/** A number in hex, padded to whole bytes for the largest value it can take, as keys are written. */
function hex(v: number, max: number): string {
  const digits = Math.max(2, Math.ceil(Math.ceil(Math.log2(max)) / 8) * 2);
  return v.toString(16).padStart(digits, '0');
}
