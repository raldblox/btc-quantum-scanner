/**
 * The key map: Bitcoin drawn as a disk of rings seen from low over a plane.
 *
 * Each ring is an output type, oldest at the center: pay-to-public-key, legacy, script, SegWit, Taproot.
 * Rings whose type writes the public key on chain are tinted red. Wallets sit on their ring as nodes.
 * Hovering a node lifts the plane around it and opens a card; selecting it checks that wallet.
 * During a check the camera flies to the node being analysed, and a public key grows links to every
 * address made from it, each on its own ring.
 *
 * One canvas, plain 2D context, dots batched by color, device pixel ratio capped at 2, paused off screen
 * and in background tabs, and no camera flights or drift for visitors who prefer reduced motion.
 */
import { parseAddress } from './address';
import type { Status } from './exposure';
import { PRESETS } from './presets';
import { parsePublicKey } from './pubkey';

export const RINGS = [
  { label: 'P2PK', year: '2009', r: 3, keyOnChain: true },
  { label: 'P2PKH', year: '2009', r: 5.2, keyOnChain: false },
  { label: 'P2SH', year: '2012', r: 7.4, keyOnChain: false },
  { label: 'SegWit', year: '2017', r: 9.6, keyOnChain: false },
  { label: 'Taproot', year: '2021', r: 12, keyOnChain: true },
] as const;
const ECC = [0.06, 0.04, 0.05, 0.035, 0.045];
const TILT = [0.4, 1.9, 3.1, 4.4, 5.6];

export type NodeState = Status | 'idle' | 'queued' | 'pending' | 'error';
export type NodeSpec = { id: string; ring: number; title: string; note: string; state?: NodeState; balance?: string };

type MapNode = NodeSpec & {
  state: NodeState;
  x1: number;
  z1: number;
  preset?: number;
  label?: string;
  satellite?: boolean;
  sx: number;
  sy: number;
  rad: number;
  shown: boolean;
};

export type KeyMap = {
  /** Adds nodes for a new check and marks them queued. Earlier user nodes and links are cleared. */
  prepare(specs: NodeSpec[]): void;
  update(id: string, patch: Partial<NodeSpec>): void;
  /** Adds the addresses made from a public key as linked nodes; existing nodes are linked, not duplicated. */
  link(parentId: string, specs: NodeSpec[]): void;
  /** Flies the camera to a node, or back to the overview with null. Resolves when the flight lands. */
  focus(id: string | null): Promise<void>;
};

const COLORS: Record<string, string> = {
  exposed: '#ff6b5e',
  hidden: '#a3abff',
  spent: '#e9bd6a',
  unused: 'rgba(255,255,255,0.55)',
  unknown: 'rgba(255,255,255,0.55)',
  error: 'rgba(255,255,255,0.55)',
  idle: 'rgba(255,255,255,0.9)',
  queued: 'rgba(255,255,255,0.6)',
  pending: '#ffffff',
};
const STATE_TEXT: Partial<Record<NodeState, string>> = {
  exposed: 'Exposed',
  hidden: 'Hidden',
  spent: 'Empty, key public',
  unused: 'Unused',
  unknown: 'Unknown',
  error: 'Not checked',
  pending: 'Checking…',
  queued: 'Waiting to be checked',
};

const OVERVIEW = { tx: 0, tz: 0, dist: 19, pitch: 0.2 }; // adjusted per screen in resize()
const CLOSE = { dist: 5.5, pitch: 0.62 };

export function ringOf(input: string): number | null {
  if (parsePublicKey(input)) return 0;
  try {
    const t = parseAddress(input).type;
    return t === 'p2pkh' ? 1 : t === 'p2sh' ? 2 : t === 'p2wpkh' || t === 'p2wsh' ? 3 : 4;
  } catch {
    return null;
  }
}

/** A point on a ring in the disk's own frame: a slightly eccentric ellipse, tilted per ring. */
function ringPoint(ring: number, a: number, r = RINGS[ring]!.r): [number, number] {
  const e = ECC[ring]!;
  const x0 = r * (1 + e) * Math.cos(a);
  const z0 = r * (1 - e) * Math.sin(a);
  const t = TILT[ring]!;
  return [x0 * Math.cos(t) - z0 * Math.sin(t), x0 * Math.sin(t) + z0 * Math.cos(t)];
}

export function createMap(canvas: HTMLCanvasElement, card: HTMLElement, onPick: (id: string, preset?: number) => void): KeyMap {
  const ctx = canvas.getContext('2d')!;
  const stage = canvas.parentElement!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia('(max-width: 640px)').matches;

  // Dots, grouped by color so each group is one fillStyle: 0 field, 1 hash rings, 2 key-on-chain rings.
  const xs: number[] = [];
  const zs: number[] = [];
  const ranges: [number, number][] = [];
  const field = small ? 700 : 1500;
  let start = 0;
  for (let i = 0; i < field; i++) {
    const r = 1.5 + 46 * Math.sqrt(rand(i * 3.7));
    const a = rand(i * 9.1) * Math.PI * 2;
    xs.push(r * Math.cos(a));
    zs.push(r * Math.sin(a));
  }
  ranges.push([start, xs.length]);
  for (const onChain of [false, true]) {
    start = xs.length;
    RINGS.forEach((ring, k) => {
      if (ring.keyOnChain !== onChain) return;
      const n = Math.round(ring.r * Math.PI * 2 * (small ? 5 : 7));
      for (let j = 0; j < n; j++) {
        const [x, z] = ringPoint(k, (j / n) * Math.PI * 2 + rand(k * 31 + j) * 0.02);
        xs.push(x);
        zs.push(z);
      }
    });
    ranges.push([start, xs.length]);
  }
  const X = Float32Array.from(xs);
  const Z = Float32Array.from(zs);

  // Nodes
  const nodes = new Map<string, MapNode>();
  const edges: { from: string; to: string; tx?: boolean }[] = [];
  const presetAngles = [[1.3], [3.3, 3.95], [5.4], [0.35]];
  PRESETS.forEach((p, pi) => {
    p.entries.forEach((e, ei) => {
      const ring = ringOf(e.input) ?? 0;
      const id = normalize(e.input);
      add({ id, ring, title: e.name, note: p.note }, presetAngles[pi]?.[ei] ?? rand(pi * 7 + ei) * 6.28, { preset: pi, label: ei === 0 ? p.title : undefined });
    });
    for (let i = 1; i < p.entries.length; i++) edges.push({ from: normalize(p.entries[i - 1]!.input), to: normalize(p.entries[i]!.input), tx: true });
  });

  function add(spec: NodeSpec, angle: number, extra: Partial<MapNode> = {}): MapNode {
    const [x1, z1] = ringPoint(spec.ring, angle);
    const n: MapNode = { state: 'idle', ...spec, x1, z1, sx: -99, sy: -99, rad: 6, shown: false, ...extra };
    nodes.set(spec.id, n);
    return n;
  }

  // View state
  let w = 0;
  let h = 0;
  let F = 1;
  let cy0 = 0;
  const cam = { ...OVERVIEW };
  const goal = { ...OVERVIEW };
  let rot = 0;
  let spin = 1;
  let lift = 0;
  const act = { x: 0, z: 0 };
  let hovered: MapNode | null = null;
  let focused: MapNode | null = null;
  let landing: (() => void) | null = null;
  let lastPointer = 'mouse';
  let running = false;
  let visible = true;
  let frame = 0;
  let last = performance.now();

  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Phones look down more steeply so the rings stay readable on a narrow screen.
    const narrow = w < 700;
    Object.assign(OVERVIEW, narrow ? { dist: 16, pitch: 0.38 } : { dist: 19, pitch: 0.2 });
    if (!focused) Object.assign(goal, OVERVIEW), Object.assign(cam, OVERVIEW);
    // Fit the disk between the headline and the bottom edge: horizon just under the copy, outer ring above the fold.
    const copy = stage.querySelector<HTMLElement>('.hero-copy');
    const top = copy ? copy.offsetTop + copy.offsetHeight + 28 : h * 0.45;
    const outer = RINGS[RINGS.length - 1]!.r;
    const tp = Math.tan(OVERVIEW.pitch);
    const front = (outer * Math.sin(OVERVIEW.pitch)) / (OVERVIEW.dist - outer * Math.cos(OVERVIEW.pitch));
    F = Math.max(160, Math.min(w < 700 ? w * 1.2 : w * 0.56, (h - 20 - top) / (tp + front)));
    cy0 = top + tp * F;
    draw(0);
  };

  const world = (n: MapNode): [number, number] => {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return [n.x1 * c - n.z1 * s, n.x1 * s + n.z1 * c];
  };

  function draw(dt: number): void {
    const still = calm.matches;
    const ease = still ? 1 : 1 - Math.exp(-dt * 3.4);

    // Drift stops while anything has the visitor's attention.
    const wantSpin = still || hovered || focused ? 0 : 1;
    spin += (wantSpin - spin) * (still ? 1 : 1 - Math.exp(-dt * 2.5));
    rot += dt * 0.018 * spin;

    const target = focused ?? hovered;
    if (focused) {
      const [fx, fz] = world(focused);
      Object.assign(goal, { tx: fx, tz: fz, ...CLOSE });
    }
    for (const k of ['tx', 'tz', 'dist', 'pitch'] as const) cam[k] += (goal[k] - cam[k]) * ease;
    if (target) {
      const [tx, tz] = world(target);
      act.x += (tx - act.x) * (lift < 0.05 ? 1 : ease);
      act.z += (tz - act.z) * (lift < 0.05 ? 1 : ease);
    }
    const wantLift = focused ? 1.5 : hovered ? 0.9 : 0;
    lift += (wantLift - lift) * (still ? 1 : 1 - Math.exp(-dt * 4));

    if (landing && Math.abs(goal.dist - cam.dist) < 0.08 && Math.abs(goal.tx - cam.tx) < 0.05 && Math.abs(goal.tz - cam.tz) < 0.05) {
      landing();
      landing = null;
    }

    const sp = Math.sin(cam.pitch);
    const cp = Math.cos(cam.pitch);
    const camX = cam.tx;
    const camY = cam.dist * sp;
    const camZ = cam.tz - cam.dist * cp;
    const zoom = (OVERVIEW.dist - cam.dist) / (OVERVIEW.dist - CLOSE.dist); // 0 overview, 1 close
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const half = w / 2;

    const project = (x: number, y: number, z: number): [number, number, number] => {
      const dx = x - camX;
      const dy = y - camY;
      const dz = z - camZ;
      const Zc = -dy * sp + dz * cp;
      const Yc = dy * cp + dz * sp;
      return [half + (dx / Zc) * F, cy0 - (Yc / Zc) * F, Zc];
    };
    const height = (x: number, z: number) => {
      if (lift < 0.01) return 0;
      const dx = x - act.x;
      const dz = z - act.z;
      const d2 = dx * dx + dz * dz;
      return d2 > 14 ? 0 : lift * Math.exp(-d2 / 2.6);
    };

    ctx.clearRect(0, 0, w, h);

    // Horizon: a soft band and a hairline where the plane meets the sky.
    const hy = cy0 - Math.tan(cam.pitch) * F;
    const band = ctx.createLinearGradient(0, hy - 140, 0, hy + 90);
    band.addColorStop(0, 'rgba(190,196,230,0)');
    band.addColorStop(0.62, 'rgba(190,196,230,0.13)');
    band.addColorStop(1, 'rgba(190,196,230,0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, hy - 140, w, 230);
    const line = ctx.createLinearGradient(0, 0, w, 0);
    line.addColorStop(0, 'rgba(255,255,255,0)');
    line.addColorStop(0.5, 'rgba(255,255,255,0.7)');
    line.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = line;
    ctx.fillRect(0, hy, w, 1);

    // Haze under the node that has attention.
    if (target && lift > 0.05) {
      const [ax, ay, az] = project(act.x, 0, act.z);
      if (az > 0.3) {
        const rr = Math.min(320, (3.2 / az) * F);
        const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, rr);
        g.addColorStop(0, `rgba(163,171,255,${0.2 * Math.min(1, lift)})`);
        g.addColorStop(1, 'rgba(163,171,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(ax, ay, rr, rr * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Dots
    const fills = ['#e4e6f2', '#cfd3ff', '#ff6b5e'];
    const base = [0.5, 0.7, 0.8];
    const sizeK = [0.02, 0.028, 0.03];
    for (let g = 0; g < 3; g++) {
      ctx.fillStyle = fills[g]!;
      const [a, b] = ranges[g]!;
      for (let i = a; i < b; i++) {
        const x = X[i]! * c - Z[i]! * s;
        const z = X[i]! * s + Z[i]! * c;
        const y = height(x, z);
        const dx = x - camX;
        const dy = y - camY;
        const dz = z - camZ;
        const Zc = -dy * sp + dz * cp;
        if (Zc < 0.4) continue;
        const sx = half + (dx / Zc) * F;
        if (sx < -4 || sx > w + 4) continue;
        const sy = cy0 - ((dy * cp + dz * sp) / Zc) * F;
        if (sy < -4 || sy > h + 4) continue;
        const size = Math.min(3.2, (sizeK[g]! * F) / Zc);
        const fade = Math.max(0.08, Math.min(1, 1.35 - Zc / 38));
        ctx.globalAlpha = Math.min(1, base[g]! * fade + y * 0.35);
        if (size > 2) {
          ctx.beginPath();
          ctx.arc(sx, sy, size / 2, 0, Math.PI * 2);
          ctx.fill();
        } else ctx.fillRect(sx - size / 2, sy - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1;

    // Ring labels, read at the front of each ring while the map is in overview.
    const labelAlpha = Math.max(0, 1 - zoom * 2.2);
    if (labelAlpha > 0.02) {
      ctx.font = '10px "Fragment Mono", ui-monospace, monospace';
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
      RINGS.forEach((ring, k) => {
        const [lx, ly, lz] = project(ring.r * 0.2, 0, -ring.r * 0.98);
        if (lz < 0.4) return;
        ctx.fillStyle = ring.keyOnChain ? `rgba(255,140,128,${0.8 * labelAlpha})` : `rgba(255,255,255,${0.55 * labelAlpha})`;
        ctx.textAlign = 'left';
        ctx.fillText(`${ring.label.toUpperCase()} · ${ring.year}`, lx + 8, ly + 12);
        ctx.textAlign = 'left';
      });
    }

    // Nodes and their links
    for (const n of nodes.values()) {
      const [x, z] = world(n);
      const [sx, sy, sz] = project(x, height(x, z), z);
      n.shown = sz > 0.4 && sx > -20 && sx < w + 20 && sy > -20 && sy < h + 20;
      n.sx = sx;
      n.sy = sy;
      const scale = Math.max(0.8, Math.min(2.2, (F / sz) / (F / 14)));
      n.rad = (n === target ? 8.5 : n.satellite ? 4.5 : 6) * scale;
    }
    ctx.lineWidth = 1;
    for (const e of edges) {
      const a = nodes.get(e.from);
      const b = nodes.get(e.to);
      if (!a || !b || !(a.shown || b.shown)) continue;
      ctx.strokeStyle = e.tx ? 'rgba(255,255,255,0.28)' : colorOf(b.state === 'unused' ? a.state : b.state, 0.5);
      ctx.setLineDash(e.tx ? [2, 4] : []);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const t = performance.now() / 1000;
    for (const n of nodes.values()) {
      if (!n.shown) continue;
      const col = COLORS[n.state] ?? COLORS.idle!;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = n === target ? 1.6 : 1.2;
      ctx.globalAlpha = n.state === 'queued' ? 0.6 : 1;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, Math.max(1.6, n.rad * 0.3), 0, Math.PI * 2);
      ctx.fill();
      if (n.state === 'exposed' && !still) {
        const p = (t * 0.7) % 1;
        ctx.globalAlpha = (1 - p) * 0.5;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.rad * (1 + p * 1.6), 0, Math.PI * 2);
        ctx.stroke();
      }
      if (n.state === 'pending') {
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 1.6;
        const a0 = still ? 0 : t * 3;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.rad + 7, a0, a0 + Math.PI * 0.6);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.rad + 7, a0 + Math.PI, a0 + Math.PI * 1.6);
        ctx.stroke();
        if (!still) {
          const p = (t * 0.9) % 1;
          ctx.globalAlpha = (1 - p) * 0.4;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(n.sx, n.sy, n.rad + 8 + p * 60, (n.rad + 8 + p * 60) * 0.5, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      const name = n.label ?? (n.preset === undefined && !n.satellite ? short(n.title) : undefined);
      if (name && labelAlpha > 0.02 && n !== target && w >= 700) {
        ctx.font = '10px "Fragment Mono", ui-monospace, monospace';
        ctx.fillStyle = `rgba(255,255,255,${0.62 * labelAlpha})`;
        ctx.fillText(name.toUpperCase(), n.sx + n.rad + 8, n.sy + 3);
      }
    }

    placeCard();
  }

  // Hover card: plain DOM text, positioned on the node each frame.
  let cardFor: MapNode | null = null;
  function fillCard(n: MapNode | null): void {
    cardFor = n;
    if (!n) {
      card.hidden = true;
      return;
    }
    const ring = RINGS[n.ring]!;
    card.querySelector('.mc-title')!.textContent = n.title;
    card.querySelector('.mc-tag')!.textContent = `${ring.label} · ${ring.year}`;
    card.querySelector('.mc-note')!.textContent = n.note;
    const state = card.querySelector<HTMLElement>('.mc-state')!;
    state.dataset.state = n.state;
    const touch = lastPointer === 'touch';
    if (n.state === 'idle') state.textContent = n.preset !== undefined ? (touch ? 'Tap again to check this wallet' : 'Click to check this wallet') : '';
    else {
      const verdict = STATE_TEXT[n.state] ?? '';
      state.textContent = [verdict, n.balance].filter(Boolean).join(' · ');
    }
    card.hidden = false;
  }
  function placeCard(): void {
    const n = hovered ?? focused;
    if (n !== cardFor) fillCard(n);
    if (!n) return;
    if (!n.shown) {
      card.style.opacity = '0';
      return;
    }
    card.style.opacity = '1';
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let left = n.sx + n.rad + 14;
    if (left + cw > w - 12) left = n.sx - n.rad - 14 - cw;
    const top = Math.max(12, Math.min(h - ch - 12, n.sy - ch / 2));
    card.style.transform = `translate(${Math.max(12, left)}px, ${top}px)`;
  }

  // Pointer
  const hit = (x: number, y: number): MapNode | null => {
    let best: MapNode | null = null;
    let bestD = Infinity;
    const slop = lastPointer === 'touch' ? 20 : 12;
    for (const n of nodes.values()) {
      if (!n.shown) continue;
      const d = Math.hypot(n.sx - x, n.sy - y) - n.rad;
      if (d < slop && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  };
  const pos = (e: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  canvas.addEventListener('pointerdown', (e) => (lastPointer = e.pointerType));
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    lastPointer = e.pointerType;
    const n = hit(...pos(e));
    if (n !== hovered) {
      hovered = n;
      if (n) fillCard(n);
    }
    canvas.style.cursor = n ? 'pointer' : '';
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') hovered = null;
  });
  canvas.addEventListener('click', (e) => {
    const n = hit(...pos(e));
    if (!n) {
      hovered = null;
      return;
    }
    if (lastPointer === 'touch' && hovered !== n) {
      hovered = n;
      fillCard(n);
      return;
    }
    onPick(n.id, n.preset);
  });

  // Loop
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    draw(dt);
    frame = requestAnimationFrame(loop);
  };
  const sync = () => {
    const should = visible && !document.hidden;
    if (should === running) return;
    running = should;
    cancelAnimationFrame(frame);
    if (should) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const copyEl = stage.querySelector('.hero-copy');
  if (copyEl) ro.observe(copyEl);
  new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    sync();
  }).observe(canvas);
  document.addEventListener('visibilitychange', sync);
  resize();
  sync();

  const refresh = (id: string) => {
    if (cardFor && cardFor.id === id) fillCard(cardFor);
    if (!running) draw(0);
  };

  return {
    prepare(specs) {
      for (const [id, n] of [...nodes]) if (n.preset === undefined) nodes.delete(id);
      for (let i = edges.length - 1; i >= 0; i--) if (!edges[i]!.tx) edges.splice(i, 1);
      for (const s of specs) {
        const n = nodes.get(s.id) ?? add(s, angleOf(s.id));
        n.state = 'queued';
        n.balance = undefined;
      }
      hovered = null;
    },
    update(id, patch) {
      const n = nodes.get(id);
      if (!n) return;
      Object.assign(n, patch);
      refresh(id);
    },
    link(parentId, specs) {
      const parent = nodes.get(parentId);
      if (!parent) return;
      const a = Math.atan2(parent.z1, parent.x1);
      for (const s of specs) {
        if (!nodes.has(s.id)) {
          // Same bearing as the key, out on the address's own ring.
          const local = Math.atan2(Math.sin(a - TILT[s.ring]!), Math.cos(a - TILT[s.ring]!));
          add({ ...s, state: s.state ?? 'idle' }, local, { satellite: true });
        }
        if (!edges.some((e) => e.from === parentId && e.to === s.id)) edges.push({ from: parentId, to: s.id });
      }
      refresh(parentId);
    },
    focus(id) {
      focused = id ? (nodes.get(id) ?? null) : null;
      stage.classList.toggle('is-zoomed', !!focused);
      if (!focused) Object.assign(goal, OVERVIEW);
      landing?.();
      if (calm.matches || !running) {
        if (focused) {
          const [fx, fz] = world(focused);
          Object.assign(cam, goal, { tx: fx, tz: fz, ...CLOSE });
        } else Object.assign(cam, OVERVIEW);
        draw(0);
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        landing = resolve;
        setTimeout(() => {
          if (landing === resolve) {
            landing = null;
            resolve();
          }
        }, 1800);
      });
    },
  };
}

export function normalize(input: string): string {
  const key = parsePublicKey(input);
  if (key) return key.hex;
  try {
    return parseAddress(input).address;
  } catch {
    return input;
  }
}

function angleOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

function colorOf(state: NodeState, alpha: number): string {
  if (state === 'exposed') return `rgba(255,107,94,${alpha})`;
  if (state === 'hidden') return `rgba(163,171,255,${alpha})`;
  if (state === 'spent') return `rgba(233,189,106,${alpha})`;
  return `rgba(255,255,255,${alpha * 0.6})`;
}

function short(s: string): string {
  return s.length > 16 ? `${s.slice(0, 8)}…${s.slice(-5)}` : s;
}

/** Deterministic pseudo-random in [0, 1), so the map looks the same on every visit. */
function rand(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
