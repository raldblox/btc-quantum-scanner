import { GENESIS_PUBKEY } from './pubkey';
import { BLOCK1, BLOCK9, HAL } from './wallets';

/** One-click checks. Every Satoshi-era key here was read from the block it appears in; see wallets.ts for the rest. */
export interface Preset {
  id: string;
  title: string;
  note: string;
  entries: { input: string; name: string }[];
}

export const PRESETS: Preset[] = [
  {
    id: 'block1',
    title: 'Satoshi, block 1',
    note: 'Mined 9 January 2009 and never moved.',
    entries: [{ input: BLOCK1, name: 'Satoshi: block 1 mining key' }],
  },
  {
    id: 'hal',
    title: 'The first payment',
    note: 'Block 170: Satoshi sent Hal Finney 10 BTC.',
    entries: [
      { input: BLOCK9, name: 'Satoshi: block 9 key' },
      { input: HAL, name: 'Hal Finney: block 170 key' },
    ],
  },
  {
    id: 'genesis',
    title: 'The genesis key',
    note: 'Its key also controls the 1A1zP1… address.',
    entries: [{ input: GENESIS_PUBKEY, name: 'Genesis block key' }],
  },
  {
    id: 'binance',
    title: 'Binance cold wallet',
    note: 'The largest single address, per Arkham Intelligence.',
    entries: [{ input: '34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo', name: 'Binance cold wallet' }],
  },
  {
    id: 'ibit',
    title: 'BlackRock IBIT',
    note: 'An iShares Bitcoin Trust custody address, per Arkham.',
    entries: [{ input: 'bc1qvlk0r584m74kyf6tdq8r8es43w0e4y20sm2whg', name: 'BlackRock IBIT custody' }],
  },
  {
    id: 'usgov',
    title: 'U.S. government',
    note: 'Recovered from the 2016 Bitfinex hack, per Arkham.',
    entries: [{ input: 'bc1qazcm763858nkj2dj986etajv6wquslv8uxwczt', name: 'U.S. government: Bitfinex hack recovery' }],
  },
];
