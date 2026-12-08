/** Moves a segmented control's thumb under its pressed button, and keeps it there when the layout changes. */
export function thumb(seg: HTMLElement): void {
  const place = () => {
    const b = seg.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!b || !b.offsetWidth) return;
    seg.style.setProperty('--x', `${b.offsetLeft}px`);
    seg.style.setProperty('--w', `${b.offsetWidth}px`);
  };
  place();
  new ResizeObserver(place).observe(seg);
  new MutationObserver(place).observe(seg, { subtree: true, attributeFilter: ['aria-pressed'] });
}
