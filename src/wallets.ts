import { GENESIS_PUBKEY } from './pubkey';

/**
 * Wallets shown on the map. Satoshi-era keys were read from the blocks they appear in.
 * Every other label is an outside attribution by Arkham Intelligence, named on its card with a link,
 * not a statement by the owner. Balances and verdicts always come from a live lookup.
 */
export type Group = 'satoshi' | 'exchanges' | 'funds' | 'seized';

export const GROUPS: Record<Group, string> = {
  satoshi: 'Satoshi era',
  exchanges: 'Exchanges',
  funds: 'Funds and issuers',
  seized: 'Hacked and seized',
};

export interface Source {
  label: string;
  url?: string;
}

export interface Wallet {
  input: string;
  name: string;
  group: Group;
  note: string;
  /** Where the wallet sits around its ring, in radians; 0 is right, -π/2 faces the viewer. */
  bearing: number;
  source: Source;
}

export const BLOCK1 =
  '0496b538e853519c726a2c91e61ec11600ae1390813a627c66fb8be7947be63c52da7589379515d4e0a604f8141781e62294721166bf621e73a82cbf2342c858ee';
export const BLOCK9 =
  '0411db93e1dcdb8a016b49840f8c53bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3';
export const HAL =
  '04ae1a62fe09c5f51b13905f07f06b99a2f7159b2225f374cd378d71302fa28414e7aab37397f554a7df5f142c21c1b7303b8a0626f1baded5c72a704f7e6cd84c';

const ON_CHAIN: Source = { label: 'Read from the block it appears in' };
const TOP_12: Source = {
  label: 'Arkham Intelligence label, via Bitcoin.com News, July 2026',
  url: 'https://news.bitcoin.com/inside-the-top-12-bitcoin-addresses-who-holds-1-35-million-btc/',
};
const IBIT: Source = {
  label: 'Arkham Intelligence, August 2026',
  url: 'https://arkm.com/research/blackrock-records-six-straight-days-of-btc-inflows-1-5b',
};

export const WALLETS: Wallet[] = [
  { input: BLOCK1, name: 'Satoshi: block 1 mining key', group: 'satoshi', note: 'Mined 9 January 2009 and never moved.', bearing: -2.35, source: ON_CHAIN },
  { input: BLOCK9, name: 'Satoshi: block 9 key', group: 'satoshi', note: 'Sent Hal Finney 10 BTC in block 170, the first bitcoin payment.', bearing: -1.75, source: ON_CHAIN },
  { input: HAL, name: 'Hal Finney: block 170 key', group: 'satoshi', note: 'Received the first bitcoin payment, from Satoshi.', bearing: -1.15, source: ON_CHAIN },
  { input: GENESIS_PUBKEY, name: 'Genesis block key', group: 'satoshi', note: 'Its key also controls the 1A1zP1… address.', bearing: -0.55, source: ON_CHAIN },

  { input: '34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo', name: 'Binance cold wallet', group: 'exchanges', note: 'The largest single bitcoin address on 6 December 2026, in Blockchair’s dump. By 7 December, almost all of it had been moved out.', bearing: 2.75, source: TOP_12 },
  { input: '3M219KR5vEneNb47ewrPfWyb5jQ2DjxRP6', name: 'Binance cold wallet 2', group: 'exchanges', note: 'The second-largest address on 6 December 2026, in Blockchair’s dump. It sends as well as receives.', bearing: 3.25, source: TOP_12 },
  { input: 'bc1ql49ydapnjafl5t2cp9zqpjwe6pdgmxy98859v2', name: 'Robinhood cold wallet', group: 'exchanges', note: 'First funded in May 2023.', bearing: 2.9, source: TOP_12 },
  { input: 'bc1qgdjqv0av3q56jvd82tkdjpy7gdp9ut8tlqmgrpmv24sq90ecnvqqjwvw97', name: 'Bitfinex cold wallet', group: 'exchanges', note: 'Cold storage opened in August 2019.', bearing: 3.45, source: TOP_12 },

  { input: 'bc1qvlk0r584m74kyf6tdq8r8es43w0e4y20sm2whg', name: 'BlackRock IBIT custody', group: 'funds', note: 'One of the iShares Bitcoin Trust custody addresses. The fund spreads its coins over thousands of them.', bearing: -0.2, source: IBIT },
  { input: 'bc1qhug23ff3jy0lnuy27huz93rp70z9mcts48n4ev', name: 'BlackRock IBIT custody 2', group: 'funds', note: 'Another iShares Bitcoin Trust custody address.', bearing: 0.25, source: IBIT },
  { input: 'bc1qjasf9z3h7w3jspkhtgatgpyvvzgpa2wwd2lr0eh5tx44reyn2k7sfc27a4', name: 'Tether bitcoin reserve', group: 'funds', note: 'Bitcoin held by the issuer of USDT.', bearing: 0.7, source: TOP_12 },

  { input: 'bc1qazcm763858nkj2dj986etajv6wquslv8uxwczt', name: 'U.S. government: Bitfinex hack recovery', group: 'seized', note: 'Bitcoin recovered from the 2016 Bitfinex hack.', bearing: 1.35, source: TOP_12 },
  { input: '1FeexV6bAHb8ybZjqQMjJrcCrHGW9sb6uF', name: 'Mt. Gox hack wallet', group: 'seized', note: 'Coins taken in the Mt. Gox hack, first funded March 2011.', bearing: 1.85, source: TOP_12 },
];
