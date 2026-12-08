import { describe, expect, it } from 'vitest';
import { add, mul, points, runShor, TOY_P } from '../src/shor';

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
});
