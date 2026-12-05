// Phase 10 mockups: shared data prep. Every number comes from p10-live.json (popstats data, 5 Dec 01:21 UTC)
// or p10-peers.json (exchange APIs + DefiLlama, 5 Dec 01:34 UTC). Nothing is typed in by hand.
export const fmt = (n, d = 2) => {
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(d)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(d)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}K`;
  return `${s}$${a.toFixed(0)}`;
};
export const pct = (n, d = 1) => `${n > 0 ? '+' : ''}${n.toFixed(d)}%`;
const day = iso => new Date(iso);   // a 16:00-to-16:00 UTC row is named by its start date, as in app.js
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const dlabel = iso => { const d = day(iso); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };

export async function load() {
  const [live, peers] = await Promise.all([fetch('p10-live.json').then(r => r.json()), fetch('p10-peers.json').then(r => r.json())]);
  const D = live.datasets;
  const ms = D['Market summary'].rows[0];
  const ph = D['Protocol history'].rows.slice(0, -1);          // drop the partial newest bar
  const flAll = D['Fees and liquidations'].rows;                // today so far counts toward the running total, like the all-time card
  const fl = flAll.filter(r => !r.in_progress);
  const ft = D['Fee totals'].rows[0];
  const dep = D['Bridge depositors'].rows;
  const vol = Object.fromEntries(ph.map(r => [r.day, r.total_volume]));

  // events found in the data
  const peak = ph.reduce((a, r) => r.total_volume > a.total_volume ? r : a);
  const m100 = ph.find(r => r.live_markets >= 100);
  const low = fl.reduce((a, r) => r.cumulative_net_fee_revenue < a.cumulative_net_fee_revenue ? r : a);
  const pos = fl.find(r => r.day > low.day && r.cumulative_net_fee_revenue > 0);
  const rate = r => vol[r.day] ? r.fees / vol[r.day] * 1e4 : null;   // bps
  const swI = fl.findIndex((r, i) => i > 0 && rate(r) > 1 && fl.slice(0, i).every(p => rate(p) == null || rate(p) < 1));
  const sw = fl[swI];   // the switch day itself is partial, so quote the full days either side

  // week on week, complete days
  const wk = (rows, f, n = 7) => [rows.slice(-n).reduce((s, r) => s + f(r), 0), rows.slice(-2 * n, -n).reduce((s, r) => s + f(r), 0)];
  const week = [
    ['Volume', ...wk(ph, r => r.total_volume)],
    ['Fees', ...wk(fl, r => r.fees)],
    ['Net fee revenue', ...wk(fl, r => r.net_fee_revenue)],
    ['Liquidated', ...wk(fl, r => r.liquidation_volume)],
    ['New depositor accounts', ...wk(dep.slice(0, -1), r => r.new_accounts)],
  ].map(([k, a, b]) => ({ k, a, b, ch: (a - b) / Math.abs(b) * 100 }));

  // peers: volume from each exchange's own API (24h rolling), OI and fees from DefiLlama
  const L = peers.llama;
  const ex = ['PopDEX', 'Hyperliquid', 'Aster', 'Lighter', 'edgeX'].map(n => {
    const v = n === 'PopDEX' ? ms.volume_24h_usd : peers.vol24h[n];
    const oi = L[n].oi, fee = L[n].fees24h || null;               // edgeX reads 0 on DefiLlama: a gap, not zero
    return { n, v, oi, turn: v / oi, fee, bps: fee ? fee / v * 1e4 : null };
  });

  return {
    asOf: live.generatedAt, peersAsOf: peers.asOf, ms, ph, fl, flAll, ft, ex, week,
    tvl: D['Bridge custody'].rows[0].tvl_usd, aum: D['Vault AUM'].rows.at(-1).vault_aum,
    accounts: dep.at(-1).accounts_total,
    ev: { peak, m100, low, pos, sw, swRate: [rate(fl[swI - 1]), rate(fl[swI + 1])] },
  };
}

// daily volume stacked by asset, with event pins
export function volumeChart(el, S, t) {
  const x = S.ph.map(r => r.day);
  const pin = (iso, txt) => ({ xAxis: iso, label: { formatter: txt } });
  const bar = (name, k, c) => ({ name, type: 'bar', stack: 'v', data: S.ph.map(r => r[k]), itemStyle: { color: c }, barCategoryGap: '20%' });
  const s = [bar('BTC', 'btc', t.btc), bar('ETH', 'eth', t.eth), bar('SOL', 'sol', t.sol), bar('Other', 'other', t.oth)];
  s[0].markLine = { symbol: 'none', silent: true, lineStyle: { color: t.muted, type: [4, 4] },
    label: { position: 'end', color: t.ink, fontSize: 12, fontFamily: 'PopdexSans' },
    data: [pin(S.ev.m100.day, '100 markets')] };
  return draw(el, t, x, s, v => fmt(v, 1));
}

// cumulative net fee revenue, with the low, the fee change and the turn
export function netChart(el, S, t) {
  const x = S.flAll.map(r => r.day);
  const y = S.flAll.map(r => r.cumulative_net_fee_revenue);
  const s = [{ type: 'line', data: y, showSymbol: false, lineStyle: { width: 2.5, color: t.pop },
    areaStyle: { color: t.popSoft }, markLine: { symbol: 'none', silent: true, lineStyle: { color: t.muted, type: [4, 4] },
      label: { position: 'end', color: t.ink, fontSize: 12, fontFamily: 'PopdexSans' },
      data: [{ xAxis: S.ev.sw.day, label: { formatter: 'Fee rates change' } }, { yAxis: 0, label: { show: false } }] },
    markPoint: { symbol: 'circle', symbolSize: 9, itemStyle: { color: t.pop, borderColor: t.card, borderWidth: 2 },
      label: { color: t.ink, fontSize: 12, fontFamily: 'PopdexSans', position: 'bottom', distance: 8 },
      data: [{ coord: [S.ev.low.day, S.ev.low.cumulative_net_fee_revenue], label: { formatter: `Low ${fmt(S.ev.low.cumulative_net_fee_revenue)}` } },
        { coord: [S.ev.pos.day, S.ev.pos.cumulative_net_fee_revenue], label: { formatter: `Positive ${dlabel(S.ev.pos.day)}`, position: 'top' } }] } }];
  return draw(el, t, x, s, v => fmt(v, 1));
}

function draw(el, t, x, series, yf) {
  const c = echarts.init(el, null, { renderer: 'svg' });
  c.setOption({
    animationDuration: 500, grid: { left: 8, right: 16, top: 28, bottom: 4, containLabel: true },
    textStyle: { fontFamily: 'PopdexSans' },
    tooltip: { trigger: 'axis', valueFormatter: v => fmt(v), backgroundColor: t.card, borderColor: t.line, textStyle: { color: t.ink } },
    xAxis: { type: 'category', data: x, axisTick: { show: false }, axisLine: { lineStyle: { color: t.line } },
      axisLabel: { color: t.muted, formatter: v => dlabel(v), interval: 29 } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: t.grid } }, axisLabel: { color: t.muted, formatter: yf } },
    series,
  });
  addEventListener('resize', () => c.resize());
  return c;
}

// one dot per exchange on a log scale; PopDEX in brand colour
export function dots(rows, key, f, t, log = true) {
  const vals = rows.map(r => r[key]).filter(v => v != null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const sc = v => log ? (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo) || 1) : (v - lo) / (hi - lo || 1);
  const W = 560, pad = 40;
  const sorted = rows.filter(r => r[key] != null).sort((a, b) => a[key] - b[key]);
  const last = { 14: -1e9, 66: -1e9, 0: -1e9, 80: -1e9 };          // label rows: above, below, then a second row each side
  const g = sorted.map(r => {
    const x = pad + sc(r[key]) * (W - 2 * pad), me = r.n === 'PopDEX';
    const y = [14, 66, 0, 80].find(y => x - last[y] > 120) ?? 66; last[y] = x;
    return `<g><circle cx="${x}" cy="40" r="${me ? 8 : 6}" fill="${me ? t.pop : t.dot}"/>
      <text x="${x}" y="${y + 10}" text-anchor="middle" font-size="12" fill="${me ? t.ink : t.muted}" font-weight="${me ? 700 : 500}">${r.n} ${f(r[key])}</text></g>`;
  }).join('');
  const miss = rows.filter(r => r[key] == null).map(r => r.n);
  return `<svg viewBox="0 0 ${W} 92" width="100%" height="92"><line x1="${pad}" x2="${W - pad}" y1="40" y2="40" stroke="${t.line}" stroke-width="2"/>${g}</svg>`
    + (miss.length ? `<div class="miss">${miss.join(', ')}: no data on DefiLlama</div>` : '');
}

export const rank = (rows, key, hiFirst = true) => {
  const s = rows.filter(r => r[key] != null).sort((a, b) => hiFirst ? b[key] - a[key] : a[key] - b[key]);
  return `#${s.findIndex(r => r.n === 'PopDEX') + 1} of ${s.length}`;
};
