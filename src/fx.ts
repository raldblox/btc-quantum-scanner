/**
 * Motion and notation for the report.
 * - roll(): figures turn over like a mechanical counter, digit by digit. The figure's width and baseline are
 *   fixed by an invisible copy of the final text, so nothing around it moves.
 * - reveal(): each block of a section rises and fades in as it scrolls into view, following the scroll.
 *   Opacity and transform only, so the layout never shifts.
 * - onView(): one trigger line for everything that moves on its own, past the point every reveal finishes.
 * - tex(): equations set by KaTeX, loaded once the report opens.
 * All of it settles at once for print and for anyone who asks the system for less motion.
 */
import type katexType from 'katex';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const printing = matchMedia('print');

/* ---------------------------------------------------------------- equations */
let katex: typeof katexType | null = null;
let loading: Promise<void> | null = null;
const waiting = new Set<HTMLElement>();

export function loadTex(): Promise<void> {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => {
    katex = (m as unknown as { default: typeof katexType }).default ?? (m as unknown as typeof katexType);
    for (const n of waiting) paint(n);
    waiting.clear();
  });
  return loading;
}

function paint(n: HTMLElement): void {
  if (!katex) return;
  n.innerHTML = katex.renderToString(n.dataset.tex ?? '', { throwOnError: false, output: 'htmlAndMathml', displayMode: n.classList.contains('tex-block') });
}

/** An equation. Shows the plain-text fallback until KaTeX is in, which on the report is before it renders. */
export function tex(src: string, fallback = src, block = false): HTMLElement {
  const n = document.createElement(block ? 'div' : 'span');
  n.className = block ? 'tex tex-block' : 'tex';
  n.dataset.tex = src;
  n.textContent = fallback;
  if (katex) paint(n);
  else {
    waiting.add(n);
    void loadTex();
  }
  return n;
}

/* ---------------------------------------------------------------- rolling figures */
const odos = new Set<HTMLElement>();

/**
 * Sets a figure that rolls into place when it comes into view. Digits turn; every other character stays put.
 * Call again with a new value to roll from the current one.
 */
/** `now` rolls at once instead of waiting until the figure scrolls into view: for figures the reader just asked for. */
export function roll(target: HTMLElement, text: string, opts: { quick?: boolean; now?: boolean } = {}): HTMLElement {
  const prev = target.dataset.odo;
  target.dataset.odo = text;
  target.classList.add('odo');
  target.classList.toggle('odo-quick', Boolean(opts.quick));
  const sameShape = prev !== undefined && prev.replace(/\d/g, '0') === text.replace(/\d/g, '0') && target.querySelector('.odo-d');
  if (!sameShape) {
    target.replaceChildren();
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    target.append(sr);
    let i = 0;
    for (const ch of text) {
      if (/\d/.test(ch)) {
        const d = document.createElement('span');
        d.className = 'odo-d';
        d.setAttribute('aria-hidden', 'true');
        d.style.setProperty('--i', String(i++));
        const ph = document.createElement('span');
        ph.className = 'odo-ph';
        ph.textContent = ch;
        const strip = document.createElement('span');
        strip.className = 'odo-s';
        strip.textContent = [...'0123456789'].join(String.fromCharCode(10));
        d.append(ph, strip);
        target.append(d);
      } else {
        const c = document.createElement('span');
        c.setAttribute('aria-hidden', 'true');
        c.textContent = ch;
        target.append(c);
      }
    }
  }
  (target.firstChild as HTMLElement).textContent = text;
  const digits = [...text].filter((c) => /\d/.test(c));
  target.querySelectorAll<HTMLElement>('.odo-d').forEach((d, k) => {
    d.dataset.to = digits[k] ?? '0';
    (d.firstChild as HTMLElement).textContent = digits[k] ?? '0';
  });
  if (target.classList.contains('is-rolled') || calm() || printing.matches) settle(target);
  else if (opts.now) requestAnimationFrame(() => requestAnimationFrame(() => settle(target)));
  else watch(target);
  return target;
}

function settle(target: HTMLElement): void {
  target.classList.add('is-rolled');
  target.querySelectorAll<HTMLElement>('.odo-d').forEach((d) => d.style.setProperty('--n', d.dataset.to ?? '0'));
}

/* ---------------------------------------------------------------- one line for every start */
// Anything that moves on its own (a counter, a chart, the playground) starts once its top passes 72% of the
// screen: the point where its scroll reveal has finished, so the motion is never spent while it is hidden.
const LINE = '0px 0px -30% 0px';
const waits = new Map<Element, (() => void)[]>();
const line = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      // Past the line, or already above the screen after a jump.
      if (!e.isIntersecting && !(e.rootBounds && e.boundingClientRect.bottom <= e.rootBounds.top)) continue;
      line.unobserve(e.target);
      const fns = waits.get(e.target) ?? [];
      waits.delete(e.target);
      for (const fn of fns) fn();
    }
  },
  { rootMargin: LINE },
);
// The last blocks of a page can never scroll up to the line: at the bottom, whatever is on screen starts.
addEventListener(
  'scroll',
  () => {
    if (waits.size === 0 || innerHeight + scrollY < document.documentElement.scrollHeight - 4) return;
    for (const [node, fns] of [...waits]) {
      const r = node.getBoundingClientRect();
      if (r.top >= innerHeight || r.bottom <= 0 || (r.width === 0 && r.height === 0)) continue;
      line.unobserve(node);
      waits.delete(node);
      for (const fn of fns) fn();
    }
  },
  { passive: true },
);
/** Runs fn once the node is on screen, past the line every reveal finishes at. */
export function onView(node: Element, fn: () => void): void {
  const fns = waits.get(node);
  if (fns) fns.push(fn);
  else {
    waits.set(node, [fn]);
    line.observe(node);
  }
}
function watch(target: HTMLElement): void {
  odos.add(target);
  onView(target, () => {
    if (!odos.delete(target)) return;
    settle(target);
  });
}

/* ---------------------------------------------------------------- reveals */
// Where the browser supports it, a reveal follows the scroll itself (a view timeline): each block rises and
// fades in over the first 140px it travels on screen, and runs back if the reader scrolls up. Elsewhere
// it plays once as it enters. Blocks side by side start one after another, left to right.
const scrubbed = typeof CSS !== 'undefined' && CSS.supports('animation-timeline: view()');
const entering = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      entering.unobserve(e.target);
      e.target.classList.add('is-shown');
    }
  },
  { rootMargin: '0px 0px -8% 0px' },
);

/** Marks blocks to rise in as they scroll into view, in reading order. */
export function reveal(...nodes: HTMLElement[]): void {
  if (calm() || printing.matches) return;
  for (const n of nodes) {
    // Its place in its row: blocks on the same line start a beat apart.
    let c = 0;
    for (let s = n.previousElementSibling as HTMLElement | null; s; s = s.previousElementSibling as HTMLElement | null) {
      if (Math.abs(s.offsetTop - n.offsetTop) < 4) c++;
      else break;
    }
    n.style.setProperty('--c', String(Math.min(c, 3)));
    n.classList.add('reveal');
    if (!scrubbed) entering.observe(n);
    onView(n, () => n.classList.add('is-in'));
  }
}

/** Everything lands at once when the page is printed. */
function finishAll(): void {
  for (const o of odos) settle(o);
  odos.clear();
  document.querySelectorAll('.reveal').forEach((n) => n.classList.add('is-in', 'is-shown'));
}
printing.addEventListener('change', (e) => e.matches && finishAll());
addEventListener('beforeprint', finishAll);
