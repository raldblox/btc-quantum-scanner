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

export interface ShorRun {
  p: number;
  r: number;
  G: Pt;
  P: Pt;
  /** The point the oracle register collapsed to, and the line of (a, b) left behind. */
  collapsed: Pt;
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

/** Runs the attack once: makes a fresh secret k, publishes P = kG, and recovers k from P alone. */
export function runShor(rand: () => number = Math.random): ShorRun {
  const t0 = performance.now();
  const p = TOY_P;
  const all = points(p);
  const r = all.length;
  const G = all[0]!;
  const secret = 1 + Math.floor(rand() * (r - 1));
  const P = mul(secret, G, p);

  // Oracle table: f(a, b) = aG + bP, by point arithmetic only.
  const aG = Array.from({ length: r }, (_, a) => mul(a, G, p));
  const bP = Array.from({ length: r }, (_, b) => mul(b, P, p));
  const f = (a: number, b: number) => key(add(aG[a]!, bP[b]!, p));

  let tries = 0;
  for (;;) {
    tries++;
    // Measure the oracle register: every (a, b) is equally likely, so pick one and keep its whole line.
    const a0 = Math.floor(rand() * r);
    const b0 = Math.floor(rand() * r);
    const target = f(a0, b0);
    const line: [number, number][] = [];
    for (let a = 0; a < r; a++) for (let b = 0; b < r; b++) if (f(a, b) === target) line.push([a, b]);

    // Fourier transform over Z_r × Z_r: probability of (u, v) is |Σ ω^(au + bv)|² / r³ over the line.
    const probs: number[] = [];
    const support: [number, number][] = [];
    for (let u = 0; u < r; u++)
      for (let v = 0; v < r; v++) {
        let re = 0;
        let im = 0;
        for (const [a, b] of line) {
          const th = (2 * Math.PI * ((a * u + b * v) % r)) / r;
          re += Math.cos(th);
          im += Math.sin(th);
        }
        const pr = (re * re + im * im) / (r * r * r);
        probs.push(pr);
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
    return {
      p,
      r,
      G,
      P,
      collapsed: add(aG[a0]!, bP[b0]!, p),
      support,
      measured: [u, v],
      tries,
      recovered,
      ok,
      exponentQubits: 2 * Math.ceil(Math.log2(r)),
      circuitQubits: 9 * Math.ceil(Math.log2(p)) + 2 * Math.ceil(Math.log2(Math.ceil(Math.log2(p)))) + 10,
      amplitudes: r * r,
      ms: performance.now() - t0,
    };
  }
}
