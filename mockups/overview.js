// Overview mockups (phase 8). Real data from ../data/data.json. Layout chosen by <body data-layout="strip|hero">.
const data = await (await fetch('../data/data.json')).json(), D = data.datasets;
const one = k => D[k].rows[0], rows = k => D[k].rows;
const $ = s => document.querySelector(s), css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const usd = (v, dp) => { const a = Math.abs(v), s = v < 0 ? '-' : ''; const [d, u] = a >= 1e9 ? [a / 1e9, 'B'] : a >= 1e6 ? [a / 1e6, 'M'] : a >= 1e3 ? [a / 1e3, 'K'] : [a, ''];
  return `${s}$${d.toFixed(dp ?? (d >= 100 ? 1 : 2))}${u}`; };
const int = v => Math.round(v).toLocaleString('en-US'), pct = v => v.toFixed(1) + '%';
const M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], dayF = t => { const d = new Date(t); return `${d.getUTCDate()} ${M[d.getUTCMonth()]}`; };
$('.logo').innerHTML = await (await fetch('../assets/logo.svg')).text();
$('#asof').textContent = new Date(data.generatedAt).toISOString().slice(11, 16) + ' UTC';

// Complete days only (the newest daily candle is still in progress).
const hist = rows('Protocol history').slice(0, -1), fees = rows('Fees and liquidations').slice(0, -1), acc = rows('Bridge depositors');
const sum = (a, k) => a.reduce((s, r) => s + (r[k] || 0), 0);
const vs = (a, k, n) => { const cur = sum(a.slice(-n), k), prev = sum(a.slice(-2 * n, -n), k); return prev ? (cur / prev - 1) * 100 : null; };
const last = a => a[a.length - 1];

const METRICS = [
  { l: 'All-time volume', v: last(rows('Protocol history')).cumulative_volume, f: usd, kind: 'line', s: hist.map(r => [r.day, r.cumulative_volume]), note: 'since 3 Jul' },
  { l: '30d volume', v: one('Protocol volume').volume_30d_usd, f: usd, kind: 'bar', s: hist.map(r => [r.day, r.total_volume]), chg: vs(hist, 'total_volume', 30), note: 'vs prior 30d' },
  { l: 'Fees paid', v: one('Fee totals').fees_alltime, f: usd, kind: 'line', s: fees.map(r => [r.day, r.cumulative_fees]), chg: vs(fees, 'fees', 30), note: '30d vs prior 30d' },
  { l: 'Net fee revenue', v: one('Fee totals').net_fee_revenue_alltime, f: usd, kind: 'line', s: fees.map(r => [r.day, r.cumulative_net_fee_revenue]), note: 'fees minus rebates' },
  { l: 'Depositor accounts', v: last(acc).accounts_total, f: int, kind: 'line', s: acc.map(r => [r.day, r.accounts_total]), add: last(acc).accounts_total - acc[acc.length - 31].accounts_total, note: 'in 30d' },
  { l: 'Vault AUM', v: one('Liquidity vault').tvl_usd, f: usd, kind: 'line', s: rows('Vault AUM').map(r => [r.day, r.vault_aum]), note: `NAV ${one('Liquidity vault').nav.toFixed(4)}` },
];
const NOW = [
  ['24h volume', usd(one('Market summary').volume_24h_usd)], ['Open interest', usd(one('Market summary').oi_usd)],
  ['Exchange TVL', usd(one('Bridge custody').tvl_usd)], ['BTC share', pct(one('Market summary').btc_volume_share_pct)],
  ['Markets live', int(one('Market summary').markets)], ['Funding, OI-weighted', one('Market summary').avg_funding_hourly_pct.toFixed(4) + '%/h'],
];
const TILES = [
  ['Growth', 'Daily volume', usd(last(hist).total_volume), hist.slice(-60).map(r => r.total_volume), 'bar'],
  ['Markets', 'Markets live', int(one('Market summary').markets), hist.map(r => r.live_markets), 'line'],
  ['Fees', 'Net fee revenue', usd(one('Fee totals').net_fee_revenue_alltime), fees.map(r => r.cumulative_net_fee_revenue), 'line'],
  ['Vault', 'Vault AUM', usd(one('Liquidity vault').tvl_usd), rows('Vault AUM').map(r => r.vault_aum), 'line'],
  ['Quality', 'BTC spread', rows('Order book').find(r => r.symbol === 'BTCUSDT').spread_bps.toFixed(2) + ' bps', null],
  ['BTC', 'BTC price', '$' + Math.round(last(rows('BTC')).close).toLocaleString('en-US'), rows('BTC').slice(-60).map(r => r.close), 'line'],
  ['Liquidations', '30d liquidated', usd(one('Fee totals').liquidations_30d), fees.slice(-60).map(r => r.liquidation_volume), 'bar'],
  ['Reference', 'Contract specs', `${rows('Market specs').length} markets`, null],
];

// Count-up once, 600 ms ease-out.
const count = (el, to, f) => { const t0 = performance.now(); const step = t => { const k = Math.min(1, (t - t0) / 600), e = 1 - (1 - k) ** 3;
  el.textContent = f(to * e); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); };
const chg = m => m.chg != null ? `<span class="chg ${m.chg >= 0 ? 'up' : 'dn'}">${m.chg >= 0 ? '+' : ''}${m.chg.toFixed(1)}%</span> ` : m.add != null ? `<span class="chg up">+${int(m.add)}</span> ` : '';

// Big chart.
const big = echarts.init($('#big'), null, { renderer: 'svg' });
const draw = m => big.setOption({
  animationDuration: 700, animationEasing: 'cubicOut', grid: { left: 8, right: 8, top: 16, bottom: 28, containLabel: true },
  tooltip: { trigger: 'axis', backgroundColor: css('--card'), borderColor: css('--line'), textStyle: { color: css('--ink'), fontFamily: 'PopdexSans' },
    valueFormatter: m.f },
  xAxis: { type: 'time', axisLine: { lineStyle: { color: css('--line') } }, axisTick: { show: false }, axisLabel: { color: css('--muted'), fontFamily: 'PopdexSans', formatter: dayF }, splitLine: { show: false } },
  yAxis: { type: 'value', scale: m.kind === 'line', axisLabel: { color: css('--muted'), fontFamily: 'PopdexSans', formatter: v => m.f(v, 0) }, splitLine: { lineStyle: { color: css('--grid') } } },
  series: [{ type: m.kind, data: m.s, showSymbol: false, smooth: .2, barMaxWidth: 10, itemStyle: { color: css('--pop'), borderRadius: [3, 3, 0, 0] },
    lineStyle: { width: 2.5, color: css('--pop') },
    areaStyle: m.kind === 'line' ? { color: css('--pop'), opacity: .08 } : undefined }],
}, true);
addEventListener('resize', () => big.resize());

// Layout A (strip): Plausible-style metric strip that switches the chart. Layout B (hero): one big number + metric list.
const layout = document.body.dataset.layout, pick = $('#pick');
const select = i => { const m = METRICS[i];
  pick.querySelectorAll('[data-i]').forEach(b => b.classList.toggle('on', +b.dataset.i === i));
  if ($('#heroL')) { $('#heroL').textContent = m.l; count($('#heroV'), m.v, m.f); $('#heroN').innerHTML = chg(m) + m.note; }
  draw(m); };
pick.innerHTML = METRICS.map((m, i) => layout === 'strip'
  ? `<button data-i="${i}"><span class="lbl">${m.l}</span><b class="num" data-v="${i}">${m.f(0)}</b><span class="lbl">${chg(m)}${m.note}</span></button>`
  : `<button data-i="${i}"><span>${m.l}</span><b data-v="${i}">${m.f(0)}</b><span class="c">${chg(m)}</span></button>`).join('');
pick.onclick = e => { const b = e.target.closest('[data-i]'); if (b) select(+b.dataset.i); };
METRICS.forEach((m, i) => count(pick.querySelector(`[data-v="${i}"]`), m.v, m.f));
select(0);

$('#now').innerHTML = NOW.map(([l, v]) => `<div><div class="lbl">${l}</div><div class="num">${v}</div></div>`).join('');
$('#tiles').innerHTML = TILES.map(([t, l, v], i) => `<button class="box tile in" style="animation-delay:${i * 40}ms"><h3>${t}</h3><span class="lbl">${l}</span><span class="num">${v}</span><div class="spark" id="sp${i}"></div><span class="go">Open ${t}</span></button>`).join('');
TILES.forEach(([, , , s, kind], i) => { const el = $('#sp' + i); if (!s) { el.remove(); return; }
  echarts.init(el, null, { renderer: 'svg' }).setOption({ animationDuration: 700, grid: { left: 0, right: 0, top: 2, bottom: 0 }, xAxis: { type: 'category', show: false }, yAxis: { type: 'value', show: false, scale: kind === 'line' },
    series: [{ type: kind, data: s, showSymbol: false, barCategoryGap: '30%', itemStyle: { color: css('--pop'), opacity: .55, borderRadius: [2, 2, 0, 0] }, lineStyle: { width: 2, color: css('--pop') } }] }); });

// Tab pill slides to the active tab.
const tabs = $('.tabs'), pill = tabs.querySelector('.pill');
const movePill = b => { pill.style.left = b.offsetLeft + 'px'; pill.style.width = b.offsetWidth + 'px'; };
tabs.onclick = e => { const b = e.target.closest('button'); if (!b) return; tabs.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); movePill(b); };
document.fonts.ready.then(() => movePill(tabs.querySelector('.on')));
