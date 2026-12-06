/**
 * The hero backdrop: a plane of points running to a horizon, each one standing for a key on the chain.
 * About a third burn red, echoing Project Eleven's outside estimate of the supply held under exposed keys.
 * Purely decorative. One canvas, capped device pixel ratio, paused when off screen or hidden,
 * and drawn once without motion when the visitor prefers reduced motion.
 */
type Point = { x: number; z: number; red: boolean; seed: number };

const COUNT = 1500;
const DEPTH = 22;
const SPEED = 0.35; // depth units per second

export function startField(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const points: Point[] = Array.from({ length: COUNT }, (_, i) => ({
    x: (rand(i * 3.1) * 2 - 1) * 9,
    z: 1 + rand(i * 7.7) * DEPTH,
    red: rand(i * 1.9) < 0.33,
    seed: rand(i * 5.3) * Math.PI * 2,
  }));
  const stars = Array.from({ length: 160 }, (_, i) => ({ x: rand(i * 2.3), y: rand(i * 4.1), a: 0.15 + rand(i * 9.2) * 0.45 }));

  let w = 0;
  let h = 0;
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
    draw(0);
  };

  const draw = (dt: number) => {
    ctx.clearRect(0, 0, w, h);
    const horizon = h * 0.62;
    const focal = Math.max(w, 700) * 0.42;

    for (const s of stars) {
      const y = s.y * horizon * 0.95;
      ctx.fillStyle = `rgba(255,255,255,${s.a * (y / horizon) * 0.9})`;
      ctx.fillRect(s.x * w, y, 1, 1);
    }

    const t = performance.now() / 1000;
    for (const p of points) {
      p.z -= dt * SPEED;
      if (p.z < 0.6) p.z += DEPTH;
      const sx = w / 2 + (p.x / p.z) * focal;
      if (sx < -4 || sx > w + 4) continue;
      const sy = horizon + (1.6 / p.z) * focal * 0.55;
      if (sy > h + 4) continue;
      const near = 1 - p.z / DEPTH; // 0 at the horizon, 1 up close
      const r = 0.35 + near * near * 1.7;
      const fade = Math.min(1, near * 1.6) * (0.35 + near * 0.65);
      if (p.red) {
        const pulse = 0.75 + Math.sin(t * 1.4 + p.seed) * 0.25;
        ctx.fillStyle = `rgba(255,107,94,${fade * pulse})`;
      } else {
        ctx.fillStyle = `rgba(226,228,240,${fade * 0.7})`;
      }
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    draw(dt);
    frame = requestAnimationFrame(loop);
  };

  const sync = () => {
    cancelAnimationFrame(frame);
    if (visible && !document.hidden && !calm.matches) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  };

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    sync();
  }).observe(canvas);
  document.addEventListener('visibilitychange', sync);
  calm.addEventListener('change', sync);
  resize();
  sync();
}

/** Deterministic pseudo-random in [0, 1), so the field looks the same on every visit. */
function rand(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
