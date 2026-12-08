/**
 * What's missing, drawn. On the left, a superconducting quantum computer as it looks with its case off: gold
 * cooling plates stepping down to the chip at the bottom, held near absolute zero, with control lines carrying
 * pulses down to it. On the right, that chip's error-corrected qubits at the scale one Bitcoin key needs, one
 * square each, 70 to a row: the first row is what has been run, the rest is what is missing.
 */

const NS = 'http://www.w3.org/2000/svg';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

function fridge(): SVGSVGElement {
  const svg = s('svg', { viewBox: '0 0 260 380', class: 'qc-fridge', role: 'img', 'aria-label': 'A quantum computer: stacked cooling plates with control lines running down to the chip at the bottom.' });
  const defs = s('defs', {});
  defs.innerHTML = `
    <linearGradient id="qc-gold" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset="1" stop-color="#a87412"/></linearGradient>
    <radialGradient id="qc-cold"><stop offset="0" stop-color="#00e5ff" stop-opacity=".55"/><stop offset="1" stop-color="#00e5ff" stop-opacity="0"/></radialGradient>`;
  svg.append(defs);

  // Cold glow around the chip.
  svg.append(s('ellipse', { class: 'qc-glow', cx: 130, cy: 318, rx: 90, ry: 56, fill: 'url(#qc-cold)' }));

  // Mount, then plates getting smaller and colder towards the chip.
  svg.append(s('rect', { class: 'qc-mount', x: 20, y: 6, width: 220, height: 8, rx: 2 }));
  const plates: [number, number][] = [
    [34, 200],
    [96, 176],
    [154, 150],
    [208, 124],
    [256, 100],
  ];
  const rods = s('g', { class: 'qc-rods' });
  let prev: [number, number] = [14, 220];
  for (const [y, w] of plates) {
    for (const side of [-1, 1]) {
      const xTop = 130 + side * (prev[1] / 2 - 14);
      const xBot = 130 + side * (w / 2 - 14);
      rods.append(s('line', { x1: xTop, y1: prev[0] + 8, x2: xBot, y2: y }));
    }
    prev = [y, w];
  }
  svg.append(rods);

  // Control lines from the top down to the chip, with a pulse running down each.
  const lines = s('g', { class: 'qc-lines' });
  const xs = [98, 114, 130, 146, 162];
  xs.forEach((x, i) => {
    const end = 118 + i * 6;
    const d = `M${x} 14 C${x} 120, ${(x + end) / 2} 200, ${end} 300`;
    lines.append(s('path', { class: 'qc-coax', d }));
    const dot = s('circle', { class: 'qc-pulse', r: 2.6 });
    dot.append(s('animateMotion', { dur: `${2.4 + i * 0.25}s`, begin: `${i * 0.45}s`, repeatCount: 'indefinite', path: d, keyPoints: '0;1', keyTimes: '0;1', calcMode: 'spline', keySplines: '0.5 0 0.6 1' }));
    lines.append(dot);
  });
  svg.append(lines);

  plates.forEach(([y, w], i) => {
    const p = s('rect', { class: 'qc-plate', x: 130 - w / 2, y, width: w, height: 9, rx: 2 });
    p.style.setProperty('--i', String(i));
    svg.append(p);
  });

  // The chip, its qubits breathing slowly.
  svg.append(s('rect', { class: 'qc-chip', x: 108, y: 298, width: 44, height: 44, rx: 3 }));
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      const q = s('rect', { class: 'qc-q', x: 114 + c * 9, y: 304 + r * 9, width: 5, height: 5, rx: 1 });
      q.style.setProperty('--i', String((r * 4 + c * 5) % 16));
      svg.append(q);
    }
  return svg;
}

/** The chip's error-corrected qubits at the scale one key needs. Cells light up when the figure is first seen. */
function grid(built: number, low: number, high: number): HTMLElement {
  const COLS = built;
  const rows = Math.ceil(high / COLS);
  const wrap = document.createElement('div');
  wrap.className = 'qc-grid';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${high.toLocaleString('en-US')} squares, ${COLS} to a row. The first row, ${built}, is what has been run. Up to ${low.toLocaleString('en-US')} is needed by the newest estimate, up to ${high.toLocaleString('en-US')} by the older one.`);
  const legend = document.createElement('ul');
  legend.className = 'qc-legend';
  for (const [cls, text] of [
    ['is-built', `${built}: run so far, one row`],
    ['is-low', `up to ${low.toLocaleString('en-US')}: newest estimate`],
    ['is-high', `up to ${high.toLocaleString('en-US')}: earlier estimate`],
  ]) {
    const li = document.createElement('li');
    li.className = cls!;
    li.textContent = text!;
    legend.append(li);
  }
  const cap = document.createElement('p');
  cap.className = 'qc-cap';
  cap.textContent = 'One square per error-corrected qubit, at the size one key needs';
  wrap.append(cap, canvas, legend);

  let t = 0; // 0 → 1 over the reveal
  let raf = 0;
  const paint = () => {
    const css = canvas.clientWidth || 400;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const cell = css / COLS;
    const w = Math.round(css * dpr);
    const h = Math.round(cell * rows * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.height = `${cell * rows}px`;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const c = cell * dpr;
    const gap = Math.max(0.6 * dpr, c * 0.22);
    // Phase 1 (t 0 → 0.3): the built row lights left to right. Phase 2 (0.3 → 1): the rest fills in, row by row.
    const lit = Math.min(built, Math.floor((t / 0.3) * built));
    const filled = t <= 0.3 ? built : built + Math.floor(((t - 0.3) / 0.7) * (high - built));
    for (let i = 0; i < high; i++) {
      const x = (i % COLS) * c;
      const y = Math.floor(i / COLS) * c;
      let col = 'rgba(140,190,255,0.07)';
      if (i < built) col = i < lit ? '#00e5ff' : 'rgba(0,229,255,0.12)';
      else if (i < filled) col = i < low ? 'rgba(255,210,63,0.55)' : 'rgba(255,46,99,0.5)';
      ctx.fillStyle = col;
      ctx.fillRect(x + gap / 2, y + gap / 2, c - gap, c - gap);
    }
  };
  const run = () => {
    if (calm()) {
      t = 1;
      paint();
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      t = Math.min(1, (now - t0) / 3200);
      paint();
      raf = t < 1 ? requestAnimationFrame(step) : 0;
    };
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(step);
  };
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      run();
    },
    { threshold: 0.35 },
  );
  io.observe(canvas);
  new ResizeObserver(() => paint()).observe(canvas);
  matchMedia('print').addEventListener('change', (e) => e.matches && ((t = 1), paint()));
  return wrap;
}

export function quantumFigure(built: number, low: number, high: number): HTMLElement {
  const fig = document.createElement('div');
  fig.className = 'qc';
  const left = document.createElement('figure');
  left.className = 'qc-left';
  const cap = document.createElement('figcaption');
  cap.textContent = 'A quantum computer with its case off: cooling plates step down to the chip, kept near −273 °C, while control lines carry pulses down to it.';
  left.append(fridge(), cap);
  fig.append(left, grid(built, low, high));
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      fig.classList.add('is-on');
    },
    { threshold: 0.3 },
  );
  io.observe(fig);
  return fig;
}
