/**
 * Shor's algorithm for the elliptic-curve discrete logarithm, simulated exactly on a toy version of Bitcoin's
 * curve: the same equation, y² = x³ + 7, over the prime 79 instead of a 256-bit one. That curve has 67 points,
 * a prime, so every point other than infinity generates the whole group, as on secp256k1.
 *
 * The run is the textbook one (Shor 1995; Proos and Zalka 2003), with the Fourier transform taken over Z_r:
 *  1. Put two exponent registers a and b into an equal superposition of all r² pairs.
 *  2. The oracle writes aG + bP into a third register, computed with point arithmetic alone. It never uses k.
 *  3. Measuring that register leaves the r pairs (a, b) that give the same point: a line a + bk ≡ c.
 *  4. A Fourier transform on both registers turns that line into its dual, the pairs (u, v) with v ≡ k·u mod r.
 *  5. One measurement gives such a pair, and k = v · u⁻¹ mod r.
 * Every amplitude is computed; nothing is shortcut through the secret.
 */

export const TOY_P = 79;
type Pt = { x: number; y: number } | null; // null is the point at infinity

const mod = (a: number, m: number) => ((a % m) + m) % m;
function inv(a: number, m: number): number {
  let [r0, r1, s0, s1] = [mod(a, m), m, 1, 0];
  while (r1) {
    const q = Math.floor(r0 / r1);
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  return mod(s0, m);
}

export function add(P: Pt, Q: Pt, p = TOY_P): Pt {
  if (!P) return Q;
  if (!Q) return P;
  if (P.x === Q.x && mod(P.y + Q.y, p) === 0) return null;
  const l = P.x === Q.x ? mod(3 * P.x * P.x * inv(2 * P.y, p), p) : mod((Q.y - P.y) * inv(Q.x - P.x, p), p);
  const x = mod(l * l - P.x - Q.x, p);
  return { x, y: mod(l * (P.x - x) - P.y, p) };
}

export function mul(k: number, P: Pt, p = TOY_P): Pt {
  let R: Pt = null;
  let A = P;
  for (let n = k; n > 0; n >>= 1) {
    if (n & 1) R = add(R, A, p);
    A = add(A, A, p);
  }
  return R;
}

/** Every point of y² = x³ + 7 over F_p, the point at infinity last. */
export function points(p = TOY_P): Pt[] {
  const out: Pt[] = [];
  for (let x = 0; x < p; x++) for (let y = 0; y < p; y++) if (mod(y * y - x * x * x - 7, p) === 0) out.push({ x, y });
  return [...out, null];
}

const key = (P: Pt) => (P ? `${P.x},${P.y}` : 'O');
export const show = (P: Pt) => (P ? `(${P.x}, ${P.y})` : 'O');

/**
 * Small copies of Bitcoin's curve: y² = x³ + 7 over a small prime p, chosen so the number of points r is
 * prime (and not equal to p, which would make the curve weak in a way Bitcoin's is not). r sets the key size.
 */
export const TOY_CURVES = [
  { bits: 3, p: 13, r: 7 },
  { bits: 5, p: 43, r: 31 },
  { bits: 7, p: 79, r: 67 },
  { bits: 8, p: 163, r: 139 },
  { bits: 9, p: 349, r: 313 },
] as const;

export interface ShorRun {
  p: number;
  r: number;
  G: Pt;
  P: Pt;
  /** The secret, when the run made the key itself. The oracle and the measurements never read it. */
  secret?: number;
  /** For each (a, b), at index a·r + b: which point aG + bP is, as an index into the curve's points. */
  oracle: Uint16Array;
  /** One (a, b) the oracle register could collapse from, the point it gave, and the line of (a, b) left. */
  a0: number;
  b0: number;
  collapsed: Pt;
  collapsedIndex: number;
  line: [number, number][];
  /** Probability of each outcome (u, v) after the Fourier transform, at index u·r + v. */
  probs: Float64Array;
  /** Every (u, v) with non-zero probability after the transform, and the one measured. */
  support: [number, number][];
  measured: [number, number];
  tries: number;
  recovered: number;
  ok: boolean;
  /** Qubits in the two exponent registers, and the logical qubits of a full circuit by Roetteler et al. */
  exponentQubits: number;
  circuitQubits: number;
  amplitudes: number;
  ms: number;
}

/**
 * Shor's algorithm given only the public key P. Computes every amplitude of the run and returns the
 * private key it reads out. Nothing here knows k.
 */
export function solveShor(P: Pt, p = TOY_P, rand: () => number = Math.random): ShorRun {
  const t0 = performance.now();
  const all = points(p);
  const r = all.length;
  const G = all[0]!;

  // Oracle table: f(a, b) = aG + bP, by point arithmetic only.
  const aG = Array.from({ length: r }, (_, a) => mul(a, G, p));
  const bP = Array.from({ length: r }, (_, b) => mul(b, P, p));
  const index = new Map(all.map((Q, i) => [key(Q), i]));
  const oracle = new Uint16Array(r * r);
  for (let a = 0; a < r; a++) for (let b = 0; b < r; b++) oracle[a * r + b] = index.get(key(add(aG[a]!, bP[b]!, p)))!;
  const cos = Float64Array.from({ length: r }, (_, j) => Math.cos((2 * Math.PI * j) / r));
  const sin = Float64Array.from({ length: r }, (_, j) => Math.sin((2 * Math.PI * j) / r));

  let tries = 0;
  for (;;) {
    tries++;
    // Measure the oracle register: every (a, b) is equally likely, so pick one and keep its whole line.
    const a0 = Math.floor(rand() * r);
    const b0 = Math.floor(rand() * r);
    const target = oracle[a0 * r + b0]!;
    const line: [number, number][] = [];
    for (let a = 0; a < r; a++) for (let b = 0; b < r; b++) if (oracle[a * r + b] === target) line.push([a, b]);

    // Fourier transform over Z_r × Z_r: probability of (u, v) is |Σ ω^(au + bv)|² / r³ over the line.
    const probs = new Float64Array(r * r);
    const support: [number, number][] = [];
    for (let u = 0; u < r; u++)
      for (let v = 0; v < r; v++) {
        let re = 0;
        let im = 0;
        for (const [a, b] of line) {
          const j = (a * u + b * v) % r;
          re += cos[j]!;
          im += sin[j]!;
        }
        const pr = (re * re + im * im) / (r * r * r);
        probs[u * r + v] = pr;
        if (pr > 1e-9) support.push([u, v]);
      }

    // Measure both registers.
    let x = rand();
    let i = 0;
    while (i < probs.length - 1 && (x -= probs[i]!) > 0) i++;
    const u = Math.floor(i / r);
    const v = i % r;
    if (u === 0) continue; // (0, 0) says nothing; run again
    const recovered = mod(v * inv(u, r), r);
    const ok = key(mul(recovered, G, p)) === key(P);
    const n = Math.ceil(Math.log2(p));
    return {
      p,
      r,
      G,
      P,
      oracle,
      a0,
      b0,
      collapsed: all[target]!,
      collapsedIndex: target,
      line,
      probs,
      support,
      measured: [u, v],
      tries,
      recovered,
      ok,
      exponentQubits: 2 * Math.ceil(Math.log2(r)),
      circuitQubits: 9 * n + 2 * Math.ceil(Math.log2(n)) + 10,
      amplitudes: r * r,
      ms: performance.now() - t0,
    };
  }
}

/** Makes a key the way a wallet does (k first, then P = kG) and runs the attack on P alone. */
export function runShor(rand: () => number = Math.random, chosen?: number, p = TOY_P): ShorRun {
  const all = points(p);
  const r = all.length;
  const secret = chosen && chosen > 0 && chosen < r ? Math.floor(chosen) : 1 + Math.floor(rand() * (r - 1));
  return { ...solveShor(mul(secret, all[0]!, p), p, rand), secret };
}

/** u⁻¹ mod r by Euclid's algorithm, with each division, for showing the work. */
export function euclid(u: number, r: number): { steps: [number, number, number, number][]; inverse: number } {
  const steps: [number, number, number, number][] = [];
  let [a, b] = [r, mod(u, r)];
  while (b) {
    const q = Math.floor(a / b);
    steps.push([a, q, b, a - q * b]);
    [a, b] = [b, a - q * b];
  }
  return { steps, inverse: inv(u, r) };
}

/** k·G by double-and-add: the bits of k and how many doublings and additions it takes. */
export function doubleAndAdd(k: number): { bits: string; doublings: number; additions: number } {
  const bits = k.toString(2);
  return { bits, doublings: bits.length - 1, additions: [...bits].filter((b) => b === '1').length - 1 };
}
