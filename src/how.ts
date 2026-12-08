import './style.css';
import { migrates, STATS } from './map';
import { RICH, RICH_DATE, RICH_SOURCE } from './rich';
import { roll } from './fx';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(href: string, text: string): HTMLAnchorElement {
  const a = el('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

// How it works: what the snapshot of the largest addresses found, and a BIP-360 estimate on it.
(() => {
  const exposedList = RICH.filter((r) => r.status === 'exposed');
  const total = STATS.reduce((a, r) => a + r.total, 0);
  const btc = (n: number) => Math.round(n).toLocaleString('en-US');
  const stat = $('stat');
  const big = el('p', 'stat-figure');
  const bar = el('div', 'stat-bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = el('i', '');
  bar.append(fill);
  const cap = el('figcaption', '');
  const sim = el('div', 'stat-sim');
  const label = el('label', '');
  label.htmlFor = 'share';
  const range = el('input', '');
  range.type = 'range';
  range.id = 'share';
  range.min = '0';
  range.max = '100';
  range.step = '5';
  range.value = '0';
  const out = el('output', '');
  out.htmlFor.add('share');
  label.append('Simulate BIP-360: holders who move to P2MR ', out);
  sim.append(label, range, el('p', 'hint', 'Coins whose keys are lost, such as the early P2PK coins attributed to Satoshi, cannot move at any share.'));
  stat.append(big, bar, cap, sim);

  const num = el('span', '');
  big.replaceChildren(num, ' ', el('span', 'unit', 'BTC'));
  let anim = 0;
  const set = (share: number) => {
    const exposed = exposedList.reduce((a, r) => a + (migrates(r.address, share) ? 0 : r.sats), 0) / 1e8;
    const pct = total ? exposed / total : 0;
    roll(num, btc(exposed), { quick: true });
    fill.style.width = `${pct * 100}%`;
    cap.replaceChildren(
      `sit behind a public key that is already on chain: ${Math.floor(pct * 100)}% of the ${btc(total)} BTC held by the `,
      link(RICH_SOURCE.url, `${RICH.length.toLocaleString('en-US')} largest addresses`),
      share > 0 ? ` on ${RICH_DATE}, if ${Math.round(share * 100)}% of their holders moved to fresh P2MR outputs.` : ` on ${RICH_DATE}. Every one was checked against the chain for this page.`,
    );
    range.value = String(Math.round(share * 100));
    out.value = `${Math.round(share * 100)}%`;
    stat.classList.toggle('is-sim', share > 0);
  };
  range.addEventListener('input', () => {
    cancelAnimationFrame(anim);
    set(Number(range.value) / 100);
  });
  set(0);
})();
