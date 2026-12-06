import { GENESIS_PUBKEY as GENESIS } from './pubkey';

/** Well-known wallets anyone can check. Every key here was read from the block it appears in. */
export interface Preset {
  id: string;
  title: string;
  note: string;
  entries: { input: string; name: string }[];
}

const BLOCK1 =
  '0496b538e853519c726a2c91e61ec11600ae1390813a627c66fb8be7947be63c52da7589379515d4e0a604f8141781e62294721166bf621e73a82cbf2342c858ee';
const BLOCK9 =
  '0411db93e1dcdb8a016b49840f8c53bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3';
const HAL =
  '04ae1a62fe09c5f51b13905f07f06b99a2f7159b2225f374cd378d71302fa28414e7aab37397f554a7df5f142c21c1b7303b8a0626f1baded5c72a704f7e6cd84c';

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
      { input: BLOCK9, name: 'Satoshi: block 9 key, the sender' },
      { input: HAL, name: 'Hal Finney: the receiving key' },
    ],
  },
  {
    id: 'genesis',
    title: 'The genesis key',
    note: 'Its key also controls the 1A1zP1… address.',
    entries: [{ input: GENESIS, name: 'Genesis block key' }],
  },
  {
    id: 'reused',
    title: 'A big reused address',
    note: 'Cold storage that has spent before.',
    entries: [{ input: '34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo', name: 'Large 3… cold-storage address' }],
  },
];
