import { describe, expect, it } from 'vitest';
import { add, doubleAndAdd, euclid, mul, points, runShor, solveShor, TOY_CURVES, TOY_P } from '../src/shor';

describe('toy Shor', () => {
  it('uses a curve of prime order 67 over p = 79', () => {
    const pts = points();
    expect(TOY_P).toBe(79);
    expect(pts.length).toBe(67);
    // Every finite point satisfies y² = x³ + 7 and has order 67.
    for (const P of pts.slice(0, -1)) expect(mul(67, P)).toBeNull();
    expect(add(pts[0]!, null)).toEqual(pts[0]);
  });
  it('recovers the secret every time, and every outcome lies on v = k·u', () => {
    for (let i = 0; i < 20; i++) {
      const run = runShor();
      expect(run.ok).toBe(true);
      expect(run.support.length).toBe(run.r);
      for (const [u, v] of run.support) expect((v - run.recovered * u) % run.r === 0 || (((v - run.recovered * u) % run.r) + run.r) % run.r === 0).toBe(true);
    }
  });
  it('recovers a key the visitor picks, from P alone', () => {
    for (const k of [1, 2, 33, 66]) {
      const run = runShor(Math.random, k);
      expect(run.secret).toBe(k);
      expect(run.recovered).toBe(k);
      expect(run.line.length).toBe(run.r);
      // The collapsed line is a + b·k ≡ c: every pair on it maps to the same point.
      for (const [a, b] of run.line) expect(run.oracle[a * run.r + b]).toBe(run.collapsedIndex);
      const total = run.probs.reduce((x, y) => x + y, 0);
      expect(Math.abs(total - 1)).toBeLessThan(1e-9);
    }
  });
  it('has a prime-order curve for every playground size, and solves a key on each from P alone', () => {
    for (const c of TOY_CURVES) {
      const pts = points(c.p);
      expect(pts.length).toBe(c.r);
      expect(c.r).not.toBe(c.p);
      for (let d = 2; d * d <= c.r; d++) expect(c.r % d).not.toBe(0);
      const k = 1 + ((c.r * 7) % (c.r - 1));
      const P = mul(k, pts[0]!, c.p);
      const run = solveShor(P, c.p);
      expect(run.secret).toBeUndefined();
      expect(run.recovered).toBe(k);
      expect(run.ok).toBe(true);
    }
  });
  it('shows the work: Euclid gives the inverse, double-and-add counts the steps', () => {
    for (const r of [7, 31, 67, 139, 313]) for (let u = 1; u < r; u += 5) expect((u * euclid(u, r).inverse) % r).toBe(1);
    expect(euclid(19, 67).steps[0]).toEqual([67, 3, 19, 10]);
    expect(doubleAndAdd(16)).toEqual({ bits: '10000', doublings: 4, additions: 0 });
    expect(doubleAndAdd(52)).toEqual({ bits: '110100', doublings: 5, additions: 2 });
  });
});
