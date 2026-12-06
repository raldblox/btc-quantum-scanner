import { describe, expect, it } from 'vitest';
import { parseAddress } from '../src/address';
import { RICH, SAMPLES } from '../src/rich';
import { typeOf } from '../src/rings';

describe('largest-address snapshot', () => {
  it('holds valid mainnet addresses, each once', () => {
    for (const r of RICH) expect(parseAddress(r.address).network, r.address).toBe('mainnet');
    expect(new Set(RICH.map((r) => r.address)).size).toBe(RICH.length);
  });

  it('gives every address type a sample wallet', () => {
    const types = new Set([...SAMPLES].map((a) => typeOf(a)));
    for (const type of [1, 2, 3, 4]) expect(types.has(type), `type ${type}`).toBe(true);
  });
});
