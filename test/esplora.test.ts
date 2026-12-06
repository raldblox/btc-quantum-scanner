import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAddressInfo, LookupError } from '../src/esplora';

const reply = (body: string, status = 200) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }));

afterEach(() => vi.restoreAllMocks());

describe('fetchAddressInfo', () => {
  it('reads ordinary stats', async () => {
    reply(
      '{"address":"x","chain_stats":{"funded_txo_count":2,"funded_txo_sum":80000,"spent_txo_count":1,"spent_txo_sum":30000,"tx_count":3},' +
        '"mempool_stats":{"funded_txo_count":0,"funded_txo_sum":0,"spent_txo_count":0,"spent_txo_sum":0,"tx_count":0}}',
    );
    const info = await fetchAddressInfo('https://api.test', 'x');
    expect(info.chain_stats.funded_txo_sum).toBe(80_000);
    expect(info.balanceSats).toBe(50_000);
  });

  it('keeps the balance exact when lifetime totals pass 2^53 satoshis', async () => {
    // A real hot wallet on 7 December 2026: about 181.9 million BTC received over its life.
    reply(
      '{"address":"1Kr6QSydW9bFQG1mXiPNNu6WpJGmUa9i1g","chain_stats":{"funded_txo_count":480519,"funded_txo_sum":18188489791076251,"spent_txo_count":480514,"spent_txo_sum":18188347428460514,"tx_count":494421},' +
        '"mempool_stats":{"funded_txo_count":1,"funded_txo_sum":30815883487,"spent_txo_count":2,"spent_txo_sum":90289841814,"tx_count":1}}',
    );
    const info = await fetchAddressInfo('https://api.test', '1Kr6QSydW9bFQG1mXiPNNu6WpJGmUa9i1g');
    expect(info.balanceSats).toBe(82_888_657_410);
    expect(info.chain_stats.funded_txo_count).toBe(480_519);
  });

  it('rejects a malformed reply', async () => {
    reply('{"chain_stats":{"funded_txo_count":-1}}');
    await expect(fetchAddressInfo('https://api.test', 'x')).rejects.toBeInstanceOf(LookupError);
  });
});
