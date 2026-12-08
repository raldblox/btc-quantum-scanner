import { TYPE_LABELS } from './address';
import { DEFAULT_ENDPOINT } from './esplora';
import { btc, buildPlan, groupFee, MAX_TX_VB, moveCost, txCount, type Finding, type Group, type Plan, type XpubShared } from './plan';
import { scanWallet, GAP, type ScanResult } from './walletscan';
import { parseWalletInput, SCRIPT_LABEL, type WalletInput } from './xpub';

const STORE_KEY = 'qscan.endpoint';
const EXPLORER = 'https://mempool.space/address/';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('w-form');
const input = $<HTMLTextAreaElement>('w-input');
const msg = $('w-msg');
const scanBtn = $<HTMLButtonElement>('w-scan');
const stopBtn = $<HTMLButtonElement>('w-stop');
const bar = $('w-bar');
const out = $('w-report');
const endpoint = $<HTMLInputElement>('endpoint');

try {
  endpoint.value = localStorage.getItem(STORE_KEY) || DEFAULT_ENDPOINT;
} catch {
  endpoint.value = DEFAULT_ENDPOINT;
}
endpoint.addEventListener('change', () => {
  try {
    localStorage.setItem(STORE_KEY, endpoint.value.trim());
  } catch {
    /* private mode */
  }
});

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function link(href: string, text: string): HTMLAnchorElement {
  const a = el('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
const short = (a: string) => (a.length > 22 ? `${a.slice(0, 10)}…${a.slice(-8)}` : a);
const sats = (n: number) => `${n.toLocaleString('en-US')} sats`;

let controller: AbortController | undefined;
let last: { scan: ScanResult; input: WalletInput; plan: Plan; shared: XpubShared; subject: Subject } | undefined;

/** What the report is about: the pasted text, and a name when the map knows the wallet. */
interface Subject {
  text: string;
  name?: string;
}
let pending: Subject | undefined;

/** Runs a report for a wallet, as if it had been pasted into the form. Used by the map card and the hero search. */
export function runWalletReport(text: string, name?: string): void {
  input.value = text;
  pending = { text, name };
  syncShared();
  form.requestSubmit();
  form.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

stopBtn.addEventListener('click', () => controller?.abort());

// The xpub question only applies to an xpub or descriptor, not to a list of addresses.
const sharedBox = document.querySelector<HTMLElement>('.wp-shared')!;
const syncShared = () => {
  let list = false;
  try {
    list = parseWalletInput(input.value).kind === 'list';
  } catch {
    /* not readable yet */
  }
  sharedBox.hidden = list;
};
input.addEventListener('input', syncShared);
syncShared();

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  let wallet: WalletInput;
  try {
    wallet = parseWalletInput(input.value);
  } catch (err) {
    msg.textContent = err instanceof Error ? err.message : String(err);
    msg.classList.add('warn');
    return;
  }
  msg.classList.remove('warn');
  const shared = (new FormData(form).get('shared') as XpubShared) ?? 'unsure';
  const subject: Subject = pending?.text === input.value ? pending : { text: input.value.trim() };
  pending = undefined;
  controller?.abort();
  controller = new AbortController();
  scanBtn.disabled = true;
  stopBtn.hidden = false;
  bar.hidden = false;
  out.hidden = true;
  const what =
    wallet.kind === 'list'
      ? `${wallet.addresses.length} ${wallet.addresses.length === 1 ? 'address' : 'addresses'}`
      : `${wallet.typed ? SCRIPT_LABEL[wallet.script] : 'an xpub of unknown type'}${wallet.threshold ? `, ${wallet.threshold}-of-${wallet.keys.length}` : ''}`;
  msg.textContent = `Scanning ${what}…`;
  try {
    const scan = await scanWallet(
      wallet,
      endpoint.value.trim() || DEFAULT_ENDPOINT,
      (p) => (msg.textContent = `Checked ${p.checked} addresses, ${p.found} used. ${p.note}`),
      controller.signal,
    );
    const plan = buildPlan(scan, wallet, shared);
    last = { scan, input: wallet, plan, shared, subject };
    render();
    msg.textContent = `Done: ${scan.addresses.length} used ${scan.addresses.length === 1 ? 'address' : 'addresses'} found${wallet.kind === 'hd' ? `, stopping after ${GAP} unused in a row` : ''}.`;
    out.hidden = false;
    out.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  } catch (err) {
    if (controller.signal.aborted) msg.textContent = 'Stopped.';
    else {
      msg.textContent = err instanceof Error ? err.message : String(err);
      msg.classList.add('warn');
    }
  } finally {
    scanBtn.disabled = false;
    stopBtn.hidden = true;
    bar.hidden = true;
  }
});

/* ---------------------------------------------------------------- report */

const WHY: Record<Group['why'], { chip: string; text: string }> = {
  'in-output': { chip: 'Key in output', text: 'A pay-to-public-key output holds the key itself.' },
  'spent-before': { chip: 'Spent before', text: 'An earlier spend from this address published its key.' },
  taproot: { chip: 'Taproot', text: 'A Taproot address is its public key.' },
  mempool: { chip: 'Spending now', text: 'A spend waiting in the mempool shows its key.' },
  hidden: { chip: 'Hidden', text: 'Never spent from: only a hash of the key is on chain.' },
};

function render(): void {
  if (!last) return;
  const { scan, input: wallet, plan, shared, subject } = last;
  out.replaceChildren(head(subject, wallet, scan), summary(plan, scan), findings(plan.findings), where(plan, wallet, shared), moves(plan), steps(plan, wallet), watch(), addresses(scan), exportBar());
}

/** The audit header: what was scanned, when, at which block and through which server. Printed at the top of the PDF. */
function head(subject: Subject, wallet: WalletInput, scan: ScanResult): HTMLElement {
  const h = el('header', 'wp-audit');
  const kind =
    wallet.kind === 'list'
      ? wallet.addresses.length === 1
        ? /^0[234]/.test(wallet.addresses[0] ?? '') ? 'Public key' : 'Address'
        : `${wallet.addresses.length} addresses and keys`
      : `${wallet.typed ? SCRIPT_LABEL[wallet.script] : 'xpub'}${wallet.threshold ? `, ${wallet.threshold}-of-${wallet.keys.length} multisig` : ''}`;
  const first = subject.text.split(/\s+/)[0] ?? '';
  const ref = first.length > 40 ? `${first.slice(0, 18)}…${first.slice(-14)}` : first;
  h.append(el('p', 'label', 'Quantum exposure audit'), el('h2', '', subject.name ?? kind));
  const dl = el('dl', 'wp-audit-meta');
  const row = (k: string, v: string) => {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', v));
    dl.append(d);
  };
  if (subject.name) row('Input', kind);
  row(wallet.kind === 'hd' ? 'Key' : 'Scanned', ref);
  row('Block', scan.height ? scan.height.toLocaleString('en-US') : 'unknown');
  row('Date', new Date(scan.at).toLocaleString());
  row('Data', new URL(scan.endpoint).host);
  h.append(dl);
  return h;
}

function section(title: string, kicker?: string): HTMLElement {
  const s = el('section', 'wp-sec');
  if (kicker) s.append(el('p', 'label', kicker));
  s.append(el('h2', '', title));
  return s;
}

function summary(plan: Plan, scan: ScanResult): HTMLElement {
  const t = plan.totals;
  const s = el('section', 'wp-sum frame');
  const share = t.sats ? t.exposedSats / t.sats : 0;
  const lead = el('div', 'wp-lead');
  lead.append(
    el('p', 'label', 'Exposed now'),
    Object.assign(el('p', `wp-big${t.exposedSats ? ' is-red' : ''}`), { textContent: btc(t.exposedSats) }),
    el('p', 'wp-of', t.sats ? `${Math.round(share * 1000) / 10}% of ${btc(t.sats)} sits behind a public key that is on chain.` : 'This wallet holds no coins right now.'),
  );
  const meter = el('div', 'wp-meter');
  meter.setAttribute('role', 'img');
  meter.setAttribute('aria-label', `${btc(t.exposedSats)} exposed, ${btc(t.hiddenSats)} hidden`);
  const red = el('i', 'red');
  red.style.width = `${share * 100}%`;
  const vio = el('i', 'vio');
  vio.style.width = `${t.sats ? (t.hiddenSats / t.sats) * 100 : 0}%`;
  meter.append(red, vio);
  const legend = el('p', 'wp-legend');
  legend.append(el('span', 'k red', `Exposed ${btc(t.exposedSats)}`), el('span', 'k vio', `Hidden ${btc(t.hiddenSats)}`));
  const dl = el('dl', 'wp-stats');
  const stat = (k: string, v: string) => {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', v));
    dl.append(d);
  };
  stat('Used addresses', String(t.used));
  stat('Unspent coins', String(t.utxos));
  stat('Reused addresses', String(t.reused));
  stat('Fees now', plan.fees.normal <= plan.fees.low ? `${plan.fees.low} sat/vB` : `${plan.fees.low} to ${plan.fees.normal} sat/vB`);
  s.append(lead, meter, legend, dl, el('p', 'hint', `Block ${scan.height ? scan.height.toLocaleString('en-US') : 'unknown'}, ${new Date(scan.at).toLocaleString()}, via ${new URL(scan.endpoint).host}. Fees: low (about a day) and normal (about an hour).`));
  return s;
}

function findings(list: Finding[]): HTMLElement {
  const s = section('What the scan found', 'Findings');
  const ul = el('ul', 'wp-finds');
  for (const f of list) {
    const li = el('li', `wp-find is-${f.level}`);
    const head = el('div', 'wp-find-head');
    head.append(el('span', 'wp-chip', f.level === 'high' ? 'Act' : f.level === 'medium' ? 'Check' : 'Note'), el('h3', '', f.title));
    li.append(head);
    if (f.figure) li.append(el('p', 'wp-find-fig', f.figure));
    li.append(el('p', '', f.detail));
    ul.append(li);
  }
  s.append(ul);
  return s;
}

function where(plan: Plan, wallet: WalletInput, shared: XpubShared): HTMLElement {
  const s = section('Where the coins should go', 'Your plan, part 1');
  const grid = el('div', 'wp-where');

  const dest = el('div', 'wp-card');
  dest.append(el('h3', '', plan.newSeed ? 'A new wallet, with a new seed' : wallet.kind === 'list' ? 'Fresh addresses of a wallet whose xpub stayed private' : 'Fresh addresses of this wallet are enough'));
  dest.append(
    el(
      'p',
      '',
      plan.newSeed
        ? shared === 'yes'
          ? 'Your xpub has been shared, so whoever holds it can compute every key this seed will ever produce, including fresh ones. Moving to new addresses of the same wallet would not hide anything from them. A new seed starts a key tree nobody has seen.'
          : 'You are not sure whether the xpub has been shared. If it has, fresh addresses of the same seed are no protection against its holder. A new seed removes the question.'
        : wallet.kind === 'list'
          ? 'Send to new addresses from a wallet whose xpub has never been given to any app or service.'
          : 'Your xpub has never left your devices, so a fresh address of this wallet hides its key as well as a new seed would. A new seed is still the cleaner choice if this wallet ever lived on an everyday phone or computer.',
    ),
  );
  const types = el('ul', 'wp-ticks');
  for (const [ok, text] of [
    [true, 'Native SegWit, bc1q…: the key stays behind a hash until the coins move. Single signature (42 characters) or multisig (62 characters).'],
    [false, 'Taproot, bc1p…: the address is the public key, exposed from the first deposit.'],
    [false, 'bc1z… (BIP-360, P2MR): a draft. Until a soft fork activates it, anyone can take coins sent to one.'],
    [false, 'Any address that has already spent, or one an exchange or app asked you to reuse.'],
  ] as const) {
    const li = el('li', ok ? 'ok' : 'no', text);
    types.append(li);
  }
  dest.append(el('p', 'label', 'Address type'), types);

  const tier = el('div', 'wp-card');
  tier.append(el('p', 'label', `Suggested setup for ${btc(plan.totals.sats)}`), el('h3', '', plan.tier.name), el('p', '', plan.tier.why));
  const setup = el('ul', 'wp-list');
  for (const x of plan.tier.setup) setup.append(el('li', '', x));
  tier.append(setup, el('p', 'hint', `${plan.tier.examples} Examples only, with no affiliation. Check each maker's current documentation.`));
  grid.append(dest, tier);
  s.append(grid);
  return s;
}

function moves(plan: Plan): HTMLElement {
  const s = section('Coins to move, in order', 'Your plan, part 2');
  const later = plan.newSeed ? plan.hidden : [];
  if (!plan.exposed.length && !later.length) {
    s.append(
      el(
        'p',
        'wp-none',
        !plan.totals.sats
          ? `Nothing to move: this wallet holds no coins right now.${plan.totals.exposedEmpty ? ` ${plan.totals.exposedEmpty} of its used addresses have public keys on chain, so never receive to them again.` : ''}`
          : 'Nothing has to move. Every coin is behind a hash, and the xpub has stayed private.',
      ),
    );
    return s;
  }
  s.append(
    el(
      'p',
      'wp-intro',
      'Each row is one address. Move all coins at an address in the same transaction: once one of them spends, the key is public for the rest. Exposed addresses come first, largest first. Fees use today’s low rate; the move is not urgent, so there is no reason to pay more.',
    ),
  );
  const table = el('table', 'wp-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of ['#', 'Address', 'Why', 'Coins', 'Amount', 'Fee, low', 'Do']) hr.append(Object.assign(el('th', '', h), { scope: 'col' }));
  thead.append(hr);
  const tb = el('tbody');
  let i = 0;
  const row = (g: Group, priority: 1 | 2) => {
    const fee = groupFee(g, plan.fees.low);
    const tr = el('tr', priority === 1 ? 'p1' : 'p2');
    const addr = el('td');
    const a = link(EXPLORER + g.address, short(g.address));
    addr.append(a);
    if (g.path) addr.append(el('span', 'wp-path', ` ${g.path}`));
    const why = el('td');
    why.append(el('span', `wp-tag is-${g.why}`, WHY[g.why].chip));
    const uneconomic = fee > g.sats * 0.05;
    tr.append(
      el('td', 'num', String(++i)),
      addr,
      why,
      el('td', 'num', g.coins.toLocaleString('en-US')),
      el('td', 'num', btc(g.sats)),
      el('td', 'num', sats(fee)),
      el('td', '', (priority === 2 ? 'Move after the exposed ones' : uneconomic ? 'Wait for low fees, or combine' : 'Move now') + (txCount(g) > 1 ? `, in ${txCount(g)} transactions` : '')),
    );
    tb.append(tr);
  };
  plan.exposed.forEach((g) => row(g, 1));
  if (later.length) {
    const tr = el('tr', 'wp-divider');
    const td = el('td', '', 'Hidden on chain, but readable by anyone with the old xpub. No rush: move them after the exposed ones, or whenever you next spend.');
    td.colSpan = 7;
    tr.append(td);
    tb.append(tr);
    later.forEach((g) => row(g, 2));
  }
  table.append(thead, tb);
  const scroller = el('div', 'wp-scroll');
  scroller.append(table);
  s.append(scroller);

  // Two ways to send them.
  const all = [...plan.exposed, ...later];
  const low = moveCost(plan.exposed, plan.fees.low);
  const allLow = moveCost(all, plan.fees.low);
  const cmp = el('div', 'wp-where');
  const card = (title: string, body: string, c: { vb: number; sats: number }, c2?: { vb: number; sats: number }) => {
    const d = el('div', 'wp-card');
    d.append(el('h3', '', title), el('p', 'wp-cost', `${sats(c.sats)} for the exposed coins (${c.vb.toLocaleString('en-US')} vB at ${plan.fees.low} sat/vB)`));
    if (c2 && later.length) d.append(el('p', 'hint', `${sats(c2.sats)} including the hidden ones.`));
    if (title.startsWith('Everything') && c.vb > MAX_TX_VB) d.append(el('p', 'hint', `Too large for one transaction: nodes relay up to 100,000 vB, so at least ${Math.ceil(c.vb / MAX_TX_VB)} are needed.`));
    d.append(el('p', '', body));
    return d;
  };
  cmp.append(
    card(
      'One transaction per address (recommended)',
      'Each address goes to its own fresh address in the new wallet, ideally hours apart. Nobody watching the chain learns that the coins belong together. Costs a little more, and takes more signing.',
      low.separate,
      allLow.separate,
    ),
    card(
      'Everything in one transaction',
      'Cheapest and quickest, but it tells the world every one of these addresses has one owner, and links your old history to the new wallet. Fine when privacy from chain analysis does not matter to you.',
      low.combined,
      allLow.combined,
    ),
  );
  s.append(cmp);
  return s;
}

function steps(plan: Plan, wallet: WalletInput): HTMLElement {
  const s = section('Step by step', 'Your plan, part 3');
  const hd = wallet.kind === 'hd';
  const big = plan.totals.sats >= 1e8;
  const items: [string, string[]][] = [
    [
      'Get the tools ready',
      [
        'Update the firmware of any hardware wallet and the wallet software you will use, from the maker’s own site. Check the download signature where the maker publishes one.',
        'Use software with coin control, so you choose exactly which coins each transaction spends: Sparrow (UTXOs tab), Electrum (Coins tab), Bitcoin Core (Settings, Options, Wallet, enable coin control), or Nunchuk.',
        'If you can, connect that software to your own node (Bitcoin Core, or an Electrum server on top of it), so no outside server learns your addresses while you move.',
      ],
    ],
    [
      plan.newSeed ? 'Create the new wallet' : 'Pick fresh receive addresses',
      plan.newSeed
        ? [
            `Set up the destination as described above (${plan.tier.name.toLowerCase()}). Generate the seed on the device, offline.`,
            'Write the seed down by hand, on paper or steel. Never photograph it, type it into a computer or store it in the cloud.',
            'Choose native SegWit (BIP-84, "bc1q") as the address type when the wallet asks.',
            'Do not give the new xpub to any app, tracker or service, including this page. Keeping it private is what keeps hidden coins hidden.',
          ]
        : [
            'Use receive addresses this wallet has never shown before. Most wallets show the next unused one by default.',
            'Check each address on the hardware wallet’s screen, not only on the computer.',
          ],
    ],
    [
      'Prove you can recover it, before it holds anything',
      [
        'Restore the new seed (and passphrase, if any) on a second device or in the wallet’s backup check, and confirm it shows the same first receive address.',
        ...(big ? ['For a multisig, export and back up the wallet descriptor with every key, then rebuild the wallet from the backups alone.'] : []),
        'Only then send coins to it. A backup that has never been tested is a guess.',
      ],
    ],
    [
      'Send a small test',
      [
        plan.exposed.length
          ? 'Send a small amount from one of the exposed addresses first. Taking part of an exposed address changes nothing: its key is already public. Never test from a hidden address, which would publish its key with coins still behind it.'
          : 'Send a small amount first, from the address at the top of the table, and move the rest of that address right after it confirms. A partial spend publishes the key, so do not leave coins behind it for long.',
        'Wait for one confirmation and check it arrived at the address the device showed.',
        ...(big ? ['For large amounts, also spend that test out of the new wallet once, so you know signing works end to end.'] : []),
      ],
    ],
    [
      'Move the exposed coins',
      [
        'Work down the table above. For each address: open coin control, select every coin at that address, and send the whole amount (use "send max" so no change is created).',
        'Paste a fresh address of the new wallet, and compare it on the device screen before signing.',
        plan.fees.normal <= plan.fees.low
          ? `Set the fee yourself. Fees are at the floor today: ${plan.fees.low} sat/vB should confirm within about an hour. Turn on Replace-By-Fee so you can raise it if it stalls.`
          : `Set the fee yourself: ${plan.fees.low} sat/vB clears within about a day today, ${plan.fees.normal} within about an hour. Turn on Replace-By-Fee so you can raise it if it stalls.`,
        'One address per transaction keeps them unlinked. Space them out if privacy matters to you.',
        ...(plan.uneconomic.length ? ['Leave the small coins flagged "wait for low fees" for a weekend or a quiet mempool, when 1 to 2 sat/vB clears.'] : []),
        ...(plan.newSeed && plan.hidden.length ? ['Then move the hidden coins the same way. Their keys are not on chain, so this can wait for low fees.'] : []),
      ],
    ],
    [
      'Check the result',
      [
        `Wait for confirmations: one is enough for small amounts, six for ${big ? 'amounts like this one' : 'large ones'}.`,
        hd ? 'Run this report again on the old xpub. Every row should be gone, and the old wallet should show 0.' : 'Run this report again on the old addresses. Every row should be gone.',
        'Do not paste the new wallet’s xpub here or anywhere else to check it. Use the wallet itself, ideally on your own node.',
      ],
    ],
    [
      'Retire the old wallet',
      [
        'Stop receiving to it. Update anywhere an old address is saved: exchange withdrawal whitelists, payroll, donation pages, invoices.',
        ...(hd ? ['Remove the old xpub from every watch-only app, tracker and tax tool that has it.'] : []),
        'Keep the old seed safe until you are sure nothing else will arrive. A late payment to an old address is still yours to move.',
      ],
    ],
    [
      'Keep the new wallet hidden',
      [
        'Use each receive address once. Let the wallet create a fresh change address on every spend (all modern wallets do).',
        'When you spend, spend every coin at an address together, so no coin is left behind a key the spend just published.',
        'Every spend shows its key for the minutes it waits in the mempool. No computer can use that today. If attacks ever become practical, a high fee and private submission straight to a miner shrink that window.',
        'Prefer native SegWit for savings until a post-quantum output type is active, then move again as its wallets mature.',
      ],
    ],
  ];
  // With nothing to move, only the habits that keep it that way apply.
  const moving = plan.exposed.length || (plan.newSeed && plan.hidden.length);
  const todo = moving ? items : [['Keep this wallet hidden', items[items.length - 1]![1]] as [string, string[]]];
  const ol = el('ol', 'wp-steps');
  todo.forEach(([title, lines], i) => {
    const li = el('li');
    const head = el('label', 'wp-step-head');
    const box = el('input');
    box.type = 'checkbox';
    box.setAttribute('aria-label', `Mark step ${i + 1} done`);
    head.append(box, el('span', 'wp-step-n', String(i + 1).padStart(2, '0')), el('h3', '', title));
    const ul = el('ul', 'wp-list');
    for (const l of lines) ul.append(el('li', '', l));
    li.append(head, ul);
    ol.append(li);
  });
  s.append(ol);
  return s;
}

/** Proposals and research worth following. Every line is from the source linked, as of December 2026. */
const WATCH: { name: string; who: string; status: string; tone: 'draft' | 'research' | 'live' | 'estimate'; what: string; why: string; url: string; src: string }[] = [
  {
    name: 'BIP-360: Pay to Merkle Root (P2MR)',
    who: 'Hunter Beast, Ethan Heilman, Isabel Foxen Duke',
    status: 'Draft, v0.12.1 (July 2026). Not activated.',
    tone: 'draft',
    what: 'A new SegWit v2 output type, like Taproot without the key-path spend. The output commits only to a script tree, so no public key sits on chain while coins wait.',
    why: 'Closes the long-exposure case once active. It adds no post-quantum signatures, so spends still show a key for a few minutes. Do not use bc1z… addresses before activation: anyone can spend them.',
    url: 'https://github.com/bitcoin/bips/blob/master/bip-0360.mediawiki',
    src: 'BIP text',
  },
  {
    name: 'BIP-361: Post Quantum Migration and Legacy Signature Sunset',
    who: 'Jameson Lopp and co-authors',
    status: 'Draft, number assigned February 2026. Not activated.',
    tone: 'draft',
    what: 'A phased plan: first, coins could only be sent from old output types to post-quantum ones, for about three years; then nodes would stop accepting the old signatures.',
    why: 'If anything like it gains support, coins that never move would have a deadline. It depends on a post-quantum signature BIP that does not exist yet.',
    url: 'https://github.com/bitcoin/bips/blob/master/bip-0361.mediawiki',
    src: 'BIP text',
  },
  {
    name: 'SHRINCS and OP_CHECKSHRINCS',
    who: 'Jonas Nick, Mikhail Kudinov (Blockstream Research)',
    status: 'Research and a draft opcode spec (May 2026). Unaudited. No BIP number.',
    tone: 'research',
    what: 'A hash-based signature scheme sized for Bitcoin: a compact stateful signature of about 550 bytes, with a larger stateless fallback. Security rests only on hash functions.',
    why: 'A leading candidate for the post-quantum signature that BIP-360 and BIP-361 leave open. Signature size decides what migration would cost in fees.',
    url: 'https://blog.blockstream.com/op_checkshrincs-a-hash-based-signature-opcode-for-post-quantum-bitcoin/',
    src: 'Blockstream',
  },
  {
    name: 'PQSB: Practical Quantum Safe Bitcoin',
    who: 'Espresso Systems',
    status: 'Research, unaudited. Mainnet test in December 2026. Wallet in development.',
    tone: 'research',
    what: 'Hash-based one-time signatures used inside today’s Bitcoin scripts, with no soft fork. One variant is nonstandard and has to be sent straight to a miner.',
    why: 'If it holds up, it would give quantum-safe spending before any soft fork. Reported here from press coverage; the method has not been reviewed independently.',
    url: 'https://theblock.co/news/ecosystems/2026-12-04-espresso-reveals-quantum-safe-bitcoin-method-behind-unusual-mainnet-transaction-450625',
    src: 'The Block',
  },
  {
    name: 'Quantum Safe Bitcoin (QSB) transaction',
    who: 'Avihu Levy (StarkWare), mined by MARA Pool',
    status: 'Experiment, mined August 2026 through MARA Slipstream.',
    tone: 'research',
    what: 'A nonstandard transaction using hash-based signatures in script, sent directly to a miner because public nodes would not relay it.',
    why: 'Shows that private submission to miners (Slipstream) is already a working path for transactions the public mempool will not carry, and for keeping spends out of view.',
    url: 'https://foundation.mara.com/articles/first-quantum-resistant-bitcoin-transaction-mined-by-mara-slipstream',
    src: 'MARA Foundation',
  },
  {
    name: 'Taproot as a commitment scheme',
    who: 'Tim Ruffing',
    status: 'Paper, July 2025.',
    tone: 'research',
    what: 'Shows a Taproot output still commits securely to its script tree against a quantum attacker, if the key-path spend were switched off.',
    why: 'Taproot coins with a script tree may have a rescue path after a soft fork. Key-path-only Taproot (most single-sig wallets) has none.',
    url: 'https://eprint.iacr.org/2025/1307',
    src: 'IACR ePrint',
  },
  {
    name: 'Post Quantum Recovery Framework',
    who: 'adiabat, on Delving Bitcoin',
    status: 'Open discussion, November 2026.',
    tone: 'research',
    what: 'Compares commit-reveal and zero-knowledge ways for owners of exposed coins to prove ownership after old signatures are switched off, for example from a BIP-32 seed.',
    why: 'Decides whether coins that cannot move in time, such as lost or inherited ones, could still be recovered by their owner.',
    url: 'https://delvingbitcoin.org/t/post-quantum-recovery-framework/3099',
    src: 'Delving Bitcoin',
  },
  {
    name: 'How big a quantum computer would have to be',
    who: 'Google Quantum AI and co-authors (Babbush, Gidney, Boneh and others)',
    status: 'Resource estimate, March 2026.',
    tone: 'estimate',
    what: 'Breaking a 256-bit elliptic-curve key would take under 1,200 logical qubits, which they put at under 500,000 physical qubits, running for minutes.',
    why: 'No machine near that size exists today. Estimates have been falling, which is why moving exposed coins early, calmly and at low fees makes sense.',
    url: 'https://arxiv.org/abs/2603.28846',
    src: 'arXiv',
  },
];

function watch(): HTMLElement {
  const s = section('What to watch', 'Proposals and research');
  s.append(
    el(
      'p',
      'wp-intro',
      'Signals to act sooner: a post-quantum output type or signature reaching activation, a sunset plan like BIP-361 gaining support, or a credible break of a smaller elliptic-curve key. None of these has happened as of December 2026.',
    ),
  );
  const grid = el('div', 'wp-watch');
  for (const w of WATCH) {
    const d = el('article', `wp-card wp-w is-${w.tone}`);
    const top = el('div', 'wp-w-top');
    top.append(el('h3', '', w.name), el('span', 'wp-chip', w.tone === 'draft' ? 'Draft BIP' : w.tone === 'estimate' ? 'Estimate' : 'Research'));
    d.append(top, el('p', 'wp-w-who', w.who), el('p', 'wp-w-status', w.status), el('p', '', w.what));
    const why = el('p', 'wp-w-why');
    why.append(el('b', '', 'Why it matters: '), w.why);
    const src = el('p', 'hint');
    src.append('Source: ', link(w.url, w.src));
    d.append(why, src);
    grid.append(d);
  }
  s.append(grid);
  return s;
}

function addresses(scan: ScanResult): HTMLElement {
  const d = el('details', 'wp-sec rp-more');
  d.append(el('summary', '', `Every used address (${scan.addresses.length})`));
  const table = el('table', 'wp-table');
  const hr = el('tr');
  for (const h of ['Address', 'Path', 'Type', 'Verdict', 'Balance', 'Txs']) hr.append(Object.assign(el('th', '', h), { scope: 'col' }));
  table.append(Object.assign(el('thead'), {}), el('tbody'));
  table.tHead!.append(hr);
  const rows = [...scan.addresses].sort((a, b) => (a.chain ?? 0) - (b.chain ?? 0) || (a.index ?? 0) - (b.index ?? 0));
  for (const a of rows) {
    const tr = el('tr');
    const c = el('td');
    c.append(link(EXPLORER + a.address, short(a.address)));
    tr.append(
      c,
      el('td', 'num', a.chain !== undefined ? `${a.chain === 1 ? 'change' : 'receive'} ${a.index}` : ''),
      el('td', '', a.type === 'p2pk' ? 'P2PK' : TYPE_LABELS[a.type]),
      el('td', `wp-v is-${a.verdict.status}`, { exposed: 'Key exposed', hidden: 'Key hidden', spent: 'Exposed, empty', unused: 'Unused', unknown: 'Unknown' }[a.verdict.status]),
      el('td', 'num', a.verdict.balanceSats ? btc(a.verdict.balanceSats) : ''),
      el('td', 'num', String(a.info.chain_stats.tx_count + a.info.mempool_stats.tx_count)),
    );
    table.tBodies[0]!.append(tr);
  }
  const scroller = el('div', 'wp-scroll');
  scroller.append(table);
  d.append(scroller);
  return d;
}

function download(name: string, type: string, body: string): void {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportBar(): HTMLElement {
  const s = el('div', 'wp-export');
  const json = el('button', 'ghost small', 'Download report (JSON)');
  json.type = 'button';
  json.addEventListener('click', () => {
    if (!last) return;
    const { scan, plan, shared } = last;
    download(
      `wallet-report-${scan.height || 'now'}.json`,
      'application/json',
      JSON.stringify(
        {
          generated: scan.at,
          blockHeight: scan.height,
          endpoint: scan.endpoint,
          xpubShared: shared,
          totals: plan.totals,
          fees: plan.fees,
          findings: plan.findings,
          toMove: [...plan.exposed, ...(plan.newSeed ? plan.hidden : [])].map((g) => ({ address: g.address, path: g.path, why: g.why, sats: g.sats, utxos: g.utxos.map((u) => `${u.txid}:${u.vout}`) })),
          addresses: scan.addresses.map((a) => ({ address: a.address, path: a.chain !== undefined ? `${a.chain}/${a.index}` : undefined, status: a.verdict.status, balanceSats: a.verdict.balanceSats })),
        },
        null,
        2,
      ),
    );
  });
  const csv = el('button', 'ghost small', 'Download coins to move (CSV)');
  csv.type = 'button';
  csv.addEventListener('click', () => {
    if (!last) return;
    const { plan } = last;
    const lines = ['order,address,path,why,txid,vout,sats'];
    let i = 0;
    for (const g of [...plan.exposed, ...(plan.newSeed ? plan.hidden : [])]) {
      i++;
      if (!g.utxos.length) lines.push([i, g.address, g.path ?? '', g.why, '', '', g.sats].join(','));
      for (const u of g.utxos) lines.push([i, g.address, g.path ?? '', g.why, u.txid, u.vout, u.value].join(','));
    }
    download('coins-to-move.csv', 'text/csv', lines.join('\n'));
  });
  const print = el('button', 'ghost small', 'Print or save as PDF');
  print.type = 'button';
  print.addEventListener('click', () => window.print());
  s.append(json, csv, print, el('p', 'hint', 'Files are made in this page. Nothing is uploaded.'));
  return s;
}
