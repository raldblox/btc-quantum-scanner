/**
 * The key map: Bitcoin's output types drawn as concentric rings on a dark plane, oldest at the center,
 * seen from just above the ground. The rings turn slowly.
 *
 *   P2PK 2009 · P2PKH 2009 · P2SH 2012 · SegWit 2017 · Taproot 2021
 *
 * Rings whose type writes the public key on chain are red. Every wallet sits on the ring of its own
 * output type. Known wallets belong to a group (Satoshi era, exchanges, funds, hacked and seized), and
 * each group is joined into a constellation. The ground under the pointer rises a little wherever it
 * is, so the map reads as alive; the nearest wallet in reach takes the pointer, rises with the dots
 * around it and lights its group's lines. Selecting it opens it. During a check the camera flies to each
 * entry and stays on the last one until the visitor closes it or clicks open ground.
 *
 * One canvas with a plain 2D context and about a thousand dots. Device pixel ratio is capped at 2,
 * drawing stops off screen and in background tabs, and visitors who prefer reduced motion get no
 * rotation and cuts instead of flights.
 */
import type { Status } from './exposure';
import { RINGS, normalize, ringOf } from './rings';
import { GROUPS, WALLETS, type Group } from './wallets';

export { RINGS, normalize, ringOf };

const ECC = [0.03, 0.02, 0.025, 0.02, 0.025];
const TILT = [0.4, 1.9, 3.1, 4.4, 5.6];
const LIFT = 0.85; // how far a pointed-at wallet rises, in plane units
const SPIN = 0.018; // radians a second: one turn in about six minutes
const CLOSE = { dist: 12.5, pitch: 0.36 }; // close enough to read a wallet, far enough to see its neighbors

export type NodeState = Status | 'idle' | 'queued' | 'pending' | 'error';
export type NodeSpec = { id: string; ring: number; title: string; note: string; state?: NodeState; balance?: string };
type Cluster = Group | 'check';

type MapNode = NodeSpec & {
  state: NodeState;
  bearing: number;
  group?: Cluster;
  known?: boolean;
  satellite?: boolean;
  lift: number;
  x: number;
  z: number;
  sx: number;
  sy: number;
  gx: number;
  gy: number;
  depth: number;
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
  /** Re-aims the camera after the detail panel changes size. */
  reframe(): void;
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
  queued: 'Waiting',
};
const LABELS: Record<Cluster, string> = { ...GROUPS, check: 'Your check' };

/** A point on a ring: a faintly eccentric ellipse, turned per ring. */
function ringPoint(ring: number, a: number, r: number = RINGS[ring]!.r): [number, number] {
  const e = ECC[ring]!;
  const x0 = r * (1 + e) * Math.cos(a);
  const z0 = r * (1 - e) * Math.sin(a);
  const t = TILT[ring]!;
  return [x0 * Math.cos(t) - z0 * Math.sin(t), x0 * Math.sin(t) + z0 * Math.cos(t)];
}
/** The point on a ring at a bearing seen from the center (0 is right, -π/2 faces the viewer). */
const onRing = (ring: number, bearing: number) => ringPoint(ring, bearing - TILT[ring]!);

export function createMap(canvas: HTMLCanvasElement, panel: HTMLElement, on: { pick(id: string): void; empty(): void }): KeyMap {
  const ctx = canvas.getContext('2d')!;
  const stage = canvas.parentElement!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  // Ring dots: close together, nudged a little so a ring reads as drawn by hand, not by compass.
  const rx: number[] = [];
  const rz: number[] = [];
  const rk: number[] = [];
  RINGS.forEach((ring, k) => {
    const n = Math.round((ring.r * Math.PI * 2) / 0.2);
    for (let j = 0; j < n; j++) {
      const s = k * 1000 + j;
      const a = ((j + (rand(s * 1.7) - 0.5) * 0.5) / n) * Math.PI * 2;
      const [x, z] = ringPoint(k, a, ring.r + (rand(s * 2.9) - 0.5) * 0.09);
      rx.push(x);
      rz.push(z);
      rk.push(k);
    }
  });
  const RX = Float32Array.from(rx);
  const RZ = Float32Array.from(rz);

  // Wallets, each on its output type's ring and in its group.
  const nodes = new Map<string, MapNode>();
  const edges: { from: string; to: string }[] = [];
  for (const wl of WALLETS) {
    add({ id: normalize(wl.input), ring: ringOf(wl.input) ?? 0, title: wl.name, note: wl.note }, wl.bearing, { group: wl.group, known: true });
  }

  function add(spec: NodeSpec, bearing: number, extra: Partial<MapNode> = {}): MapNode {
    const n: MapNode = { state: 'idle', ...spec, bearing, lift: 0, x: 0, z: 0, sx: -99, sy: -99, gx: -99, gy: -99, depth: 0, rad: 6, shown: false, ...extra };
    nodes.set(spec.id, n);
    return n;
  }
  const members = (g: Cluster) => [...nodes.values()].filter((n) => n.group === g);

  // View
  let w = 0;
  let h = 0;
  let F = 1;
  let cy0 = 0;
  let top = 0;
  const overview = { tx: 0, tz: 0, dist: 18, pitch: 0.085, ox: 0, oy: 0 };
  const cam = { ...overview };
  const goal = { ...overview };
  let spin = 0;
  let spinV = SPIN;
  let hovered: MapNode | null = null;
  let focused: MapNode | null = null;
  let landing: (() => void) | null = null;
  let lastPointer = 'mouse';
  /** Where the pointer is on screen, and the patch of ground it raises, eased so it glides. */
  let pointer: { x: number; y: number } | null = null;
  const probe = { x: 0, z: 0, amp: 0 };
  let running = false;
  let visible = true;
  let dirty = true;
  let frame = 0;
  let last = performance.now();
  const glow = new Map<Cluster, number>();

  /** Where the focused wallet should sit on screen: in the open ground beside or above the panel. */
  function aim(): { ox: number; oy: number } {
    if (!focused) return { ox: 0, oy: 0 };
    const cr = canvas.getBoundingClientRect();
    const pr = panel.hidden ? null : panel.getBoundingClientRect();
    if (pr && pr.left - cr.left > w * 0.4) {
      return { ox: (pr.left - cr.left) / 2 - w / 2, oy: top + (h - top) * 0.6 - cy0 };
    }
    const floor = pr ? pr.top - cr.top : h;
    return { ox: 0, oy: top + (floor - top) * 0.72 - cy0 };
  }
  function retarget(): void {
    if (focused) Object.assign(goal, { tx: focused.x, tz: focused.z, ...CLOSE, ...aim() });
    else Object.assign(goal, overview);
  }

  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // A low camera: the horizon sits just under the hero copy, the rings spread toward the bottom edge.
    const copy = stage.querySelector<HTMLElement>('.hero-copy');
    top = copy ? copy.offsetTop + copy.offsetHeight : h * 0.5;
    const horizon = top + 24;
    const pitch = w < 700 ? 0.13 : 0.085;
    F = w < 700 ? w * 1.5 : Math.min(w, h * 1.9);
    cy0 = horizon + Math.tan(pitch) * F;
    const outer = RINGS[RINGS.length - 1]!.r;
    const room = Math.max(40, h + 30 - cy0);
    const dist = Math.max(16, outer * Math.cos(pitch) + (outer * Math.sin(pitch) * F) / room);
    Object.assign(overview, { tx: 0, tz: 0, dist, pitch, ox: 0, oy: 0 });
    retarget();
    if (!focused && !landing) Object.assign(cam, goal);
    dirty = true;
    draw(0);
  };

  function draw(dt: number): void {
    const still = calm.matches;
    const now = performance.now();
    const t = now / 1000;
    const k = (rate: number) => (still ? 1 : 1 - Math.exp(-dt * rate));

    // The rings slow to a stop while a wallet has attention, and pick up again after.
    const want = still || hovered || focused ? 0 : SPIN;
    spinV += (want - spinV) * k(2.5);
    if (Math.abs(spinV - want) < 1e-5) spinV = want;
    spin += spinV * dt;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);

    for (const n of nodes.values()) {
      const [lx, lz] = onRing(n.ring, n.bearing);
      n.x = lx * cs - lz * sn;
      n.z = lx * sn + lz * cs;
    }
    if (focused) Object.assign(goal, { tx: focused.x, tz: focused.z });

    let moving = spinV !== 0;
    const ease = k(3.4);
    for (const key of ['tx', 'tz', 'dist', 'pitch', 'ox', 'oy'] as const) {
      const d = goal[key] - cam[key];
      if (Math.abs(d) > (key === 'ox' || key === 'oy' ? 0.5 : 0.002)) moving = true;
      cam[key] += d * ease;
    }
    if (landing && Math.abs(goal.dist - cam.dist) < 0.08 && Math.abs(goal.tx - cam.tx) < 0.05 && Math.abs(goal.tz - cam.tz) < 0.05) {
      landing();
      landing = null;
    }

    // Lift: the wallet with attention rises; its neighbors rise with the ground around it (see height()).
    const lit = new Set([focused?.group, hovered?.group].filter(Boolean) as Cluster[]);
    if (pointer || probe.amp > 0.001) moving = true;
    for (const n of nodes.values()) {
      const target = n === hovered || n === focused ? 1 : 0;
      const d = target - n.lift;
      if (Math.abs(d) > 0.002) moving = true;
      n.lift = Math.abs(d) < 0.002 ? target : n.lift + d * k(7);
    }
    for (const g of new Set([...glow.keys(), ...lit])) {
      const v = glow.get(g) ?? 0;
      const target = lit.has(g) ? 1 : 0;
      const nv = still ? target : target ? Math.min(1, v + dt / 0.8) : Math.max(0, v - dt / 0.35);
      if (nv !== v) moving = true;
      if (nv === 0 && !target) glow.delete(g);
      else glow.set(g, nv);
    }
    const pulsing = [...nodes.values()].some((n) => n.shown && (n.state === 'pending' || n.state === 'exposed'));
    if (!dirty && !moving && !pulsing && !lit.size && !landing) return;
    dirty = false;

    const sp = Math.sin(cam.pitch);
    const cp = Math.cos(cam.pitch);
    const camY = cam.dist * sp;
    const camZ = cam.tz - cam.dist * cp;
    const camX = cam.tx;
    const cx = w / 2 + cam.ox;
    const cy = cy0 + cam.oy;
    const zoom = Math.max(0, Math.min(1, (overview.dist - cam.dist) / (overview.dist - CLOSE.dist)));
    const project = (x: number, y: number, z: number): [number, number, number] => {
      const dy = y - camY;
      const dz = z - camZ;
      const Zc = -dy * sp + dz * cp;
      return [cx + ((x - camX) / Zc) * F, cy - ((dy * cp + dz * sp) / Zc) * F, Zc];
    };

    // The ground point under the pointer: a ray from the camera through the pixel, met with the plane.
    if (pointer) {
      const X = (pointer.x - cx) / F;
      const Y = -(pointer.y - cy) / F;
      const dY = -sp + Y * cp;
      if (dY < -0.01) {
        const tt = -camY / dY;
        const gx = camX + tt * X;
        const gz = camZ + tt * (cp + Y * sp);
        const snap = probe.amp < 0.02;
        probe.x = snap ? gx : probe.x + (gx - probe.x) * k(14);
        probe.z = snap ? gz : probe.z + (gz - probe.z) * k(14);
      }
    }
    probe.amp += ((pointer ? 1 : 0) - probe.amp) * k(5);
    if (!pointer && probe.amp < 0.002) probe.amp = 0;

    // The ground's height: a soft swell under the pointer and a taller one under each lifted wallet.
    // Close up, a smaller swell reads the same, so it eases down as the camera comes in.
    const swell = LIFT * (1 - 0.55 * zoom);
    const bumps: [number, number, number, number][] = [];
    if (probe.amp > 0.002) bumps.push([probe.x, probe.z, 0.34 * probe.amp, 1.5]);
    for (const n of nodes.values()) if (n.lift > 0.002) bumps.push([n.x, n.z, swell * n.lift, 1.4]);
    const height = (x: number, z: number) => {
      let y = 0;
      for (const [bx, bz, a, r] of bumps) {
        const d2 = ((x - bx) ** 2 + (z - bz) ** 2) / (r * r);
        if (d2 < 5) y = Math.max(y, a * Math.exp(-d2));
      }
      return y;
    };

    ctx.clearRect(0, 0, w, h);

    // Horizon: a soft band of light and a hairline.
    const hy = cy - Math.tan(cam.pitch) * F;
    const band = ctx.createLinearGradient(0, hy - 160, 0, hy + 60);
    band.addColorStop(0, 'rgba(190,196,230,0)');
    band.addColorStop(0.73, 'rgba(200,205,235,0.14)');
    band.addColorStop(1, 'rgba(190,196,230,0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, hy - 160, w, 220);
    const line = ctx.createLinearGradient(0, 0, w, 0);
    line.addColorStop(0, 'rgba(255,255,255,0)');
    line.addColorStop(0.5, 'rgba(255,255,255,0.7)');
    line.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = line;
    ctx.fillRect(0, hy, w, 1);

    // Rings. Dots on raised ground brighten, and are kept to be joined below.
    const raised: { i: number; x: number; z: number; y: number; sx: number; sy: number }[] = [];
    for (let i = 0; i < RX.length; i++) {
      const x = RX[i]! * cs - RZ[i]! * sn;
      const z = RX[i]! * sn + RZ[i]! * cs;
      const y = bumps.length ? height(x, z) : 0;
      const [sx, sy, Zc] = project(x, y, z);
      if (Zc < 0.5 || sx < -4 || sx > w + 4 || sy < -4 || sy > h + 4) continue;
      const up = Math.min(1, y / 0.3);
      const s = Math.max(1, Math.min(3, (0.036 * F) / Zc)) * (1 + up * 0.6);
      ctx.fillStyle = RINGS[rk[i]!]!.keyOnChain ? '#ff7a6e' : '#f3f4fa';
      ctx.globalAlpha = Math.min(1, Math.min(0.9, 0.35 + 9 / Zc) + up * 0.4);
      ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
      if (y > 0.06) raised.push({ i, x, z, y, sx, sy });
    }
    ctx.globalAlpha = 1;

    // The raised dots join up: along their ring, and across to the nearest raised dot on the next ring.
    if (raised.length > 1) {
      ctx.lineWidth = 1;
      for (let a = 0; a < raised.length; a++) {
        const p = raised[a]!;
        let best: (typeof p) | null = null;
        let bd = 1.4;
        for (let b = 0; b < raised.length; b++) {
          const q = raised[b]!;
          if (q.i === p.i + 1 && rk[q.i] === rk[p.i]) {
            ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.55, (p.y + q.y) * 0.9)})`;
            ctx.beginPath();
            ctx.moveTo(p.sx, p.sy);
            ctx.lineTo(q.sx, q.sy);
            ctx.stroke();
          } else if (rk[q.i] === rk[p.i]! + 1) {
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            if (d < bd) {
              bd = d;
              best = q;
            }
          }
        }
        if (best) {
          ctx.strokeStyle = `rgba(214,218,255,${Math.min(0.4, (p.y + best.y) * 0.6)})`;
          ctx.beginPath();
          ctx.moveTo(p.sx, p.sy);
          ctx.lineTo(best.sx, best.sy);
          ctx.stroke();
        }
      }
    }

    // Ring labels hold still at the front-right while the rings turn under them.
    const labelAlpha = Math.max(0, 1 - zoom * 2.4);
    ctx.font = '10px "Fragment Mono", ui-monospace, monospace';
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
    if (labelAlpha > 0.02) {
      RINGS.forEach((ring, ri) => {
        const [x, z] = onRing(ri, -1.25);
        const [sx, sy, sz] = project(x, 0, z);
        const text = `${ring.label.toUpperCase()} · ${ring.year}`;
        if (sz < 0.5 || sx + 8 + ctx.measureText(text).width > w - 8) return;
        ctx.fillStyle = ring.keyOnChain ? `rgba(255,140,128,${0.85 * labelAlpha})` : `rgba(255,255,255,${0.5 * labelAlpha})`;
        ctx.fillText(text, sx + 8, sy + 13);
      });
    }

    // Place every node: where it stands, and where the ground under it has risen to.
    for (const n of nodes.values()) {
      const [gx, gy, gz] = project(n.x, 0, n.z);
      const [sx, sy] = project(n.x, Math.max(swell * n.lift, bumps.length ? height(n.x, n.z) : 0), n.z);
      n.gx = gx;
      n.gy = gy;
      n.sx = sx;
      n.sy = sy;
      n.depth = gz;
      n.shown = gz > 0.5 && sx > -20 && sx < w + 20 && sy > -40 && gy < h + 20;
      const scale = Math.max(0.8, Math.min(2, 18 / gz));
      n.rad = (n.satellite ? 4.2 : 5.5 + n.lift * 2) * scale;
    }

    // Constellations: each group's wallets joined in a chain. Faint at rest; drawn out when the group is lit.
    const clusters = new Set([...nodes.values()].map((n) => n.group).filter(Boolean) as Cluster[]);
    for (const g of clusters) {
      const ms = members(g);
      if (ms.length < 2) continue;
      const on = glow.get(g) ?? 0;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      ctx.strokeStyle = `rgba(255,255,255,${0.16 * (1 - on)})`;
      ctx.beginPath();
      for (let i = 1; i < ms.length; i++) {
        if (!ms[i - 1]!.shown && !ms[i]!.shown) continue;
        ctx.moveTo(ms[i - 1]!.sx, ms[i - 1]!.sy);
        ctx.lineTo(ms[i]!.sx, ms[i]!.sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (on <= 0) continue;

      // Drawn segment by segment, then a spark runs the chain while it stays lit.
      const segs = ms.length - 1;
      const red = g === 'satoshi' ? '255,150,138' : '214,218,255';
      ctx.strokeStyle = `rgba(${red},${0.75 * Math.min(1, on * 1.4)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < segs; i++) {
        const f = Math.max(0, Math.min(1, on * segs * 1.15 - i));
        if (f <= 0) break;
        const a = ms[i]!;
        const b = ms[i + 1]!;
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(a.sx + (b.sx - a.sx) * f, a.sy + (b.sy - a.sy) * f);
      }
      ctx.stroke();
      if (on >= 1 && !still) {
        const s = ((t / 2.2) % 1) * segs;
        const i = Math.min(segs - 1, Math.floor(s));
        const a = ms[i]!;
        const b = ms[i + 1]!;
        const f = s - i;
        ctx.fillStyle = `rgba(${red},0.95)`;
        ctx.beginPath();
        ctx.arc(a.sx + (b.sx - a.sx) * f, a.sy + (b.sy - a.sy) * f, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // The group's name, under the middle of its wallets.
      const shown = ms.filter((m) => m.shown);
      if (shown.length) {
        const mx = shown.reduce((s2, m) => s2 + m.gx, 0) / shown.length;
        const my = Math.max(...shown.map((m) => m.gy));
        const text = `${LABELS[g].toUpperCase()} · ${ms.length}`;
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = `rgba(255,255,255,${0.6 * on})`;
        ctx.fillText(text, Math.max(8, Math.min(w - tw - 8, mx - tw / 2)), Math.min(h - 10, my + 26));
      }
    }

    // A public key's addresses, joined to it.
    ctx.lineWidth = 1;
    for (const e of edges) {
      const a = nodes.get(e.from);
      const b = nodes.get(e.to);
      if (!a || !b || !(a.shown || b.shown)) continue;
      ctx.strokeStyle = colorOf(b.state === 'unused' ? a.state : b.state, 0.55);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }

    // Nodes, far to near.
    const order = [...nodes.values()].filter((n) => n.shown).sort((a, b) => b.depth - a.depth);
    for (const n of order) {
      const col = COLORS[n.state] ?? COLORS.idle!;
      ctx.globalAlpha = n.state === 'queued' ? 0.6 : 1;
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = col;
      ctx.fillStyle = 'rgba(12,13,15,0.85)';
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, Math.max(1.6, n.rad * 0.32), 0, Math.PI * 2);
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
      }
      ctx.globalAlpha = 1;
    }

    if (pointer) choose(pointer.x, pointer.y, lastPointer === 'touch' ? 44 : 96);

    // The pointed-at wallet's name, beside it. The focused one has the panel instead.
    if (hovered && hovered !== focused && hovered.shown && hovered.lift > 0.05) label(hovered);
    if (focused?.shown) leader(focused);
  }

  function label(n: MapNode): void {
    const ring = RINGS[n.ring]!;
    const tag = `${ring.label.toUpperCase()} · ${ring.year}${ring.keyOnChain ? ' · KEY ON CHAIN' : ''}`;
    const state = n.state === 'idle' ? (lastPointer === 'touch' ? 'Tap again to open' : 'Click to open') : [STATE_TEXT[n.state], n.balance].filter(Boolean).join(' · ');
    ctx.save();
    ctx.globalAlpha = Math.min(1, n.lift * 1.5);
    ctx.shadowColor = 'rgba(12,13,15,0.95)';
    ctx.shadowBlur = 8;
    ctx.font = '500 15px Outfit, system-ui, sans-serif';
    const titleW = ctx.measureText(n.title).width;
    ctx.font = '10px "Fragment Mono", ui-monospace, monospace';
    const tagW = ctx.measureText(tag).width;
    const width = Math.max(titleW, tagW);
    const right = n.sx + n.rad + 14 + width < w - 12;
    const x = right ? n.sx + n.rad + 14 : n.sx - n.rad - 14 - width;
    const y = n.sy - 6;
    ctx.fillStyle = ring.keyOnChain ? 'rgba(255,140,128,0.95)' : 'rgba(255,255,255,0.62)';
    ctx.fillText(tag, x, y - 14);
    ctx.font = '500 15px Outfit, system-ui, sans-serif';
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillText(n.title, x, y + 4);
    ctx.font = '10px "Fragment Mono", ui-monospace, monospace';
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
    ctx.fillStyle = n.state === 'exposed' ? '#ff8c80' : 'rgba(255,255,255,0.62)';
    ctx.fillText(state.toUpperCase(), x, y + 22);
    ctx.restore();
  }

  /** A line from the focused wallet to the edge of the panel that describes it. */
  function leader(n: MapNode): void {
    if (panel.hidden) return;
    const cr = canvas.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const left = pr.left - cr.left;
    const ptop = pr.top - cr.top;
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (left > n.sx + 24) {
      const ty = Math.max(ptop + 28, Math.min(ptop + pr.height - 28, n.sy));
      ctx.moveTo(n.sx + n.rad + 4, n.sy);
      ctx.lineTo(left - 24, ty);
      ctx.lineTo(left, ty);
    } else if (ptop > n.sy + 24) {
      const tx = Math.max(left + 28, Math.min(left + pr.width - 28, n.sx));
      ctx.moveTo(n.sx, n.sy + n.rad + 4);
      ctx.lineTo(tx, ptop - 18);
      ctx.lineTo(tx, ptop);
    }
    ctx.stroke();
  }

  // Pointer. The nearest wallet in reach takes the pointer, measured to the whole column from where it
  // stands to where it has risen, so a wallet that lifts away from the cursor keeps it. Another wallet
  // only takes over when it is clearly nearer, so the choice never flickers between two.
  const reachOf = (n: MapNode, x: number, y: number) => segment(x, y, n.gx, n.gy, n.sx, n.sy) - n.rad;
  function nearest(x: number, y: number, reach: number): MapNode | null {
    let best: MapNode | null = null;
    let bd = reach;
    for (const n of nodes.values()) {
      if (!n.shown) continue;
      const d = reachOf(n, x, y);
      if (d < bd) {
        best = n;
        bd = d;
      }
    }
    return best;
  }
  function choose(x: number, y: number, reach: number): void {
    let next = nearest(x, y, reach);
    if (hovered?.shown && next !== hovered) {
      const cur = reachOf(hovered, x, y);
      if (cur < reach * 1.3 && (!next || reachOf(next, x, y) > cur - 18)) next = hovered;
    }
    if (next !== hovered) {
      hovered = next;
      dirty = true;
    }
    canvas.style.cursor = hovered ? 'pointer' : '';
  }
  const pos = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  canvas.addEventListener('pointerdown', (e) => (lastPointer = e.pointerType));
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    lastPointer = e.pointerType;
    const [x, y] = pos(e);
    pointer = { x, y };
    choose(x, y, 96);
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    pointer = null;
    hovered = null;
    canvas.style.cursor = '';
    dirty = true;
  });
  canvas.addEventListener('click', (e) => {
    const [x, y] = pos(e);
    if (lastPointer === 'touch') {
      // First tap raises the nearest wallet, a second tap on it opens it.
      const n = nearest(x, y, 44);
      pointer = null;
      if (!n) {
        hovered = null;
        dirty = true;
        return on.empty();
      }
      if (n !== hovered && n !== focused) {
        hovered = n;
        dirty = true;
        return;
      }
      hovered = null;
      return on.pick(n.id);
    }
    choose(x, y, 96);
    if (hovered) on.pick(hovered.id);
    else on.empty();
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

  const refresh = () => {
    dirty = true;
    if (!running) draw(0);
  };

  return {
    prepare(specs) {
      for (const s of specs) {
        // A new wallet goes on the near half of its ring, where it is easiest to see and point at.
        // Earlier checks stay on the map, so the visitor can hop back to them.
        const n = nodes.get(s.id) ?? add(s, -Math.PI + 0.35 + hash(s.id) * (Math.PI - 0.7) - spin, { group: 'check' });
        n.state = 'queued';
        n.balance = undefined;
      }
      hovered = null;
      refresh();
    },
    update(id, patch) {
      const n = nodes.get(id);
      if (!n) return;
      Object.assign(n, patch);
      refresh();
    },
    link(parentId, specs) {
      const parent = nodes.get(parentId);
      if (!parent) return;
      for (const s of specs) {
        // Same bearing as the key, out on the address's own ring.
        if (!nodes.has(s.id)) add({ ...s, state: s.state ?? 'idle' }, parent.bearing, { satellite: true });
        if (!edges.some((e) => e.from === parentId && e.to === s.id)) edges.push({ from: parentId, to: s.id });
      }
      refresh();
    },
    focus(id) {
      focused = id ? (nodes.get(id) ?? null) : null;
      retarget();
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
    reframe() {
      retarget();
      refresh();
    },
  };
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

/** Distance from a point to a segment, in pixels. */
function segment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
