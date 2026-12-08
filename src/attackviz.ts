/**
 * The attack, drawn. One illustration that follows the reader through the four steps:
 *   0  the forward chain: k, then k·G hopping along the curve to P, then HASH160(P), then the coins
 *   1  the public key lights up where it sits on chain
 *   2  Shor's algorithm runs back from P to k, and the key's bits fill in one by one
 *   3  k signs a transaction that takes the coins
 *   4  the transaction lands in a block
 * The curve is y² = x³ + 7 over the real numbers, the shape of Bitcoin's equation; the hops are schematic.
 * Every change is a transition on stroke, opacity or fill, driven by the step the reader is on.
 */

const NS = 'http://www.w3.org/2000/svg';

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

// Plot window: x in [-2.3, 3.4], y in [-7, 7], drawn into the box (40..460, 20..300).
const X0 = -2.3, X1 = 3.4, Y0 = -7, Y1 = 7;
const BX = 40, BW = 420, BY = 20, BH = 280;
const px = (x: number) => BX + ((x - X0) / (X1 - X0)) * BW;
const py = (y: number) => BY + ((Y1 - y) / (Y1 - Y0)) * BH;
const yOf = (x: number) => Math.sqrt(Math.max(0, x ** 3 + 7));
const ROOT = -Math.cbrt(7);

function curvePath(): string {
  const pts: string[] = [];
  const steps = 120;
  for (let i = steps; i >= 0; i--) {
    const x = ROOT + ((X1 - ROOT) * i) / steps;
    pts.push(`${px(x).toFixed(1)},${py(-yOf(x)).toFixed(1)}`);
  }
  for (let i = 1; i <= steps; i++) {
    const x = ROOT + ((X1 - ROOT) * i) / steps;
    pts.push(`${px(x).toFixed(1)},${py(yOf(x)).toFixed(1)}`);
  }
  return `M${pts.join(' L')}`;
}

/** An arrowhead at (x, y) pointing along angle degrees; it fades in once its line has drawn. */
function head(x: number, y: number, angle: number, cls: string): SVGPathElement {
  return s('path', { class: `av-head ${cls}`, d: 'M0 0 L-9 -4.5 L-9 4.5Z', transform: `translate(${x} ${y}) rotate(${angle})` });
}

/**
 * A point of light that runs along a path again and again. With stops, it rests at each fraction listed:
 * the hops of k·G landing on the curve one at a time.
 */
function comet(d: string, cls: string, dur: number, stops?: number[]): SVGCircleElement {
  const c = s('circle', { class: `av-comet ${cls}`, r: 4.5, cx: 0, cy: 0 });
  const attrs: Record<string, string | number> = { dur: `${dur}s`, repeatCount: 'indefinite', path: d, calcMode: 'spline' };
  if (stops) {
    // Move to each stop, rest a moment, and rest longer at the end before starting over.
    const pts: number[] = [0];
    const times: number[] = [0];
    const move = 0.62;
    const rest = 0.28;
    let t = 0;
    for (const f of stops) {
      t += move;
      pts.push(f);
      times.push(t);
      t += rest;
      pts.push(f);
      times.push(t);
    }
    t += 1.1;
    pts.push(1);
    times.push(t);
    attrs.dur = `${t}s`;
    attrs.keyPoints = pts.join(';');
    attrs.keyTimes = times.map((x) => (x / t).toFixed(4)).join(';');
    attrs.keySplines = Array(pts.length - 1).fill('0.45 0 0.2 1').join(';');
  } else {
    attrs.keyPoints = '0;1;1';
    attrs.keyTimes = '0;0.72;1';
    attrs.keySplines = '0.45 0 0.2 1;0 0 1 1';
  }
  c.append(s('animateMotion', attrs));
  return c;
}

export interface AttackFigure {
  el: HTMLElement;
  set(step: number): void;
}

export function attackFigure(exposed: boolean, coins: string): AttackFigure {
  const fig = document.createElement('figure');
  fig.className = `av ${exposed ? 'is-exposed' : 'is-hidden'}`;
  fig.dataset.step = '0';
  const svg = s('svg', { viewBox: '0 0 600 540', role: 'img', 'aria-label': 'The chain from private key to coins, and the attack that runs it backwards.' });

  const defs = s('defs', {});
  defs.innerHTML = `
    <marker id="av-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="currentColor"/></marker>
    <radialGradient id="av-glow"><stop offset="0" stop-color="currentColor" stop-opacity=".55"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>`;
  svg.append(defs);

  // The curve plot.
  const plot = s('g', { class: 'av-plot' });
  plot.append(
    s('line', { class: 'av-axis', x1: BX, y1: py(0), x2: BX + BW, y2: py(0) }),
    s('line', { class: 'av-axis', x1: px(0), y1: BY, x2: px(0), y2: BY + BH }),
    s('path', { class: 'av-curve', d: curvePath(), pathLength: 1 }),
    s('text', { class: 'av-eq', x: BX + 6, y: BY + 12 }, 'y² = x³ + 7, over the reals'),
  );
  // Hops from G to P: point additions, the easy direction.
  const hopX: [number, number][] = [
    [-1.45, 1], [0.6, 1], [1.5, -1], [2.2, 1], [2.6, -1],
  ];
  const hops = hopX.map(([x, sign]) => [px(x), py(sign * yOf(x))] as const);
  const trail = s('g', { class: 'av-trail' });
  for (let i = 1; i < hops.length; i++) {
    const [ax, ay] = hops[i - 1]!;
    const [bx, by] = hops[i]!;
    const seg = s('line', { class: 'av-hop-line', x1: ax, y1: ay, x2: bx, y2: by, pathLength: 1 });
    seg.style.setProperty('--d', `${0.25 + i * 0.16}s`);
    trail.append(seg);
  }
  hops.forEach(([x, y], i) => {
    const c = s('circle', { class: i === 0 ? 'av-g' : i === hops.length - 1 ? 'av-p' : 'av-hop', cx: x, cy: y, r: i === 0 || i === hops.length - 1 ? 6 : 3.2 });
    c.style.setProperty('--d', `${0.2 + i * 0.16}s`);
    trail.append(c);
  });
  const [gx, gy] = hops[0]!;
  const [ppx, ppy] = hops[hops.length - 1]!;
  trail.append(
    s('text', { class: 'av-lbl', x: gx - 10, y: gy - 12, 'text-anchor': 'end' }, 'G'),
    s('text', { class: 'av-lbl av-lbl-p', x: ppx + 12, y: ppy + 4 }, 'P = k·G'),
    s('circle', { class: 'av-p-ring', cx: ppx, cy: ppy, r: 15 }),
  );
  // k·G, one hop at a time: a light runs from G to P and rests where each addition lands.
  const lens = hops.slice(1).map(([x, y], i) => Math.hypot(x - hops[i]![0], y - hops[i]![1]));
  const total = lens.reduce((a, b) => a + b, 0);
  let acc = 0;
  const stops = lens.map((l) => (acc += l) / total);
  trail.append(
    s('path', { class: 'av-curve-run', d: curvePath(), pathLength: 1 }),
    comet(`M${hops.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')}`, 'av-comet-hop', 0, stops),
  );
  plot.append(trail);
  svg.append(plot);

  // The pipeline along the bottom.
  const row = 430;
  const nodes = s('g', { class: 'av-row' });
  // k: 256 bits as an 8 × 4 grid of bytes.
  const kChip = s('g', { class: 'av-node av-k' });
  kChip.append(s('rect', { class: 'av-box', x: 18, y: row - 44, width: 112, height: 88, rx: 3 }));
  const bits = s('g', { class: 'av-bits' });
  for (let i = 0; i < 32; i++) {
    const b = s('rect', { class: 'av-bit', x: 30 + (i % 8) * 11.4, y: row - 30 + Math.floor(i / 8) * 11.4, width: 8, height: 8, rx: 1 });
    b.style.setProperty('--i', String(i));
    bits.append(b);
  }
  kChip.append(bits, s('text', { class: 'av-name', x: 74, y: row + 34, 'text-anchor': 'middle' }, 'private key k'));
  // P node.
  const pNode = s('g', { class: 'av-node av-pn' });
  pNode.append(
    s('circle', { class: 'av-halo', cx: 236, cy: row, r: 46, fill: 'url(#av-glow)' }),
    s('circle', { class: 'av-box', cx: 236, cy: row, r: 30 }),
    s('text', { class: 'av-big', x: 236, y: row + 7, 'text-anchor': 'middle' }, 'P'),
    s('text', { class: 'av-name', x: 236, y: row + 50, 'text-anchor': 'middle' }, 'public key'),
  );
  // HASH160 node.
  const hNode = s('g', { class: 'av-node av-hn' });
  hNode.append(
    s('path', { class: 'av-box', d: `M318 ${row - 28} H406 L420 ${row} L406 ${row + 28} H318 L304 ${row}Z` }),
    s('text', { class: 'av-mid', x: 362, y: row + 5, 'text-anchor': 'middle' }, 'HASH160'),
    s('text', { class: 'av-name', x: 362, y: row + 50, 'text-anchor': 'middle' }, 'address'),
  );
  // Coins.
  const cNode = s('g', { class: 'av-node av-cn' });
  for (let i = 0; i < 4; i++) cNode.append(s('ellipse', { class: 'av-coin', cx: 520, cy: row + 18 - i * 11, rx: 34, ry: 9 }));
  cNode.append(
    s('text', { class: 'av-btc', x: 520, y: row - 11, 'text-anchor': 'middle' }, '₿'),
    s('text', { class: 'av-name', x: 520, y: row + 50, 'text-anchor': 'middle' }, coins),
  );
  // Forward arrows.
  const fwd = s('g', { class: 'av-fwd' });
  for (const [a, b] of [[130, 204], [266, 302], [422, 482]] as const) {
    fwd.append(s('line', { class: 'av-arrow', x1: a + 2, y1: row, x2: b - 4, y2: row, 'marker-end': 'url(#av-head)' }));
  }
  // Leader from P node up to P on the curve.
  fwd.append(s('path', { class: 'av-leader', d: `M236 ${row - 32} C236 ${row - 90}, ${ppx} ${ppy + 70}, ${ppx} ${ppy + 16}`, pathLength: 1 }));
  nodes.append(fwd, kChip, pNode, hNode, cNode);
  svg.append(nodes);

  // The attack: Shor's algorithm, P back to k.
  const atk = s('g', { class: 'av-atk' });
  atk.append(
    s('path', { class: 'av-shor', d: `M226 ${row + 30} C210 ${row + 96}, 90 ${row + 96}, 74 ${row + 48}`, pathLength: 1 }),
    comet(`M226 ${row + 30} C210 ${row + 96}, 90 ${row + 96}, 74 ${row + 48}`, 'av-comet-shor', 2.4),
    head(74, row + 47, -108, 'av-head-shor'),
    s('text', { class: 'av-atk-lbl', x: 150, y: row + 100, 'text-anchor': 'middle' }, 'Shor’s algorithm: P → k'),
  );
  // Hidden wallets: the hash stands in the way.
  const wall = s('g', { class: 'av-wall' });
  wall.append(
    s('path', { class: 'av-wall-arc', d: `M352 ${row + 30} C340 ${row + 80}, 260 ${row + 84}, 246 ${row + 34}`, pathLength: 1 }),
    s('path', { class: 'av-x', d: `M292 ${row + 62} l14 14 m0 -14 l-14 14` }),
    s('text', { class: 'av-wall-lbl', x: 330, y: row + 104, 'text-anchor': 'middle' }, 'reverse a hash: 2⁸⁰ steps'),
  );
  atk.append(wall);
  svg.append(atk);

  // Signing and the block.
  const sig = s('g', { class: 'av-sig' });
  sig.append(
    s('path', { class: 'av-sig-path', d: `M74 ${row - 46} V342 H520 V${row - 36}`, pathLength: 1 }),
    comet(`M74 ${row - 46} V342 H520 V${row - 36}`, 'av-comet-sig', 2.6),
    head(520, row - 34, 90, 'av-head-sig'),
    s('rect', { class: 'av-sig-box', x: 238, y: 328, width: 124, height: 28, rx: 3 }),
    s('text', { class: 'av-sig-lbl', x: 300, y: 347, 'text-anchor': 'middle' }, 'signature (r, s)'),
  );
  const block = s('g', { class: 'av-block' });
  block.append(
    s('path', { class: 'av-cube', d: 'M520 128 l42 22 v48 l-42 22 l-42 -22 v-48z M520 128 v0 M478 150 l42 22 l42 -22 M520 172 v48' }),
    s('circle', { class: 'av-timer-bg', cx: 520, cy: 70, r: 22 }),
    s('circle', { class: 'av-timer', cx: 520, cy: 70, r: 22, pathLength: 1, transform: 'rotate(-90 520 70)' }),
    s('text', { class: 'av-mid', x: 520, y: 75, 'text-anchor': 'middle' }, '10′'),
    s('text', { class: 'av-name', x: 520, y: 116, 'text-anchor': 'middle' }, 'next block'),
    s('path', { class: 'av-mine', d: `M520 ${row - 40} V234`, pathLength: 1 }),
    comet(`M520 ${row - 40} V234`, 'av-comet-mine', 2),
    head(520, 230, -90, 'av-head-mine'),
  );
  svg.append(sig, block);

  fig.append(svg);
  const cap = document.createElement('figcaption');
  cap.textContent = 'The curve is y² = x³ + 7 drawn over the real numbers. Bitcoin uses the same equation over a 256-bit prime field.';
  fig.append(cap);

  return {
    el: fig,
    set(step: number) {
      fig.dataset.step = String(step);
      for (let i = 1; i <= 4; i++) fig.classList.toggle(`s${i}`, step >= i);
    },
  };
}
