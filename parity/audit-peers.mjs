// Peer table audit: re-sweeps Aster and edgeX daily volume for the last 8 UTC days (counting markets not trading today
// too), and re-reads DefiLlama's perps-only fees and open interest for the same days.
//   node parity/audit-peers.mjs                  (live site; ~850 Aster/edgeX calls, ~2 min, no PopDEX budget)
//   node parity/audit-peers.mjs data/data.json
// Hyperliquid is not re-swept (240 calls at 1.8 s); Lighter has no UTC-day volume to check.
import { readFileSync } from 'node:fs';
const SRC = process.argv[2] || 'https://popstats.pages.dev/data/data.json';
const D = SRC.startsWith('http') ? await (await fetch(SRC + '?x=' + Date.now())).json() : JSON.parse(readFileSync(SRC, 'utf8'));
const PD = D.datasets['Peer daily'].rows;
const j = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = 864e5, d1 = Math.floor(Date.parse(D.datasets['Peer daily'].asOf) / DAY) * DAY, d0 = d1 - 8 * DAY, key = t => new Date(Math.floor(t / DAY) * DAY).toISOString();
const res = {};

// Aster: every symbol in exchangeInfo, by status
const info = await j('https://fapi.asterdex.com/fapi/v1/exchangeInfo');
const byStatus = {}; info.symbols.forEach(s => byStatus[s.status] = (byStatus[s.status] || 0) + 1);
const aster = { trading: {}, other: {} };
let i = 0;
for (const s of info.symbols) {
  if (i++) await sleep(130);
  try {
    for (const k of await j(`https://fapi.asterdex.com/fapi/v1/klines?symbol=${s.symbol}&interval=1d&limit=10`)) {
      if (k[0] < d0 || k[0] >= d1) continue;
      const m = aster[s.status === 'TRADING' ? 'trading' : 'other']; m[key(k[0])] = (m[key(k[0])] || 0) + Number(k[7]);
      if (k[0] % DAY) res.asterMisaligned = (res.asterMisaligned || 0) + 1;
    }
  } catch (e) { res.asterErr = (res.asterErr || 0) + 1; }
}
res.asterStatus = byStatus;

// edgeX: every contract in metadata
const edgeBase = 'https://edgex-prod-v2.edgex.exchange/api/v2/public';
const meta = (await j(`${edgeBase}/meta/getMetaData`)).data.contractList;
const edgex = {}; let mis = 0, eerr = 0;
for (const c of meta) {
  try {
    const r = await j(`${edgeBase}/quote/getKline?contractId=${c.contractId}&klineType=DAY_1&size=10&priceType=LAST_PRICE`);
    for (const k of r.data.dataList) { const t = Number(k.klineTime); if (t % DAY) mis++; if (t >= d0 && t < d1) edgex[key(t)] = (edgex[key(t)] || 0) + Number(k.value); }
  } catch (e) { eerr++; }
}
res.edgex = { contracts: meta.length, misaligned: mis, errors: eerr, enableTrade: meta.filter(c => c.enableTrade).length };

const llama = {};
for (const [n, slug] of [['Hyperliquid', 'hyperliquid-perps'], ['Aster', 'aster-perps'], ['Lighter', 'lighter-perps'], ['edgeX', 'edgex']])
  for (const kind of ['fees', 'open-interest']) for (const [t, v] of (await j(`https://api.llama.fi/summary/${kind}/${slug}?excludeTotalDataChartBreakdown=true`)).totalDataChart || [])
    (llama[n + kind] ||= {})[new Date(t * 1000).toISOString()] = v || null;
const rows = [];
for (let t = d0; t < d1; t += DAY) {
  const day = new Date(t).toISOString(), g = n => PD.find(r => r.day === day && r.exchange === n)?.volume_usd;
  rows.push({ day: day.slice(0, 10), aster_site: g('Aster'), aster_trading: aster.trading[day], aster_not_trading_now: aster.other[day] || 0, edgex_site: g('edgeX'), edgex_recheck: edgex[day] });
}
const f = v => v == null ? 'null' : (v / 1e9).toFixed(4) + 'B', pc = (a, b) => a == null || b == null ? 'n/a' : ((a - b) / (b || 1) * 100).toFixed(3) + '%';
console.log(`data ${D.generatedAt}; Aster symbols by status ${JSON.stringify(res.asterStatus)}; edgeX ${JSON.stringify(res.edgex)}`);
for (const r of rows) console.log(`${r.day}  Aster ${f(r.aster_site)} vs ${f(r.aster_trading)} (+${f(r.aster_not_trading_now)} not trading now) ${pc(r.aster_site, r.aster_trading)}   edgeX ${f(r.edgex_site)} vs ${f(r.edgex_recheck)} ${pc(r.edgex_site, r.edgex_recheck)}`);
console.log('\nDefiLlama now vs the site (it revises recent days):');
for (const r of PD.filter(r => r.exchange !== 'PopDEX' && Date.parse(r.day) >= d0))
  console.log(`${r.day.slice(0, 10)} ${r.exchange.padEnd(12)} fees ${pc(r.fees_usd, llama[r.exchange + 'fees']?.[r.day])}  OI ${pc(r.oi_usd, llama[r.exchange + 'open-interest']?.[r.day])}`);
