// Independent audit of the PopDEX numbers in data.json, written apart from engine/fetch.mjs so it does not share its bugs.
// Re-reads perps-metrics, candles and tickers and compares: fee totals and fee days, candle days vs perps-metrics volume,
// BTC/ETH/SOL turnover and closes, the peer table's PopDEX row, and the right-now numbers.
//   node parity/audit-popdex.mjs                  (live site; ~40 PopDEX calls, ~400 weight, ~20 s)
//   node parity/audit-popdex.mjs data/data.json   (a local run)
// Tolerances: 0.01% for sums, 0.5% for candle vs perps-metrics volume (candles run 0.1-0.2% above it).
import { readFileSync } from 'node:fs';
const SRC = process.argv[2] || 'https://popstats.pages.dev/data/data.json';
const D = SRC.startsWith('http') ? await (await fetch(SRC + '?x=' + Date.now())).json() : JSON.parse(readFileSync(SRC, 'utf8'));
const ds = k => D.datasets[k].rows;
const API = 'https://api.popdex.xyz/api/v1', H = 3600e3, DAY = 864e5;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0;
async function api(p) { await sleep(n++ ? 400 : 0); const r = await fetch(API + p); const j = await r.json(); if (j.code !== '200') throw new Error(p + ' ' + j.code); return j.data; }
const N = x => Number(x);
const out = [];
const cmp = (name, ours, ref, tolPct = 0.01, note = '') => {
  const d = ours == null || ref == null ? null : (ours - ref) / (Math.abs(ref) || 1) * 100;
  out.push({ name, ours, ref, diff_pct: d == null ? null : +d.toFixed(4), ok: d != null && Math.abs(d) <= tolPct, note });
};
const gen = Date.parse(D.generatedAt);
const lastClosedHour = Math.floor((gen - 900000) / H) * H, dayEnd = Math.floor((gen - 900000) / DAY) * DAY;
const LAUNCH = Date.UTC(2026, 6, 3, 16);
const pm = (a, b) => api(`/public/perps-metrics?startTime=${a}&endTime=${b}`);

// 1. All-time, 24h, 7d, 30d fee totals: one perps-metrics call each, against the engine's sum of daily calls
const ft = ds('Fee totals')[0];
const all = { fees: 0, supplySideRevenue: 0, revenue: 0, liquidationVolume: 0 };   // one call rejects a 155-day window (50015): sum 30-day chunks
for (let a = LAUNCH; a < lastClosedHour; a += 30 * DAY) { const d = await pm(a, Math.min(a + 30 * DAY, lastClosedHour)); for (const k in all) all[k] += N(d[k]); }
cmp('Fees, all time', ft.fees_alltime, N(all.fees));
cmp('Rebates, all time', ft.rebates_alltime, N(all.supplySideRevenue));
cmp('Net fee revenue, all time', ft.net_fee_revenue_alltime, N(all.revenue));
cmp('Liquidated, all time', ft.liquidations_alltime, N(all.liquidationVolume));
const d7 = await pm(dayEnd - 7 * DAY, dayEnd), d30 = await pm(dayEnd - 30 * DAY, dayEnd), h24 = await pm(lastClosedHour - DAY, lastClosedHour);
cmp('Fees 7d', ft.fees_7d, N(d7.fees)); cmp('Fees 30d', ft.fees_30d, N(d30.fees));
cmp('Rebates 7d', ft.rebates_7d, N(d7.supplySideRevenue)); cmp('Rebates 30d', ft.rebates_30d, N(d30.supplySideRevenue));
cmp('Liquidated 7d', ft.liquidations_7d, N(d7.liquidationVolume)); cmp('Liquidated 30d', ft.liquidations_30d, N(d30.liquidationVolume));
cmp('Fees 24h', ft.fees_24h, N(h24.fees));

// 2. Daily fee rows (16:00-16:00 UTC) at fixed points across history
const fl = ds('Fees and liquidations');
const pick = ['2026-07-03', '2026-08-15', '2026-09-28', '2026-10-28', '2026-11-12', fl.filter(r => !r.in_progress).at(-1).day.slice(0, 10)];
for (const p of pick) {
  const r = fl.find(x => x.day.startsWith(p)); if (!r) { out.push({ name: 'fee day ' + p, note: 'row missing' }); continue; }
  const a = Date.parse(r.day), d = await pm(a, a + DAY);
  cmp(`Fee day ${p}: fees`, r.fees, N(d.fees)); cmp(`Fee day ${p}: net`, r.net_fee_revenue, N(d.revenue)); cmp(`Fee day ${p}: liquidated`, r.liquidation_volume, N(d.liquidationVolume));
}
// running totals add up
let c = 0; fl.forEach(r => c += r.net_fee_revenue); cmp('Net revenue cumulative = sum of days', fl.at(-1).cumulative_net_fee_revenue, c, 1e-9);

// 3. Daily volume (candle days) against perps-metrics volume for the same 16:00-16:00 window (perps-metrics volume is 0 before ~24 Sep)
const ph = ds('Protocol history'), done = ph.filter(r => Date.parse(r.day) + DAY <= gen);
for (const r of done.slice(-10)) { const a = Date.parse(r.day), d = await pm(a, a + DAY); cmp(`Candle day ${r.day.slice(0, 10)} volume vs perps-metrics`, r.total_volume, N(d.volume), 0.5); }
let cv = 0; ph.forEach(r => cv += r.total_volume); cmp('All-time volume = sum of days', ph.at(-1).cumulative_volume, cv, 1e-9);

// 4. BTC / ETH / SOL daily candles straight from the candle endpoint
for (const [sym, k, set] of [['BTCUSDT', 'btc', 'BTC'], ['ETHUSDT', 'eth', 'ETH'], ['SOLUSDT', 'sol', 'SOL']]) {
  const rows = await api(`/public/market/candles?category=Futures&interval=1D&type=Market&limit=12&symbol=${sym}`);
  for (const x of rows.slice(-6)) {
    const t = N(x[0]), day = new Date(t).toISOString(), r = ph.find(y => y.day === day), s = ds(set).find(y => y.day === day);
    if (!r || Date.parse(day) + DAY > gen) continue;
    cmp(`${sym} ${day.slice(0, 10)} turnover`, r[k], N(x[6]), 0.01); if (s) cmp(`${sym} ${day.slice(0, 10)} close`, s.close, N(x[4]), 0.0001);
  }
}

// 5. Peer table PopDEX row: UTC-day volume from our hourly candles vs perps-metrics UTC day
const pd = D.datasets['Peer daily'].rows.filter(r => r.exchange === 'PopDEX' && r.volume_usd);
for (const r of pd.slice(-8)) { const a = Date.parse(r.day), d = await pm(a, a + DAY); cmp(`PopDEX UTC ${r.day.slice(0, 10)} volume vs perps-metrics`, r.volume_usd, N(d.volume), 0.5); cmp(`PopDEX UTC ${r.day.slice(0, 10)} fees (DefiLlama) vs perps-metrics`, r.fees_usd, N(d.fees), 0.01); }

// 6. Right-now numbers: tickers again (they move, so a drift is expected; reported with the gap in minutes)
const t = [...await api('/public/market/tickers?category=Futures&limit=100&cursor=0'), ...await api('/public/market/tickers?category=Futures&limit=100&cursor=100')];
const live = t.filter(x => x.status !== 'PreTrading');
const ms = ds('Market summary')[0], mins = ((Date.now() - gen) / 60000).toFixed(0);
cmp(`24h volume now (data is ${mins} min old)`, ms.volume_24h_usd, live.reduce((s, x) => s + N(x.turnover24h), 0), 100, 'moves');
cmp(`Open interest now (data is ${mins} min old)`, ms.oi_usd, live.reduce((s, x) => s + N(x.openInterest) * N(x.markPrice), 0), 100, 'moves');
cmp('Markets live', ms.markets, live.length, 0);
console.log(`data ${D.generatedAt}, ${n} PopDEX calls`);
for (const r of out) console.log(`${r.ok ? 'OK  ' : 'DIFF'} ${r.name.padEnd(58)} ${String(r.ours?.toFixed?.(2)).padStart(18)} ${String(r.ref?.toFixed?.(2)).padStart(18)} ${r.diff_pct}% ${r.note || ''}`);
const bad = out.filter(r => !r.ok); console.log(bad.length ? `\n${bad.length} differ` : '\nall match'); process.exitCode = bad.length ? 1 : 0;
