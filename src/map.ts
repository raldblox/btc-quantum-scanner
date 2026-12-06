/**
 * The key map: a plane of dots seen from just above the ground, with Bitcoin's output types drawn on it
 * as concentric rings, oldest at the center.
 *
 *   P2PK 2009 · P2PKH 2009 · P2SH 2012 · SegWit 2017 · Taproot 2021
 *
 * Rings whose type writes the public key on chain are red. Every wallet sits on the ring of its own
 * output type: a public key on P2PK, a 1… address on P2PKH, a 3… on P2SH, bc1q… on SegWit, bc1p… on
 * Taproot. Pointing at a wallet lights the dots around it and joins them into a constellation, with a
 * card for the wallet; selecting it checks it. During a check the camera flies to each entry and
 * analyses it there, and a public key links out to every address made from it, each on its own ring.
 *
 * One canvas with a plain 2D context. The scene is static, so it redraws only while something moves:
 * a camera flight, a constellation lighting up or fading, or a node waiting on a lookup. Device pixel
 * ratio is capped at 2, drawing stops off screen and in background tabs, and flights become cuts for
 * visitors who prefer reduced motion.
 */
import { parseAddress } from './address';
import type { Status } from './exposure';
import { PRESETS } from './presets';
import { parsePublicKey } from './pubkey';

export const RINGS = [
  { label: 'P2PK', year: '2009', r: 3, keyOnChain: true },
  { label: 'P2PKH', year: '2009', r: 5.5, keyOnChain: false },
  { label: 'P2SH', year: '2012', r: 8, keyOnChain: false },
  { label: 'SegWit', year: '2017', r: 10.5, keyOnChain: false },
  { label: 'Taproot', year: '2021', r: 13, keyOnChain: true },
] as const;
const ECC = [0.03, 0.02, 0.025, 0.02, 0.025];
const TILT = [0.4, 1.9, 3.1, 4.4, 5.6];

export type NodeState = Status | 'idle' | 'queued' | 'pending' | 'error';
export type NodeSpec = { id: string; ring: number; title: string; note: string; state?: NodeState; balance?: string };

type MapNode = NodeSpec & {
  state: NodeState;
  bearing: number;
  x: number;
  z: number;
  preset?: number;
  satellite?: boolean;
  sx: number;
  sy: number;
  rad: number;
  shown: boolean;
};

export type KeyMap = {
  /** Adds nodes for a new check, each on its output type's ring, and marks them queued. */
  prepare(specs: NodeSpec[]): void;
  update(id: string, patch: Partial<NodeSpec>): void;
  /** Adds the addresses made from a public key as linked nodes on their own rings. */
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
  idle: 'rgba(255,255,255,0.92)',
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
const CLOSE = { dist: 6.5, pitch: 0.42 };
const REACH = 2.3; // radius of a constellation, in plane units

/** Which ring an input belongs on: its output type. */
export function ringOf(input: string): number | null {
  if (parsePublicKey(input)) return 0;
  try {
    const t = parseAddress(input).type;
    return t === 'p2pkh' ? 1 : t === 'p2sh' ? 2 : t === 'p2wpkh' || t === 'p2wsh' ? 3 : 4;
  } catch {
    return null;
  }
}

/** A point on a ring: a faintly eccentric ellipse, turned per ring. */
function ringPoint(ring: number, a: number): [number, number] {
  const r = RINGS[ring]!.r;
  const e = ECC[ring]!;
  const x0 = r * (1 + e) * Math.cos(a);
  const z0 = r * (1 - e) * Math.sin(a);
  const t = TILT[ring]!;
  return [x0 * Math.cos(t) - z0 * Math.sin(t), x0 * Math.sin(t) + z0 * Math.cos(t)];
}
/** The point on a ring at a bearing seen from the center (0 is right, -π/2 faces the viewer). */
const onRing = (ring: number, bearing: number) => ringPoint(ring, bearing - TILT[ring]!);

export function createMap(canvas: HTMLCanvasElement, card: HTMLElement, onPick: (id: string, preset?: number) => void): KeyMap {
  const ctx = canvas.getContext('2d')!;
  const stage = canvas.parentElement!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia('(max-width: 640px)').matches;

  // Ground lattice: rows that open up with distance, jittered so it never reads as a perfect grid.
  const lx: number[] = [];
  const lz: number[] = [];
  let seed = 0;
  for (let z = -17; z < 72; ) {
    const far = Math.max(0, z + 17);
    const dz = 0.42 * (1 + far / 22) * (small ? 1.45 : 1);
    const dx = 0.5 * (1 + far / 40) * (small ? 1.35 : 1);
    const half = 9 + (z + 18) * 0.64;
    for (let x = -half; x <= half; x += dx) {
      seed++;
      lx.push(x + (rand(seed * 1.7) - 0.5) * dx * 0.4);
      lz.push(z + (rand(seed * 2.9) - 0.5) * dz * 0.4);
    }
    z += dz;
  }
  const LX = Float32Array.from(lx);
  const LZ = Float32Array.from(lz);

  // Ring dots, evenly spaced along each ring.
  const rx: number[] = [];
  const rz: number[] = [];
  const rk: number[] = [];
  RINGS.forEach((ring, k) => {
    const n = Math.round((ring.r * Math.PI * 2) / 0.3);
    for (let j = 0; j < n; j++) {
      const [x, z] = ringPoint(k, (j / n) * Math.PI * 2);
      rx.push(x);
      rz.push(z);
      rk.push(k);
    }
  });
  const RX = Float32Array.from(rx);
  const RZ = Float32Array.from(rz);

  // Wallet nodes, each on its output type's ring.
  const nodes = new Map<string, MapNode>();
  const edges: { from: string; to: string; tx?: boolean }[] = [];
  const bearings = [[Math.PI], [-2.1, -1.35], [0.12], [-0.55]];
  PRESETS.forEach((p, pi) => {
    p.entries.forEach((e, ei) => {
      add({ id: normalize(e.input), ring: ringOf(e.input) ?? 0, title: e.name, note: p.note }, bearings[pi]?.[ei] ?? -1.57, { preset: pi });
    });
    for (let i = 1; i < p.entries.length; i++) edges.push({ from: normalize(p.entries[i - 1]!.input), to: normalize(p.entries[i]!.input), tx: true });
  });

  function add(spec: NodeSpec, bearing: number, extra: Partial<MapNode> = {}): MapNode {
    const [x, z] = onRing(spec.ring, bearing);
    const n: MapNode = { state: 'idle', ...spec, bearing, x, z, sx: -99, sy: -99, rad: 6, shown: false, ...extra };
    nodes.set(spec.id, n);
    return n;
  }

  // View
  let w = 0;
  let h = 0;
  let F = 1;
  let cy0 = 0;
  const overview = { tx: 0, tz: 0, dist: 18, pitch: 0.085 };
  const cam = { ...overview };
  const goal = { ...overview };
  let hovered: MapNode | null = null;
  let focused: MapNode | null = null;
  let landing: (() => void) | null = null;
  let lastPointer = 'mouse';
  let running = false;
  let visible = true;
  let dirty = true;
  let frame = 0;
  let last = performance.now();

  type Star = { x: number; z: number; d: number };
  type Constellation = { node: MapNode; pts: Star[]; links: [number, number][]; born: number; gone: number | null };
  let glow: Constellation | null = null;
  let fading: Constellation | null = null;

  function constellation(n: MapNode): Constellation {
    const pts: Star[] = [];
    const take = (x: number, z: number, keep: boolean) => {
      // An ellipse wider than deep, so the lit patch reads as a strip from a low camera. d runs 0 to 1.
      const d = Math.hypot((x - n.x) / (REACH * 1.5), (z - n.z) / (REACH * 0.75));
      if (d < 1 && keep) pts.push({ x, z, d });
    };
    for (let i = 0; i < LX.length; i++) take(LX[i]!, LZ[i]!, rand(i * 1.31) > 0.3);
    for (let i = 0; i < RX.length; i++) take(RX[i]!, RZ[i]!, true);
    pts.sort((a, b) => a.d - b.d);
    pts.length = Math.min(pts.length, 110);
    const links: [number, number][] = [];
    const seen = new Set<string>();
    pts.forEach((p, i) => {
      const near = pts
        .map((q, j) => [j, Math.hypot(p.x - q.x, p.z - q.z)] as const)
        .filter(([j, d]) => j !== i && d < 1.0)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 2);
      for (const [j] of near) {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push([i, j]);
        }
      }
    });
    return { node: n, pts, links, born: performance.now(), gone: null };
  }

  function setTarget(n: MapNode | null): void {
    if (glow?.node === n) return;
    if (glow) {
      glow.gone = performance.now();
      fading = glow;
    }
    glow = n ? constellation(n) : null;
    dirty = true;
  }

  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // A low camera: the horizon sits just under the headline, the rings spread toward the bottom edge.
    const copy = stage.querySelector<HTMLElement>('.hero-copy');
    const horizon = copy ? copy.offsetTop + copy.offsetHeight + 24 : h * 0.55;
    const pitch = w < 700 ? 0.13 : 0.085;
    F = w < 700 ? w * 1.5 : Math.min(w, h * 1.9);
    cy0 = horizon + Math.tan(pitch) * F;
    const outer = RINGS[RINGS.length - 1]!.r;
    const room = Math.max(40, h + 30 - cy0);
    const dist = Math.max(16, outer * Math.cos(pitch) + (outer * Math.sin(pitch) * F) / room);
    Object.assign(overview, { tx: 0, tz: 0, dist, pitch });
    if (!focused) {
      Object.assign(goal, overview);
      Object.assign(cam, overview);
    }
    dirty = true;
    draw(0);
  };

  function draw(dt: number): void {
    const still = calm.matches;
    const now = performance.now();
    const ease = still ? 1 : 1 - Math.exp(-dt * 3.4);
    if (focused) Object.assign(goal, { tx: focused.x, tz: focused.z, ...CLOSE });
    let moving = false;
    for (const k of ['tx', 'tz', 'dist', 'pitch'] as const) {
      const d = goal[k] - cam[k];
      if (Math.abs(d) > 0.002) moving = true;
      cam[k] += d * ease;
    }
    if (landing && Math.abs(goal.dist - cam.dist) < 0.08 && Math.abs(goal.tx - cam.tx) < 0.05 && Math.abs(goal.tz - cam.tz) < 0.05) {
      landing();
      landing = null;
    }
    const reveal = glow ? (still ? 1 : Math.min(1, (now - glow.born) / 650)) : 0;
    const fade = fading?.gone != null ? Math.max(0, 1 - (now - fading.gone) / 350) : 0;
    if (fading && fade === 0) fading = null;
    const pulsing = [...nodes.values()].some((n) => n.shown && (n.state === 'pending' || n.state === 'exposed'));
    if (!dirty && !moving && !pulsing && reveal >= 1 && !fading && !landing) return;
    dirty = false;

    const sp = Math.sin(cam.pitch);
    const cp = Math.cos(cam.pitch);
    const camY = cam.dist * sp;
    const camZ = cam.tz - cam.dist * cp;
    const camX = cam.tx;
    const half = w / 2;
    const zoom = Math.max(0, Math.min(1, (overview.dist - cam.dist) / (overview.dist - CLOSE.dist)));
    const project = (x: number, y: number, z: number): [number, number, number] => {
      const dy = y - camY;
      const dz = z - camZ;
      const Zc = -dy * sp + dz * cp;
      return [half + ((x - camX) / Zc) * F, cy0 - ((dy * cp + dz * sp) / Zc) * F, Zc];
    };

    ctx.clearRect(0, 0, w, h);

    // Horizon: a soft band of light and a hairline.
    const hy = cy0 - Math.tan(cam.pitch) * F;
    const band = ctx.createLinearGradient(0, hy - 160, 0, hy + 60);
    band.addColorStop(0, 'rgba(190,196,230,0)');
    band.addColorStop(0.73, 'rgba(200,205,235,0.16)');
    band.addColorStop(1, 'rgba(190,196,230,0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, hy - 160, w, 220);
    const line = ctx.createLinearGradient(0, 0, w, 0);
    line.addColorStop(0, 'rgba(255,255,255,0)');
    line.addColorStop(0.5, 'rgba(255,255,255,0.8)');
    line.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = line;
    ctx.fillRect(0, hy, w, 1);

    // Haze under the constellation, kept below the horizon.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, hy, w, h - hy);
    ctx.clip();
    for (const [c, a] of [[glow, reveal], [fading, fade]] as const) {
      if (!c || a <= 0) continue;
      const [gx, gy, gz] = project(c.node.x, 0, c.node.z);
      if (gz < 0.4) continue;
      const rr = Math.min(460, (REACH * 2 * F) / gz);
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, rr);
      g.addColorStop(0, `rgba(163,171,255,${0.16 * a})`);
      g.addColorStop(1, 'rgba(163,171,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(gx, gy, rr, rr * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Lattice
    ctx.fillStyle = '#dcdfea';
    for (let i = 0; i < LX.length; i++) {
      const dz = LZ[i]! - camZ;
      const Zc = -(0 - camY) * sp + dz * cp;
      if (Zc < 0.5) continue;
      const sx = half + ((LX[i]! - camX) / Zc) * F;
      if (sx < -3 || sx > w + 3) continue;
      const sy = cy0 - ((-camY * cp + dz * sp) / Zc) * F;
      if (sy < -3 || sy > h + 3) continue;
      const s = Math.max(0.7, Math.min(2.2, (0.026 * F) / Zc));
      ctx.globalAlpha = Math.min(0.72, 0.2 + 7 / Zc);
      ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
    }

    // Rings
    for (let i = 0; i < RX.length; i++) {
      const [sx, sy, Zc] = project(RX[i]!, 0, RZ[i]!);
      if (Zc < 0.5 || sx < -4 || sx > w + 4 || sy < -4 || sy > h + 4) continue;
      const s = Math.max(1, Math.min(3.2, (0.04 * F) / Zc));
      const red = RINGS[rk[i]!]!.keyOnChain;
      ctx.fillStyle = red ? '#ff7a6e' : '#f3f4fa';
      ctx.globalAlpha = Math.min(0.95, 0.45 + 9 / Zc);
      ctx.beginPath();
      ctx.arc(sx, sy, s / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Ring labels, at the front-right of each ring, while in overview.
    const labelAlpha = Math.max(0, 1 - zoom * 2.4);
    if (labelAlpha > 0.02) {
      ctx.font = '10px "Fragment Mono", ui-monospace, monospace';
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
      RINGS.forEach((ring, k) => {
        const [x, z] = onRing(k, -1.25);
        const [sx, sy, sz] = project(x, 0, z);
        const text = `${ring.label.toUpperCase()} · ${ring.year}`;
        if (sz < 0.5 || sx + 8 + ctx.measureText(text).width > w - 8) return;
        ctx.fillStyle = ring.keyOnChain ? `rgba(255,140,128,${0.85 * labelAlpha})` : `rgba(255,255,255,${0.5 * labelAlpha})`;
        ctx.fillText(text, sx + 8, sy + 13);
      });
    }

    // Constellations: the dots near a wallet light up and join.
    const tint = (n: MapNode) => (n.state === 'exposed' ? '255,140,128' : n.state === 'hidden' ? '190,196,255' : '255,255,255');
    for (const [c, a] of [[fading, fade], [glow, reveal]] as const) {
      if (!c || a <= 0) continue;
      const on = c === glow ? (p: Star) => p.d <= a * 1.15 : () => true;
      const alpha = c === glow ? 1 : a;
      const pos = c.pts.map((p) => project(p.x, 0.42 * (1 - p.d) ** 1.5 * (c === glow ? a : 1), p.z));
      ctx.strokeStyle = `rgba(${tint(c.node)},${0.6 * alpha})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [i, j] of c.links) {
        if (!on(c.pts[i]!) || !on(c.pts[j]!)) continue;
        ctx.moveTo(pos[i]![0], pos[i]![1]);
        ctx.lineTo(pos[j]![0], pos[j]![1]);
      }
      ctx.stroke();
      ctx.fillStyle = `rgba(${tint(c.node)},${alpha})`;
      c.pts.forEach((p, i) => {
        if (!on(p)) return;
        const [sx, sy, sz] = pos[i]!;
        if (sz < 0.5) return;
        const s = Math.max(2, Math.min(5, (0.08 * F) / sz)) * (1 - p.d * 0.45);
        ctx.beginPath();
        ctx.arc(sx, sy, s / 2, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Wallet nodes and their links.
    for (const n of nodes.values()) {
      const [sx, sy, sz] = project(n.x, 0, n.z);
      n.shown = sz > 0.5 && sx > -20 && sx < w + 20 && sy > -20 && sy < h + 20;
      n.sx = sx;
      n.sy = sy;
      const scale = Math.max(0.85, Math.min(2, 18 / sz));
      n.rad = (n === glow?.node ? 8 : n.satellite ? 4.5 : 6.5) * scale;
    }
    ctx.lineWidth = 1;
    for (const e of edges) {
      const a = nodes.get(e.from);
      const b = nodes.get(e.to);
      if (!a || !b || !(a.shown || b.shown)) continue;
      ctx.strokeStyle = e.tx ? 'rgba(255,255,255,0.32)' : colorOf(b.state === 'unused' ? a.state : b.state, 0.55);
      ctx.setLineDash(e.tx ? [2, 4] : []);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const t = now / 1000;
    for (const n of nodes.values()) {
      if (!n.shown) continue;
      const col = COLORS[n.state] ?? COLORS.idle!;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = n.state === 'queued' ? 0.6 : 1;
      ctx.fillStyle = 'rgba(12,13,15,0.75)';
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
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
        for (const off of [0, Math.PI]) {
          ctx.beginPath();
          ctx.arc(n.sx, n.sy, n.rad + 7, a0 + off, a0 + off + Math.PI * 0.6);
          ctx.stroke();
        }
        if (!still) {
          const p = (t * 0.9) % 1;
          const rr = n.rad + 8 + p * 70;
          ctx.globalAlpha = (1 - p) * 0.4;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(n.sx, n.sy, rr, rr * 0.4, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    placeCard();
  }

  // The card for the wallet that has attention, joined to its node by a leader line.
  let cardFor: MapNode | null = null;
  function fillCard(n: MapNode | null): void {
    cardFor = n;
    if (!n) {
      card.hidden = true;
      return;
    }
    const ring = RINGS[n.ring]!;
    card.querySelector('.mc-tag')!.textContent = `${ring.label} · ${ring.year}${ring.keyOnChain ? ' · key on chain' : ''}`;
    card.querySelector('.mc-title')!.textContent = n.title;
    card.querySelector('.mc-note')!.textContent = n.note;
    const state = card.querySelector<HTMLElement>('.mc-state')!;
    state.dataset.state = n.state;
    if (n.state === 'idle') state.textContent = n.preset !== undefined ? (lastPointer === 'touch' ? 'Tap again to check' : 'Click to check') : '';
    else state.textContent = [STATE_TEXT[n.state], n.balance].filter(Boolean).join(' · ');
    card.dataset.ring = ring.keyOnChain ? 'on' : 'off';
    card.hidden = false;
  }
  function placeCard(): void {
    const n = hovered ?? focused;
    if (n !== cardFor) fillCard(n);
    if (!n || !n.shown) {
      card.style.opacity = n ? '0' : '';
      return;
    }
    card.style.opacity = '1';
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const gap = 56;
    let left = n.sx + gap;
    let flip = false;
    if (left + cw > w - 12) {
      left = n.sx - gap - cw;
      flip = true;
    }
    left = Math.max(12, left);
    // Above the node when there is open ground there; otherwise below, so the card never covers the search.
    const horizon = cy0 - Math.tan(cam.pitch) * F;
    let top = n.sy - ch - 40;
    if (top < Math.max(12, horizon + 8)) top = Math.min(h - ch - 12, n.sy + 36);
    card.style.transform = `translate(${left}px, ${top}px)`;
    const ax = flip ? left + cw : left;
    const ay = top + ch / 2;
    const ex = ax + (flip ? 18 : -18);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const dx = ex - n.sx;
    const dy = ay - n.sy;
    const len = Math.hypot(dx, dy) || 1;
    ctx.moveTo(n.sx + (dx / len) * (n.rad + 3), n.sy + (dy / len) * (n.rad + 3));
    ctx.lineTo(ex, ay);
    ctx.lineTo(ax, ay);
    ctx.stroke();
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
  const pos = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const hover = (n: MapNode | null) => {
    if (n === hovered) return;
    hovered = n;
    setTarget(focused ?? n);
    if (n) fillCard(n);
  };
  canvas.addEventListener('pointerdown', (e) => (lastPointer = e.pointerType));
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    lastPointer = e.pointerType;
    const n = hit(...pos(e));
    hover(n);
    canvas.style.cursor = n ? 'pointer' : '';
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') hover(null);
  });
  canvas.addEventListener('click', (e) => {
    const n = hit(...pos(e));
    if (!n) return hover(null);
    if (lastPointer === 'touch' && hovered !== n) return hover(n);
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
      dirty = true;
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
  void document.fonts?.ready.then(() => (dirty = true));
  resize();
  sync();

  const refresh = (id: string) => {
    if (cardFor?.id === id) fillCard(cardFor);
    dirty = true;
    if (!running) draw(0);
  };

  return {
    prepare(specs) {
      for (const [id, n] of [...nodes]) if (n.preset === undefined) nodes.delete(id);
      for (let i = edges.length - 1; i >= 0; i--) if (!edges[i]!.tx) edges.splice(i, 1);
      for (const s of specs) {
        // New wallets go on the near half of their ring, where they are easiest to see and point at.
        const n = nodes.get(s.id) ?? add(s, -Math.PI + 0.35 + hash(s.id) * (Math.PI - 0.7));
        n.state = 'queued';
        n.balance = undefined;
      }
      hovered = null;
      dirty = true;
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
      for (const s of specs) {
        // Same bearing as the key, out on the address's own ring.
        if (!nodes.has(s.id)) add({ ...s, state: s.state ?? 'idle' }, parent.bearing, { satellite: true });
        if (!edges.some((e) => e.from === parentId && e.to === s.id)) edges.push({ from: parentId, to: s.id });
      }
      refresh(parentId);
    },
    focus(id) {
      focused = id ? (nodes.get(id) ?? null) : null;
      stage.classList.toggle('is-zoomed', !!focused);
      setTarget(focused ?? hovered);
      Object.assign(goal, focused ? { tx: focused.x, tz: focused.z, ...CLOSE } : overview);
      landing?.();
      landing = null;
      dirty = true;
      if (calm.matches || !running) {
        Object.assign(cam, goal);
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

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function colorOf(state: NodeState, alpha: number): string {
  if (state === 'exposed') return `rgba(255,107,94,${alpha})`;
  if (state === 'hidden') return `rgba(163,171,255,${alpha})`;
  if (state === 'spent') return `rgba(233,189,106,${alpha})`;
  return `rgba(255,255,255,${alpha * 0.6})`;
}

/** Deterministic pseudo-random in [0, 1), so the map looks the same on every visit. */
function rand(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
