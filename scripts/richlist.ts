/**
 * Builds src/data/rich.json: the 1,000 largest bitcoin addresses, topped up so every address type has some, and
 * each one's verdict at the time.
 *
 *   pnpm exec vite-node scripts/richlist.ts <top.tsv> <YYYY-MM-DD> [esplora-api]
 *
 * <top.tsv> is the first lines of Blockchair's daily address dump (address, balance in sats), which is
 * sorted by balance. Only the head is needed:
 *
 *   curl -s https://gz.blockchair.com/bitcoin/addresses/blockchair_bitcoin_addresses_latest.tsv.gz | gunzip | head -n 300000 > top.tsv
 *
 * Each address is then checked once against the same Esplora API the page uses, a few a second.
 * The page shows these verdicts as a snapshot and checks live again when an address is opened.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseAddress } from '../src/address';
import { DEFAULT_ENDPOINT, fetchAddressInfo } from '../src/esplora';
import { assess } from '../src/exposure';
import { typeOf } from '../src/rings';

const [file, date, api = DEFAULT_ENDPOINT] = process.argv.slice(2);
if (!file || !date) throw new Error('usage: richlist.ts <top.tsv> <YYYY-MM-DD> [esplora-api]');

const CODES = { exposed: 'e', hidden: 'h', spent: 's', unused: 'u', unknown: 'x' } as const;
// The 1,000 largest, then topped up so every address ring has at least MIN_PER_RING: Taproot is young
// and barely reaches the top 1,000, so its ring is filled from further down the list.
const MIN_PER_RING = 40;
const picked: [string, number][] = []; // address, rank by balance
const perRing = new Map<number, number>();
const extra: [string, number][] = [];
let rank = 0;
for (const line of readFileSync(file, 'utf8').split('\n').slice(1)) {
  const address = line.split('\t')[0]?.trim();
  if (!address) continue;
  rank++;
  let ring: number | null = null;
  try {
    if (parseAddress(address).network === 'mainnet') ring = typeOf(address);
  } catch {
    // Blockchair's stand-ins for outputs without an address, such as bare public keys: skipped.
  }
  if (ring === null) continue;
  if (picked.length < 1000) picked.push([address, rank]);
  else if ((perRing.get(ring) ?? 0) < MIN_PER_RING) extra.push([address, rank]);
  else continue;
  perRing.set(ring, (perRing.get(ring) ?? 0) + 1);
}
picked.push(...extra);
console.log('per ring', Object.fromEntries(perRing));

// The largest few of each ring are checked first, so even a partial run gives every address type a sample.
const FIRST = 3;
const seen = new Map<number, number>();
const early: [string, number][] = [];
const rest: [string, number][] = [];
for (const p of picked) {
  const ring = typeOf(p[0]) ?? -1;
  const n = seen.get(ring) ?? 0;
  seen.set(ring, n + 1);
  (n < FIRST ? early : rest).push(p);
}

// Progress is saved beside the input after every address. When the API keeps refusing, the run
// writes what it has and stops; running it again later checks only the rest.
type Entry = [string, number, string, number];
const progress = `${file}.progress.json`;
const done = new Map<string, Entry>(existsSync(progress) ? (JSON.parse(readFileSync(progress, 'utf8')) as Entry[]).map((e) => [e[0], e]) : []);

function write() {
  const list = picked.flatMap(([address]) => (done.has(address) ? [done.get(address)!] : []));
  mkdirSync('src/data', { recursive: true });
  writeFileSync('src/data/rich.json', JSON.stringify({ date, source: 'Blockchair address dump', count: list.length, list }) + '\n');
  return list.length;
}

let checked = 0;
let stopped = false;
for (const [address, at] of [...early, ...rest]) {
  if (done.has(address)) continue;
  for (let attempt = 0; ; attempt++) {
    try {
      const r = assess(parseAddress(address), await fetchAddressInfo(api, address));
      done.set(address, [address, r.balanceSats, CODES[r.status], at]);
      writeFileSync(progress, JSON.stringify([...done.values()]));
      break;
    } catch (err) {
      if (attempt >= 2) {
        console.log(`stopped: ${(err as Error).message}`);
        stopped = true;
        break;
      }
      await new Promise((ok) => setTimeout(ok, 30_000 * (attempt + 1)));
    }
  }
  if (stopped) break;
  if (++checked % 100 === 0) {
    console.log(`${done.size} of ${picked.length} checked`);
    write();
  }
  await new Promise((ok) => setTimeout(ok, 1500));
}

const n = write();
console.log(`wrote ${n} of ${picked.length} addresses${n < picked.length ? '; run again later to check the rest' : ''}`);
