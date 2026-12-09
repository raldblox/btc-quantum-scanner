/**
 * Motion and notation for the report.
 * - roll(): figures turn over like a mechanical counter, digit by digit. The figure's width and baseline are
 *   fixed by an invisible copy of the final text, so nothing around it moves.
 * - reveal(): sections fade and wipe in from the top as they scroll into view. Opacity and clipping only,
 *   so the layout never shifts. The wipe starts after the element is seen: a clipped element does not count
 *   as visible to IntersectionObserver.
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

const seen = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seen.unobserve(e.target);
      odos.delete(e.target as HTMLElement);
      settle(e.target as HTMLElement);
    }
  },
  { rootMargin: '0px 0px -12% 0px' },
);
function watch(target: HTMLElement): void {
  odos.add(target);
  seen.observe(target);
}

/* ---------------------------------------------------------------- reveals */
const shown = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      shown.unobserve(e.target);
      const t = e.target as HTMLElement;
      t.classList.add('is-in');
    }
  },
  { rootMargin: '0px 0px -10% 0px' },
);

/** Marks elements to fade in when they scroll into view. */
export function reveal(...nodes: Element[]): void {
  for (const n of nodes) {
    if (calm() || printing.matches) continue;
    n.classList.add('reveal');
    shown.observe(n);
  }
}

/** Everything lands at once when the page is printed. */
function finishAll(): void {
  for (const o of odos) settle(o);
  odos.clear();
  document.querySelectorAll('.reveal').forEach((n) => n.classList.add('is-in'));
}
printing.addEventListener('change', (e) => e.matches && finishAll());
addEventListener('beforeprint', finishAll);
