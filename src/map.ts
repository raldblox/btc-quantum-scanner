/**
 * The key map: three rings on a dark plane around Bitcoin, seen from just above the ground, by how long
 * an attacker would have to break each wallet's key (see RINGS). The rings turn slowly.
 *
 *   exposed by output type · exposed by a spend · not exposed
 *
 * Every wallet sits on its ring among the largest addresses on chain, each a small dot. A wallet moves
 * rings when a live check finds its key has been revealed. The nearest wallet in reach takes the pointer and rises; the ground and
 * the addresses around it rise by how close they are, joined by lines that fade with distance.
 * Selecting it opens it. The large addresses only answer the pointer once a wallet is open, so on the
 * overview they never get in the way of the named wallets. Color carries one meaning: red is
 * a public key on chain behind the coins, everything else is white. During a check the camera flies to each
 * entry and stays on the last one until the visitor closes it or clicks open ground.
 *
 * "Arrange by" sorts the same nodes into sectors across the near half of the plane, by output type, holder
 * or balance rank. Each keeps its ring, so distance from the center still reads as exposure, and the rings
 * stop turning so the sectors hold still. Each sector is labelled with its count, its BTC and the share
 * behind a key on chain.
 *
 * One canvas with a plain 2D context and about a thousand dots. Device pixel ratio is capped at 2,
 * drawing stops off screen and in background tabs, and visitors who prefer reduced motion get no
 * rotation and cuts instead of flights.
 */
import { formatBtc, type Status } from './exposure';
import { RICH, RICH_BY_ADDRESS, richName, SAMPLES } from './rich';
import { RINGS, TYPES, normalize, ringOf, typeOf } from './rings';
import { GROUPS, WALLETS, type Group } from './wallets';

export { RINGS, normalize, ringOf };

const DONE: ReadonlySet<NodeState> = new Set(['exposed', 'hidden', 'spent', 'unused', 'unknown']);

const ECC = [0.03, 0.022, 0.026];
const TILT = [0.4, 2.3, 4.4];
const LIFT = 0.55; // how far a pointed-at wallet rises, in plane units
const SPIN = 0.018; // radians a second for the outer ring: one turn in about six minutes
const ORBIT = RINGS.map((ring) => (RINGS[2]!.r / ring.r) ** 1.5);
const BELT = 0.55; // how far a ring's wallets scatter either side of its line, in plane units
const CLOSE = { dist: 7.5, pitch: 0.36 }; // close enough to read a wallet, far enough to see its neighbors

export type NodeState = Status | 'idle' | 'queued' | 'pending' | 'error';
export type NodeSpec = { id: string; ring: number; title: string; note: string; state?: NodeState; balance?: string };
type Cluster = Group | 'check' | 'sample';

type MapNode = NodeSpec & {
  state: NodeState;
  bearing: number;
  group?: Cluster;
  known?: boolean;
  satellite?: boolean;
  /** The radius it is drawn at, easing toward its ring's after it changes rings. */
  r: number;
  /** Where it sits across its belt, from -BELT to BELT. */
  off: number;
  /** Its bearing at rest on its ring, and, while the map is arranged, the angle on the plane it moves to. */
  base: number;
  to?: number;
  /** One of the largest addresses; weight runs 0 to 1 with its balance. */
  rich?: boolean;
  weight?: number;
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
  /** Adds nodes for a new check, each on its ring, and marks them queued. */
  prepare(specs: NodeSpec[]): void;
  update(id: string, patch: Partial<NodeSpec>): void;
  /** Adds the addresses made from a public key as linked nodes on their own rings. */
  link(parentId: string, specs: NodeSpec[]): void;
  /** Flies the camera to a node, or back to the overview with null. Resolves when the flight lands. */
  focus(id: string | null): Promise<void>;
  /** Re-aims the camera after the detail panel changes size. */
  reframe(): void;
  /** Sorts the nodes into sectors by an attribute, or back onto their turning rings with 'exposure'. */
  arrange(by: Arrangement): void;
};

export type Arrangement = 'exposure' | 'type' | 'holder' | 'balance';

/** Whether a holder moves at this share in the BIP-360 estimate under "How the verdicts work". */
export function migrates(id: string, share: number): boolean {
  return hash(`${id}#p2mr`) < share;
}

const COLORS: Record<string, string> = {
  exposed: '#ff2e63',
  hidden: 'rgba(150,240,255,0.95)',
  spent: 'rgba(255,46,99,0.6)',
  unused: 'rgba(255,255,255,0.55)',
  unknown: 'rgba(255,255,255,0.55)',
  error: 'rgba(255,255,255,0.55)',
  idle: 'rgba(255,255,255,0.92)',
  queued: 'rgba(255,255,255,0.6)',
  pending: '#ffffff',
};
const STATE_TEXT: Partial<Record<NodeState, string>> = {
  exposed: 'Key exposed',
  hidden: 'Key hidden',
  spent: 'Key exposed, empty',
  unused: 'Unused',
  unknown: 'Unknown',
  error: 'Not checked',
  pending: 'Checking…',
  queued: 'Waiting',
};

/** A point on a ring: a faintly eccentric ellipse, turned per ring. */
function ringPoint(ring: number, a: number, r: number = RINGS[ring]!.r): [number, number] {
  const e = ECC[ring]!;
  const x0 = r * (1 + e) * Math.cos(a);
  const z0 = r * (1 - e) * Math.sin(a);
  const t = TILT[ring]!;
  return [x0 * Math.cos(t) - z0 * Math.sin(t), x0 * Math.sin(t) + z0 * Math.cos(t)];
}
/** The point on a ring at a bearing seen from the center (0 is right, -π/2 faces the viewer). */
const onRing = (ring: number, bearing: number, r?: number) => ringPoint(ring, bearing - TILT[ring]!, r);

/** Per ring, in BTC: how much the largest addresses hold, and how much of it sits behind a visible key. */
export const STATS = RINGS.map((_, ri) => {
  const on = RICH.filter((r) => ringOf(r.address, r.status) === ri);
  const sum = (xs: typeof RICH) => xs.reduce((a, r) => a + r.sats, 0) / 1e8;
  return { total: sum(on), exposed: sum(on.filter((r) => r.status === 'exposed')), count: on.length };
});

export function createMap(canvas: HTMLCanvasElement, panel: HTMLElement, on: { pick(id: string): void; empty(): void }): KeyMap {
  const ctx = canvas.getContext('2d')!;
  const stage = canvas.parentElement!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  // Wallets, each on its ring and in its group. Those in the snapshot start where it placed them.
  const nodes = new Map<string, MapNode>();
  const edges: { from: string; to: string }[] = [];
  for (const wl of WALLETS) {
    const id = normalize(wl.input);
    add({ id, ring: ringOf(wl.input, RICH_BY_ADDRESS.get(id)?.status) ?? 0, title: wl.name, note: wl.note }, wl.bearing, { group: wl.group, known: true });
  }

  // The largest addresses, scattered around their own rings. A named wallet keeps its own node, and
  // each ring's sample wallet is named and always pointable (see SAMPLES).
  const most = Math.log10(Math.max(1, Math.max(...RICH.map((r) => r.sats))));
  const least = Math.log10(Math.max(1, Math.min(...RICH.map((r) => r.sats))));
  for (const r of RICH) {
    // Addresses emptied between the dump and their check have nothing to show.
    if (nodes.has(r.address) || r.sats === 0) continue;
    const ring = ringOf(r.address, r.status);
    if (ring === null) continue;
    const sample = SAMPLES.has(r.address);
    add(
      { id: r.address, ring, title: richName(r), note: '', state: r.status, balance: `${formatBtc(r.sats)} BTC` },
      hash(r.address) * Math.PI * 2,
      sample ? { group: 'sample' } : { rich: true, weight: most > least ? (Math.log10(r.sats) - least) / (most - least) : 0.5 },
    );
  }

  function add(spec: NodeSpec, bearing: number, extra: Partial<MapNode> = {}): MapNode {
    const off = (hash(`${spec.id}~`) + hash(`${spec.id}~~`) - 1) * BELT;
    const n: MapNode = { state: 'idle', ...spec, bearing, base: bearing, r: RINGS[spec.ring]!.r, off, lift: 0, x: 0, z: 0, sx: -99, sy: -99, gx: -99, gy: -99, depth: 0, rad: 6, shown: false, ...extra };
    nodes.set(spec.id, n);
    return n;
  }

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
  let mode: Arrangement = 'exposure';
  let sectors: Sector[] = [];
  let shown = 0; // how far the sector labels have faded in, 0 to 1
  let focused: MapNode | null = null;
  let landing: (() => void) | null = null;
  let lastPointer = 'mouse';
  /** Where the pointer is on screen. */
  let pointer: { x: number; y: number } | null = null;
  let running = false;
  let visible = true;
  let dirty = true;
  let frame = 0;
  let last = performance.now();

  /** Where the focused wallet should sit on screen: in the open ground beside or above the panel. */
  function aim(): { ox: number; oy: number } {
    if (!focused) return { ox: 0, oy: 0 };
    const cr = canvas.getBoundingClientRect();
    const pr = panel.hidden ? null : panel.getBoundingClientRect();
    if (pr && pr.right - cr.left < w * 0.6) {
      // Panel on the left: the wallet sits in the middle of the open ground to its right.
      return { ox: (pr.right - cr.left + w) / 2 - w / 2, oy: top + (h - top) * 0.6 - cy0 };
    }
    const floor = pr ? pr.top - cr.top : h;
    return { ox: 0, oy: top + (floor - top) * 0.72 - cy0 };
  }
  function retarget(): void {
    if (focused) Object.assign(goal, { tx: focused.x, tz: focused.z, ...CLOSE, ...aim() });
    else Object.assign(goal, mode === 'exposure' ? overview : plan());
  }

  /** Arranged, the camera looks down on the plane from higher up, far enough back that every sector and its label fit under the hero copy. */
  function plan(): typeof overview {
    const pitch = w < 700 ? 0.6 : 0.42;
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    const R = RINGS[2]!.r + 1.2;
    const box = (dist: number) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      // The whole outer ring, so its far side and the coin at the center stay clear of the search above.
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        const dy = -dist * sp;
        const dz = R * Math.sin(a) + dist * cp;
        const Zc = -dy * sp + dz * cp;
        const x = ((R * Math.cos(a)) / Zc) * F;
        const y = (-(dy * cp + dz * sp) / Zc) * F;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { x0, x1, y0, y1 };
    };
    const roomH = h - top - 120;
    const roomW = w - (w < 700 ? 170 : 260); // room either side for the side labels
    let lo = 4;
    let hi = 200;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const b = box(mid);
      if (b.y1 - b.y0 > roomH || b.x1 - b.x0 > roomW) lo = mid;
      else hi = mid;
    }
    const b = box(hi);
    // Centered in the room, a little lower to leave space for the labels under the near sectors.
    const want = top + 28 + roomH / 2;
    return { tx: 0, tz: 0, dist: hi, pitch, ox: 0, oy: want - cy0 - (b.y0 + b.y1) / 2 };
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
    const dist = Math.max(9, outer * Math.cos(pitch) + (outer * Math.sin(pitch) * F) / room);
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
    const want = still || hovered || focused || mode !== 'exposure' ? 0 : SPIN;
    spinV += (want - spinV) * k(2.5);
    if (Math.abs(spinV - want) < 1e-5) spinV = want;
    spin += spinV * dt;
    // Each ring orbits the center at its own pace, inner rings faster, as planets do (Kepler's third law).
    const CS = RINGS.map((_, ri) => Math.cos(spin * ORBIT[ri]!));
    const SN = RINGS.map((_, ri) => Math.sin(spin * ORBIT[ri]!));

    let drifting = false;
    for (const n of nodes.values()) {
      const target = RINGS[n.ring]!.r;
      if (n.r !== target) {
        n.r += (target - n.r) * k(2.2);
        if (Math.abs(target - n.r) < 0.002) n.r = target;
        drifting = true;
      }
      // Into its sector, or back to its place on the ring, each at a slightly different pace.
      const goalB = n.to === undefined ? n.base : n.to - spin * ORBIT[n.ring]!;
      const d = Math.atan2(Math.sin(goalB - n.bearing), Math.cos(goalB - n.bearing));
      if (Math.abs(d) > 1e-4) {
        n.bearing += d * k(1.6 + hash(`${n.id}^`) * 1.8);
        drifting = true;
      } else n.bearing = goalB;
      const [lx, lz] = onRing(n.ring, n.bearing, n.r + n.off);
      const cs = CS[n.ring]!;
      const sn = SN[n.ring]!;
      n.x = lx * cs - lz * sn;
      n.z = lx * sn + lz * cs;
    }
    if (focused) Object.assign(goal, { tx: focused.x, tz: focused.z });

    const fade = mode === 'exposure' || focused ? 0 : 1;
    if (shown !== fade) {
      shown += (fade - shown) * k(3);
      if (Math.abs(fade - shown) < 0.01) shown = fade;
      drifting = true;
    }
    let moving = spinV !== 0 || drifting;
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

    // Lift: only the wallet with attention rises, and the ring under it rises with it (see height()).
    if (pointer) moving = true;
    for (const n of nodes.values()) {
      const target = n === hovered || n === focused ? 1 : 0;
      const d = target - n.lift;
      if (Math.abs(d) > 0.002) moving = true;
      n.lift = Math.abs(d) < 0.002 ? target : n.lift + d * k(7);
    }
    const pulsing = [...nodes.values()].some((n) => n.shown && (n.state === 'pending' || (n.state === 'exposed' && !n.rich)));
    if (!dirty && !moving && !pulsing && !landing) return;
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

    // The ground's height: a swell under each lifted wallet. Close up, a smaller swell reads the same, so it eases down as the camera comes in.
    const swell = LIFT * (1 - 0.55 * zoom);
    const bumps: [number, number, number, number][] = [];
    for (const n of nodes.values()) if (n.lift > 0.002) bumps.push([n.x, n.z, swell * n.lift, 1.15]);
    const height = (x: number, z: number) => {
      let y = 0;
      for (const [bx, bz, a, r] of bumps) {
        const d2 = ((x - bx) ** 2 + (z - bz) ** 2) / (r * r);
        if (d2 < 5) y = Math.max(y, a * Math.exp(-d2));
      }
      return y;
    };

    ctx.clearRect(0, 0, w, h);

    // Horizon: a soft band of light and a hairline. Arranged, the camera looks down and the horizon would
    // cross the hero copy, so it fades out with the sector labels coming in.
    const hy = cy - Math.tan(cam.pitch) * F;
    ctx.globalAlpha = 1 - shown;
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
    ctx.globalAlpha = 1;

    // Rings: one hairline each, turning with its wallets. Every dot on the map is a real address.
    ctx.strokeStyle = 'rgba(238,240,246,0.16)';
    ctx.lineWidth = 1;
    RINGS.forEach((ring, ri) => {
      ctx.beginPath();
      for (let j = 0; j <= 96; j++) {
        const [lx, lz] = ringPoint(ri, (j / 96) * Math.PI * 2, ring.r);
        const x = lx * CS[ri]! - lz * SN[ri]!;
        const z = lx * SN[ri]! + lz * CS[ri]!;
        const [sx, sy, Zc] = project(x, bumps.length ? height(x, z) : 0, z);
        if (Zc < 0.5) continue;
        if (j === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    });

    // Sector edges: a hairline from the inner ring out past the outer one.
    if (shown > 0) {
      ctx.strokeStyle = `rgba(255,255,255,${0.2 * shown})`;
      ctx.lineWidth = 1;
      for (const s of sectors.slice(1)) {
        const a = s.from - GAP / 2;
        const [x0, y0] = project(Math.cos(a) * (RINGS[0]!.r - 0.7), 0, Math.sin(a) * (RINGS[0]!.r - 0.7));
        const [x1, y1] = project(Math.cos(a) * (RINGS[2]!.r + 0.8), 0, Math.sin(a) * (RINGS[2]!.r + 0.8));
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }

    // Bitcoin at the center: the mass every ring orbits. Solid, and drawn at its own depth among the
    // wallets, so those behind it are hidden and those in front pass over it.
    const [bx, by, bz] = project(0, 0.2, 0);
    const core = () => {
      if (bz > 0.5) {
        const r = Math.max(7, (0.3 * F) / bz);
        const g = ctx.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.1, bx, by, r);
        g.addColorStop(0, '#ffc77a');
        g.addColorStop(0.55, '#f7931a');
        g.addColorStop(1, '#a85a06');
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.font = `600 ${Math.round(r * 1.15)}px Barlow, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('₿', bx, by + r * 0.05);
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
      }
    };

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
      const scale = Math.max(0.8, Math.min(2, 11 / gz));
      n.rad = n.rich && n.lift < 0.05 ? 1.3 + (n.weight ?? 0) * 2.2 * Math.min(1.4, scale) : (n.satellite ? 4.2 : 5.5 + n.lift * 2) * scale;
    }

    // Constellation: around each lifted wallet, the nearby addresses join it and each other. A line's
    // strength is how close its ends are to the wallet, so the web fades out with distance.
    // Only on the rings: arranged, the sectors pack wallets so tightly that the web would be a blur, and costly.
    const REACH = 1.7;
    for (const l of nodes.values()) {
      if (mode !== 'exposure' || l.lift < 0.01 || !l.shown) continue;
      let near: { n: MapNode; p: number; d: number }[] = [];
      for (const n of nodes.values()) {
        if (n === l || !n.shown) continue;
        const d = Math.hypot(n.x - l.x, n.z - l.z);
        if (d < REACH) near.push({ n, p: Math.exp(-((d / (REACH * 0.6)) ** 2)), d });
      }
      // The closest few carry the picture; the rest would be faint lines at a quadratic cost.
      if (near.length > 24) near = near.sort((u, v) => u.d - v.d).slice(0, 24);
      // Hairlines: these show who is nearby, across belts, not a link between owners. A public key's own
      // addresses get the heavier, colored line below.
      ctx.lineWidth = 0.75;
      for (const { n, p } of near) {
        ctx.strokeStyle = `rgba(255,255,255,${0.45 * p * l.lift})`;
        ctx.beginPath();
        ctx.moveTo(l.sx, l.sy);
        ctx.lineTo(n.sx, n.sy);
        ctx.stroke();
      }
      // Each neighbor also joins its two nearest neighbors, so the web reads as a constellation.
      const drawn = new Set<string>();
      for (const a of near) {
        const closest = near
          .filter((b) => b !== a)
          .map((b) => ({ b, d: Math.hypot(a.n.x - b.n.x, a.n.z - b.n.z) }))
          .sort((u, v) => u.d - v.d)
          .slice(0, 2);
        for (const { b } of closest) {
          const pair = a.n.id < b.n.id ? `${a.n.id}|${b.n.id}` : `${b.n.id}|${a.n.id}`;
          if (drawn.has(pair)) continue;
          drawn.add(pair);
          ctx.strokeStyle = `rgba(255,255,255,${0.3 * Math.min(a.p, b.p) * l.lift})`;
          ctx.beginPath();
          ctx.moveTo(a.n.sx, a.n.sy);
          ctx.lineTo(b.n.sx, b.n.sy);
          ctx.stroke();
        }
      }
    }

    // A public key's addresses, joined to it.
    ctx.lineWidth = 1.25;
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
    let cored = false;
    for (const n of order) {
      if (!cored && n.depth < bz) {
        core();
        cored = true;
      }
      const col = COLORS[n.state] ?? COLORS.idle!;
      if (n.rich && n.lift < 0.05) {
        // A large address at rest: a plain dot, sized by balance.
        ctx.fillStyle = n.state === 'exposed' || n.state === 'spent' ? '#ff2e63' : '#ffffff';
        ctx.globalAlpha = Math.min(1, 0.55 + 6 / n.depth);
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        continue;
      }
      ctx.globalAlpha = n.state === 'queued' ? 0.6 : 1;
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = col;
      ctx.fillStyle = 'rgba(5,7,12,0.85)';
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, Math.max(1.6, n.rad * 0.32), 0, Math.PI * 2);
      ctx.fill();
      if (n.state === 'exposed' && !n.rich && !still) {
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
    if (!cored) core();
    if (shown > 0.01) sectorLabels(project);

    if (pointer) choose(pointer.x, pointer.y, lastPointer === 'touch' ? 44 : 96);

    // The pointed-at wallet's name, beside it. The focused one has the panel instead.
    if (hovered && hovered !== focused && hovered.shown && hovered.lift > 0.05) label(hovered);
    if (focused?.shown) leader(focused);
  }

  function label(n: MapNode): void {
    const type = typeOf(n.id);
    const tag = `${type === null ? '' : `${TYPES[type]!.label} · `}${RINGS[n.ring]!.label}`.toUpperCase();
    const state = n.state === 'idle' ? (lastPointer === 'touch' ? 'Tap again to open' : 'Click to open') : [STATE_TEXT[n.state], n.balance].filter(Boolean).join(' · ');
    ctx.save();
    ctx.globalAlpha = Math.min(1, n.lift * 1.5);
    ctx.shadowColor = 'rgba(5,7,12,0.95)';
    ctx.shadowBlur = 8;
    ctx.font = '500 15px Barlow, system-ui, sans-serif';
    const titleW = ctx.measureText(n.title).width;
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    const tagW = ctx.measureText(tag).width;
    const width = Math.max(titleW, tagW);
    const right = n.sx + n.rad + 14 + width < w - 12;
    const x = right ? n.sx + n.rad + 14 : n.sx - n.rad - 14 - width;
    const y = n.sy - 6;
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.fillText(tag, x, y - 14);
    ctx.font = '500 15px Barlow, system-ui, sans-serif';
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillText(n.title, x, y + 4);
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
    ctx.fillStyle = n.state === 'exposed' || n.state === 'spent' ? '#ff6b8f' : 'rgba(255,255,255,0.62)';
    ctx.fillText(state.toUpperCase(), x, y + 22);
    ctx.restore();
  }

  /** Each sector's name and figures, on the ground just past the outer ring. */
  function sectorLabels(project: (x: number, y: number, z: number) => [number, number, number]): void {
    ctx.save();
    ctx.shadowColor = 'rgba(5,7,12,0.95)';
    ctx.shadowBlur = 8;
    const R = RINGS[2]!.r + 0.9;
    const taken: [number, number, number, number][] = [];
    for (const s of sectors) {
      const a = (s.from + s.to) / 2;
      const [sx, sy0, Zc] = project(Math.cos(a) * R, 0, Math.sin(a) * R);
      if (Zc < 0.5) continue;
      // The label sits outside the rings: above the far sectors, below the near ones, beside the sides.
      const c = Math.cos(a);
      const align: CanvasTextAlign = c > 0.45 ? 'left' : c < -0.45 ? 'right' : 'center';
      let sy = Math.min(Math.sin(a) > 0 ? sy0 - 30 : sy0 + (Math.abs(c) > 0.45 ? -8 : 12), h - 82);
      const room = Math.abs(project(Math.cos(s.to) * R, 0, Math.sin(s.to) * R)[0] - project(Math.cos(s.from) * R, 0, Math.sin(s.from) * R)[0]);
      const small = room < 96 || w < 700;
      const pct = s.sats ? `${Math.round((s.exposed / s.sats) * 100)}%` : '';
      const btc = s.sats ? `${compact(s.sats / 1e8)} BTC` : '';
      const lines = [
        { text: s.label, font: `500 ${small ? 12 : 14}px Barlow, system-ui, sans-serif`, color: 'rgba(255,255,255,0.95)' },
        { text: small ? [s.count.toLocaleString('en-US'), pct && `${pct} exposed`].filter(Boolean).join(' · ') : [`${s.count.toLocaleString('en-US')} ${s.count === 1 ? 'address' : 'addresses'}`, btc].filter(Boolean).join(' · '), font: '10px "JetBrains Mono", ui-monospace, monospace', color: small && pct ? '#ff6b8f' : 'rgba(255,255,255,0.62)' },
        ...(s.sats && !small ? [{ text: `${pct} key exposed`, font: '10px "JetBrains Mono", ui-monospace, monospace', color: '#ff6b8f' }] : []),
      ];
      // Kept on screen: a side label that would run off the edge slides back in.
      const bw = Math.max(...lines.map((l) => ((ctx.font = l.font), ctx.measureText(l.text).width + 4)));
      const x = align === 'left' ? Math.min(sx + 8, w - 8 - bw) : align === 'right' ? Math.max(sx - 8, 8 + bw) : Math.max(8 + bw / 2, Math.min(w - 8 - bw / 2, sx));
      // Below any label already drawn that it would overlap.
      const left = align === 'left' ? x : align === 'right' ? x - bw : x - bw / 2;
      const tall = 4 + lines.length * 14;
      for (let i = 0; i < 40 && taken.some(([l, t, r, b]) => left < r && left + bw > l && sy - 12 < b && sy - 12 + tall > t); i++) sy += 4;
      taken.push([left, sy - 12, left + bw, sy - 12 + tall]);
      ctx.globalAlpha = shown;
      ctx.textAlign = align;
      lines.forEach((l, i) => {
        ctx.font = l.font;
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, x, sy + (i === 0 ? 0 : 2 + i * 14));
      });
    }
    ctx.restore();
  }

  /** Recomputes the sectors for the current arrangement and gives every node its angle in one. */
  function layout(): void {
    const m = mode;
    if (m === 'exposure') {
      sectors = [];
      for (const n of nodes.values()) n.to = undefined;
      return;
    }
    // A key's own addresses join its sector, except by output type, where each has its own.
    const parent = new Map(edges.map((e) => [e.to, e.from]));
    const keyed = [...nodes.values()].map((n) => {
      const p = n.satellite && m !== 'type' ? nodes.get(parent.get(n.id) ?? '') : undefined;
      return { n, key: sectorOf(p ?? n, m) };
    });
    const order = SECTORS[m];
    const used = order.filter((label) => keyed.some((x) => x.key === label));
    // Widths grow with the square root of the count, so a handful of named wallets still gets room.
    const weight = used.map((label) => Math.max(9, Math.sqrt(keyed.filter((x) => x.key === label).length)));
    const total = weight.reduce((a, b) => a + b, 0);
    const span = ARC[1] - ARC[0] - GAP * (used.length - 1);
    let at = ARC[0];
    sectors = used.map((label, i) => {
      const from = at;
      const to = at + (span * weight[i]!) / total;
      at = to + GAP;
      const members = keyed.filter((x) => x.key === label).map((x) => x.n);
      let sats = 0;
      let exposed = 0;
      for (const n of members) {
        // A wallet not yet checked on this visit counts with the snapshot's verdict.
        const r = RICH_BY_ADDRESS.get(n.id);
        const v = r?.sats ?? 0;
        sats += v;
        if ((DONE.has(n.state) ? n.state : r?.status) === 'exposed') exposed += v;
      }
      const pad = Math.min(0.05, (to - from) * 0.12);
      for (const n of members) n.to = from + pad + hash(`${n.id}#a`) * (to - from - pad * 2);
      return { label, from, to, count: members.length, sats, exposed };
    });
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
    const right = pr.right - cr.left;
    if (right < n.sx - 24) {
      const ty = Math.max(ptop + 28, Math.min(ptop + pr.height - 28, n.sy));
      ctx.moveTo(n.sx - n.rad - 4, n.sy);
      ctx.lineTo(right + 24, ty);
      ctx.lineTo(right, ty);
    } else if (left > n.sx + 24) {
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
      if (!n.shown || (n.rich && !focused)) continue;
      // Named wallets and your own checks win over a large address at a similar distance.
      const d = reachOf(n, x, y) - (n.rich ? 0 : 24);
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
  // Changes a node's ring. It keeps its place on screen and slides across, since each ring turns at its own pace.
  const move = (n: MapNode, ring: number) => {
    const d = spin * (ORBIT[n.ring]! - ORBIT[ring]!);
    n.bearing += d;
    n.base += d;
    n.ring = ring;
  };

  return {
    prepare(specs) {
      for (const s of specs) {
        // A new wallet goes on the near half of its ring, where it is easiest to see and point at.
        // Earlier checks stay on the map, so the visitor can hop back to them.
        const n = nodes.get(s.id) ?? add(s, -Math.PI + 0.35 + hash(s.id) * (Math.PI - 0.7) - spin * ORBIT[s.ring]!, { group: 'check' });
        n.state = 'queued';
        n.balance = undefined;
      }
      hovered = null;
      layout();
      refresh();
    },
    update(id, patch) {
      const n = nodes.get(id);
      if (!n) return;
      Object.assign(n, patch);
      // A check can move a wallet: a hashed address whose key turns out to be public goes inward. It
      // keeps its place on screen and slides across, since each ring turns at its own pace.
      if (patch.state && DONE.has(patch.state)) {
        const ring = ringOf(id, patch.state as Status);
        if (ring !== null && ring !== n.ring) move(n, ring);
        if (mode !== 'exposure') layout();
      }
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
      layout();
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
    arrange(next) {
      mode = next;
      hovered = null;
      layout();
      retarget();
      refresh();
    },
  };
}

/** The near half of the plane, left to right, where the sectors go, and the gap between two. */
const ARC = [-Math.PI + 0.12, -0.12] as const;
const GAP = 0.05;

type Sector = { label: string; from: number; to: number; count: number; sats: number; exposed: number };

const SECTORS: Record<Exclude<Arrangement, 'exposure'>, string[]> = {
  type: TYPES.map((t) => t.label),
  // The large unlabeled sector in the middle, so the small named ones have room either side.
  holder: [GROUPS.satoshi, GROUPS.exchanges, 'Unlabeled', GROUPS.funds, GROUPS.seized, 'Your checks'],
  balance: ['Top 10', 'Ranks 11 to 100', `Ranks 101 to ${RICH.length.toLocaleString('en-US')}`, 'Not in the snapshot'],
};

/** Which sector a node belongs to. */
function sectorOf(n: MapNode, by: Exclude<Arrangement, 'exposure'>): string {
  if (by === 'type') {
    const t = typeOf(n.id);
    return t === null ? '' : TYPES[t]!.label;
  }
  if (by === 'holder') {
    if (n.group === 'check') return 'Your checks';
    return n.group && n.group !== 'sample' ? GROUPS[n.group] : 'Unlabeled';
  }
  const rank = RICH_BY_ADDRESS.get(n.id)?.rank;
  return rank === undefined ? 'Not in the snapshot' : rank <= 10 ? 'Top 10' : rank <= 100 ? 'Ranks 11 to 100' : SECTORS.balance[2]!;
}

/** 1,234,567 as "1.23M", 12,345 as "12.3k". */
function compact(v: number): string {
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e4) return `${(v / 1e3).toFixed(0)}k`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return v < 10 ? v.toFixed(2) : Math.round(v).toLocaleString('en-US');
}

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function colorOf(state: NodeState, alpha: number): string {
  if (state === 'exposed' || state === 'spent') return `rgba(255,107,94,${alpha})`;
  return `rgba(255,255,255,${alpha * 0.6})`;
}

/** Distance from a point to a segment, in pixels. */
function segment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
