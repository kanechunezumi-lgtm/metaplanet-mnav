import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvHistory, movingAverage, classifyTier, tierThreshold, TIERS, priceForEv, shouldAlert } from './pure.mjs';

// 2営業日 + 土曜1日の最小構成。fx は円→ドル(0.01 = 100円/ドル)。
function company() {
  return { companies: { '3350.T': {
    processedMetrics: {
      historicalLiquidityOriginal: { dates: ['2026-11-26', '2026-11-27'] },
      preferredStocks: [{ currency: 'JPY', notionalMillions: 100,
        history: [{ effective_date: '2026-11-27', currency: 'JPY', notional_millions: 100 }] }]
    },
    historicalDataOriginal: {
      dates: ['2026-11-26', '2026-11-27', '2026-11-28'],
      stock_prices: [100, 120, 120],
      total_outstanding_shares: [1000000, 1000000, 1000000],
      btc_balance: [10, 10, 10],
      debt: [1000, 1000, 1000],          // USD
      cash_balance: [null, 500, 500],    // USD, null は 0 扱い
      btc_prices: [100000, 100000, 100000], // USD
      historical_fx_rates: [0.01, 0.01, 0.01]
    }
  } } };
}

test('営業日だけを使い、負債・現金はドル→円、優先株は効力発生日から足す', () => {
  const h = buildEvHistory(company(), null);
  assert.equal(h.length, 2);   // 土曜(11-28)は入らない
  // 11-26: (100*1e6 + 1000*100) / (100000*100*10) = 100,100,000 / 100,000,000
  assert.ok(Math.abs(h[0].ev - 1.001) < 1e-9, `ev=${h[0].ev}`);
  // 11-27: (120e6 + 100,000 - 50,000 + 100e6) / 1e8
  assert.ok(Math.abs(h[1].ev - 2.2005) < 1e-9, `ev=${h[1].ev}`);
});

test('CoinGecko の1時間足があれば大引け(06:30 UTC)前後の平均を使う', () => {
  const t6 = Date.parse('2026-11-26T06:00:00Z'), t7 = Date.parse('2026-11-26T07:00:00Z');
  const h = buildEvHistory(company(), [[t6, 9000000], [t7, 11000000]]);
  // BTC = 1,000万円 → 日次(100000USD×100 = 1,000万円)と同じ値になる組み合わせ
  assert.ok(Math.abs(h[0].ev - 1.001) < 1e-9);
  const h2 = buildEvHistory(company(), [[t6, 20000000], [t7, 20000000]]);
  assert.ok(Math.abs(h2[0].ev - 0.5005) < 1e-9, `ev=${h2[0].ev}`);
});

test('壊れた JSON は null', () => {
  assert.equal(buildEvHistory({}, null), null);
});

test('移動平均は当日を除いた直近 n 営業日', () => {
  const hist = [{ d: '2026-11-24', ev: 1 }, { d: '2026-11-25', ev: 2 },
    { d: '2026-11-26', ev: 3 }, { d: '2026-11-27', ev: 100 }];
  assert.equal(movingAverage(hist, 3, '2026-11-27'), 2);
  assert.equal(movingAverage(hist, 2, '2026-11-28'), 51.5);
  assert.equal(movingAverage(hist, 5, '2026-11-28'), null);
});

test('段階の判定(25日線 0.86 の場合)', () => {
  const ma = 0.86;
  assert.equal(classifyTier(0.85, ma).tier, 2);     // 0.85 以下は段階2
  assert.equal(classifyTier(0.86, ma).tier, 0);
  assert.equal(classifyTier(0.84, ma).tier, 2);
  assert.equal(classifyTier(0.82, ma).tier, 3);
  assert.equal(classifyTier(0.783, ma).tier, 3);
});

test('段階1は25日線-3%、絶対水準より上にあるとき', () => {
  const ma = 1.0;
  assert.equal(classifyTier(0.975, ma).tier, 0);
  assert.equal(classifyTier(0.97, ma).tier, 1);
  assert.equal(classifyTier(0.93, ma).tier, 2);     // -7%
  assert.equal(classifyTier(0.91, ma).tier, 3);     // -9%
  assert.ok(Math.abs(classifyTier(0.95, ma).dev + 0.05) < 1e-12);
});

test('しきい値は「または」なので高い方', () => {
  assert.ok(Math.abs(tierThreshold(TIERS[1], 0.86) - 0.85) < 1e-12);   // 0.86×0.93=0.80 < 0.85
  assert.ok(Math.abs(tierThreshold(TIERS[1], 1.0) - 0.93) < 1e-12);
  assert.ok(Math.abs(tierThreshold(TIERS[2], 0.86) - 0.82) < 1e-12);
});

test('EV mNAV から株価への逆算', () => {
  const p = { btcPrice: 10000000, btcHoldings: 10, shares: 1000000, debt: 2e7, preferred: 1e7, cash: 5e6 };
  const px = priceForEv(0.8, p);
  const ev = (px * p.shares + p.debt + p.preferred - p.cash) / (p.btcPrice * p.btcHoldings);
  assert.ok(Math.abs(ev - 0.8) < 1e-12);
});

test('アラートは段階が上がったときと日付が変わったときだけ', () => {
  assert.equal(shouldAlert(0, null, '2026-11-30'), false);
  assert.equal(shouldAlert(1, null, '2026-11-30'), true);
  assert.equal(shouldAlert(1, { day: '2026-11-30', tier: 1 }, '2026-11-30'), false);
  assert.equal(shouldAlert(2, { day: '2026-11-30', tier: 1 }, '2026-11-30'), true);
  assert.equal(shouldAlert(1, { day: '2026-11-30', tier: 3 }, '2026-11-30'), false);
  assert.equal(shouldAlert(1, { day: '2026-11-29', tier: 3 }, '2026-11-30'), true);
});
