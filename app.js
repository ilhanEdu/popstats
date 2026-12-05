// PopDEX Analytics: one spec per Dune card (same 7 sections, same order), rendered from data/data.json.
const res0 = await fetch('data/data.json', { cache: 'no-cache' }), etag0 = res0.headers.get('etag');
const data = await res0.json();
const D = data.datasets;
const $ = id => document.getElementById(id);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

// ---------- formats ----------
const usd = (v, dp) => {
  if (v == null || Number.isNaN(v)) return 'n/a';
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  const [d, u] = a >= 1e9 ? [a / 1e9, 'B'] : a >= 1e6 ? [a / 1e6, 'M'] : a >= 1e3 ? [a / 1e3, 'K'] : [a, ''];
  return `${s}$${d.toFixed(dp ?? (u ? (d >= 100 ? 1 : 2) : d >= 100 ? 0 : 2))}${u}`;
};
const usdAxis = v => usd(v, 1).replace('.0', ''); // 1.5B and 2B never collapse into two "$2B" ticks
const int = v => Math.round(v).toLocaleString('en-US');
const pct = dp => v => v.toFixed(dp) + '%';
const spct = dp => v => (v > 0 ? '+' : '') + v.toFixed(dp) + '%';
const dp = n => v => v.toFixed(n);
const price = v => v.toLocaleString('en-US', { maximumSignificantDigits: 6 });
const sym = s => String(s).replace(/USDT$/, '');
const esc = v => String(v).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`); // API strings never become HTML
const utc = iso => new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayF = t => { const d = new Date(t); return `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const hourF = t => { const d = new Date(t); return `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:00 UTC`; };
const timeF = t => new Date(t).toISOString().slice(11, 19) + ' UTC';
const xFmt = { day: dayF, hour: hourF, filled_at: timeF };

// ---------- derived ratios (computed here from the datasets above; no extra API calls) ----------
// Complete days only: a daily row counts once its whole day (candle 16:00 to 16:00 UTC, or UTC day) has passed.
const isDone = (r, asOf) => Date.parse(r.day) + 864e5 <= Date.parse(asOf);
const doneRows = k => D[k].rows.filter(r => isDone(r, D[k].asOf));
const T = r => Date.parse(r.day);
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const sumBy = (a, f) => a.reduce((s, r) => s + (f(r) || 0), 0);
const roll = (a, i, n, f) => i + 1 < n ? null : sumBy(a.slice(i + 1 - n, i + 1), f);
{
  const hist = doneRows('Protocol history'), vol = new Map(hist.map(r => [r.day, r.total_volume]));
  const fees = doneRows('Fees and liquidations').filter(r => vol.get(r.day) > 0).map(r => ({ ...r, volume: vol.get(r.day), rebates_abs: Math.abs(r.rebates_paid) }));
  const fi = new Map(fees.map((r, i) => [r.day, i]));
  const rows = hist.map((r, i) => {
    const o = { day: r.day, volume: r.total_volume, btc_share_pct: r.total_volume ? r.btc / r.total_volume * 100 : null, momentum: null, take_rate_7d_bps: null,
      rebate_rate_7d_bps: null, net_take_rate_7d_bps: null, rebates_pct_of_fees_7d: null, liquidations_bps_7d: null };
    const v7 = roll(hist, i, 7, x => x.total_volume), v30 = roll(hist, i, 30, x => x.total_volume);
    o.momentum = v7 != null && v30 ? (v7 / 7) / (v30 / 30) : null;
    const j = fi.get(r.day);
    if (j != null && j >= 6) {
      const fv = roll(fees, j, 7, x => x.volume);
      o.take_rate_7d_bps = roll(fees, j, 7, x => x.fees) / fv * 1e4;
      o.rebate_rate_7d_bps = roll(fees, j, 7, x => x.rebates_abs) / fv * 1e4;
      o.net_take_rate_7d_bps = roll(fees, j, 7, x => x.net_fee_revenue) / fv * 1e4;
      const f7 = roll(fees, j, 7, x => x.fees);
      o.rebates_pct_of_fees_7d = f7 ? roll(fees, j, 7, x => x.rebates_abs) / f7 * 100 : null;
      o.liquidations_bps_7d = roll(fees, j, 7, x => x.liquidation_volume) / fv * 1e4;
    }
    return o;
  });
  D['Daily ratios'] = { asOf: D['Fees and liquidations'].asOf, source: ['Protocol history', 'Fees and liquidations'], rows, fees };

  // Per-market daily volume -> share of each day's volume in its 5 largest markets, and how many markets traded over $1M.
  const byDay = new Map();
  for (const s of Object.keys(D['Market daily'].bySymbol || {})) for (const [t, , v] of D['Market daily'].bySymbol[s]) (byDay.get(t) || byDay.set(t, []).get(t)).push(v || 0);
  const conc = [...byDay.entries()].sort((a, b) => a[0] - b[0]).filter(([t]) => t + 864e5 <= Date.parse(D['Market daily'].asOf)).map(([t, vs]) => {
    vs.sort((a, b) => b - a); const all = vs.reduce((a, b) => a + b, 0);
    return { day: new Date(t).toISOString(), top5_share_pct: all ? vs.slice(0, 5).reduce((a, b) => a + b, 0) / all * 100 : null, markets_over_1m: vs.filter(v => v > 1e6).length, volume: all };
  });
  conc.forEach((r, i) => { const a = roll(conc, i, 7, x => x.volume); r.top5_share_7d = a ? conc.slice(i - 6, i + 1).reduce((s, x) => s + x.volume * x.top5_share_pct / 100, 0) / a * 100 : null; });
  D['Market concentration'] = { asOf: D['Market daily'].asOf, source: D['Market daily'].source, rows: conc };

  const ms = D['Market summary'].rows[0], tvl = D['Bridge custody'].rows[0]?.tvl_usd, vault = D['Liquidity vault'].rows[0], bal = D['Protocol balances'].rows[0];
  D['Ratios now'] = { asOf: D['Market summary'].asOf, source: ['Market summary', 'Bridge custody', 'Liquidity vault', 'Protocol balances'], rows: [{
    volume_to_oi: ms.volume_24h_usd / ms.oi_usd, oi_to_tvl: tvl ? ms.oi_usd / tvl : null, vault_to_oi: vault.tvl_usd / ms.oi_usd, insurance_vs_oi_pct: bal.insurance_vs_oi_pct }] };
}
const bps = v => v.toFixed(2) + ' bps', xr = v => v.toFixed(2) + 'x';

// ---------- the board ----------
// counter: [label, dataset, column, format, qualifier, row]   (row -1 = last row)
// chart:   { t, d, ds, kind, x, y: [[col, label, colourVar, format, type]], fmt, full, range, rows (transform), pick (chart-only subset), cols (table) }
const top = (key, n = 20) => rows => [...rows].sort((a, b) => Math.abs(b[key]) - Math.abs(a[key])).slice(0, n);
const S = [
  { id: 'growth', h: 'Growth', lede: "From one market on 3 Jul to every market listed today. One bar per PopDEX daily candle (16:00 to 16:00 UTC). The newest bar is the day still in progress.",
    bands: [[['All-time volume', 'Protocol history', 'volume_alltime_usd', usd, 'since 3 Jul', -1], ['Exchange TVL', 'Bridge custody', 'tvl_usd', usd, 'USDT held by the two bridges'], ['Open interest', 'Market summary', 'oi_usd', usd, 'all markets']],
      [['24h volume', 'Market summary', 'volume_24h_usd', usd], ['7d volume', 'Protocol volume', 'volume_7d_usd', usd, 'rolling'], ['30d volume', 'Protocol volume', 'volume_30d_usd', usd, 'rolling'],
        ['BTC share', 'Market summary', 'btc_volume_share_pct', pct(1), 'of 24h volume'], ['Funding (hourly)', 'Market summary', 'avg_funding_hourly_pct', pct(4), r => `OI-weighted, ${r.avg_funding_apr_pct.toFixed(1)}% APR`]]],
    cards: [
      { t: 'Daily volume by asset', ds: 'Protocol history', kind: 'bar', stack: 1, hv: ['total_volume'], x: 'day', full: 1, range: 1, fmt: usd,
        y: [['btc', 'BTC', '--c2'], ['eth', 'ETH', '--c1'], ['sol', 'SOL', '--c3'], ['other', 'Other markets', '--other']] },
      { t: 'Cumulative volume since launch', ds: 'Protocol history', kind: 'area', x: 'day', fmt: usd, y: [['cumulative_volume', 'Cumulative volume']] },
      { t: 'Daily volume vs 7d average', ds: 'Protocol history', kind: 'mix', x: 'day', range: 1, fmt: usd,
        y: [['total_volume', 'Daily volume', '--c1', , 'bar'], ['avg_7d_volume', '7d average', '--c2', , 'line']] },
      { t: 'Markets live over time', ds: 'Protocol history', kind: 'step', diff: 1, x: 'day', tall: 1, fmt: int, y: [['live_markets', 'Markets live']] },
      { t: 'Volume share', d: 'Share of 24h volume, top 8 markets', ds: 'Volume share', kind: 'hbar', x: 'market', fmt: pct(1),
        rows: rows => { const s = rows.reduce((a, r) => a + r.volume_24h_usd, 0); return rows.map(r => ({ ...r, share_pct: r.volume_24h_usd / s * 100 })); },
        y: [['share_pct', 'Share of 24h volume']], cols: [['market', 'Market', sym], ['volume_24h_usd', '24h volume', usd], ['share_pct', 'Share', pct(1)]] },
      { t: 'Depositor accounts', d: 'Wallets that deposited through the PopDEX bridges. Not the same as traders.', ds: 'Bridge depositors', kind: 'panels', x: 'day', full: 1, range: 1, fmt: int,
        y: [['accounts_total', 'Accounts, running total', '--c1', , 'line'], ['new_accounts', 'New accounts per day', '--c2', , 'bar']] },
      { t: 'Volume momentum', d: '7-day average daily volume / 30-day average. Above 1.00 means volume is speeding up.', ds: 'Daily ratios', kind: 'line', x: 'day', range: 1, diff: 1, fmt: xr,
        y: [['momentum', 'Momentum']] },
      { t: 'BTC share of daily volume', ds: 'Daily ratios', kind: 'line', x: 'day', range: 1, diff: 1, fmt: pct(1), y: [['btc_share_pct', 'BTC share', '--c2']] },
    ] },
  { id: 'markets', h: 'Markets', lede: 'Volume, open interest, 24h movers and spreads across the listed futures.',
    cards: [
      { t: 'Compare markets', d: 'Pick up to 4 markets. Daily candles, 16:00 to 16:00 UTC.', ds: 'Market daily', kind: 'line', x: 'day', full: 1, range: 1, compare: 1, fmt: usd, y: [] },
      { t: 'Volume by market', d: '24h volume, top 20 of all markets', ds: 'Markets', kind: 'hbar', x: 'symbol', fmt: usd, pick: top('volume_24h_usd'), y: [['volume_24h_usd', '24h volume']] },
      { t: 'Open interest by market', d: 'Top 20 of all markets', ds: 'Markets', kind: 'hbar', x: 'symbol', fmt: usd, pick: top('oi_usd'), y: [['oi_usd', 'Open interest']] },
      { t: '24h movers', d: '10 biggest gainers and 10 biggest losers, % change', ds: '24h movers', kind: 'hbar', sign: 1, hl: 'top gainer', x: 'symbol', fmt: spct(2), ax: v => (v > 0 ? '+' : '') + v + '%',
        pick: rows => { const s = [...rows].sort((a, b) => b.change_24h_pct - a.change_24h_pct); return [...s.slice(0, 10), ...s.slice(-10)]; }, y: [['change_24h_pct', '24h change']] },
      { t: 'Spread by market', d: 'Best bid to best ask in basis points, 20 widest', ds: 'Order book', kind: 'hbar', hl: 'widest', x: 'symbol', fmt: dp(1), pick: top('spread_bps'), y: [['spread_bps', 'Spread (bps)']],
        cols: [['symbol', 'Market', sym], ['spread_bps', 'Spread (bps)', dp(1)], ['bid', 'Bid', price], ['ask', 'Ask', price], ['bid_size', 'Bid size', price], ['ask_size', 'Ask size', price]] },
      { t: 'Markets table', ds: 'Markets', kind: 'table', full: 1, search: 1,
        cols: [['symbol', 'Market', sym], ['last_price', 'Price', price], ['change_24h', '24h', v => spct(2)(v * 100), v => v >= 0 ? 'up' : 'dn'], ['volume_24h_usd', '24h volume', usd],
          ['oi_usd', 'Open interest', usd], ['funding_rate', 'Funding (bps/h)', v => (v * 1e4).toFixed(3)], ['status', 'Status']] },
      { t: 'Open interest, recorded daily', d: `PopDEX publishes no OI history. One snapshot per market each UTC day, recorded since ${D['Recorded OI'].recordedSince ? dayF(D['Recorded OI'].recordedSince) : 'the first run'}, never backfilled.`,
        ds: 'Recorded OI', kind: 'line', x: 'day', full: 1, range: 1, dots: 1, scale: false, fmt: usd, y: [['oi_usd', 'Open interest, all markets']],
        rows: rows => { const m = new Map(); for (const r of rows) { const d = m.get(r.day) || m.set(r.day, { day: r.day, oi_usd: 0, markets: 0 }).get(r.day); d.oi_usd += r.oi_usd; d.markets++; } return [...m.values()]; },
        tableRows: rows => [...rows].sort((a, b) => b.day.localeCompare(a.day) || b.oi_usd - a.oi_usd), search: 1,
        cols: [['symbol', 'Market', sym], ['day', 'Day', dayF], ['oi_usd', 'Open interest', usd], ['funding_rate', 'Funding (bps/h)', v => (v * 1e4).toFixed(3)], ['volume_24h_usd', '24h volume', usd], ['mark_price', 'Mark', price]] },
      { t: 'Market concentration', d: 'How much of each day\'s volume sits in the 5 largest markets, and how many markets trade over $1M a day', ds: 'Market concentration', kind: 'panels', x: 'day', full: 1, range: 1, diff: 1, fmt: pct(1),
        y: [['top5_share_7d', 'Top 5 markets, share of volume (7d rolling)', '--c1', pct(1), 'line'], ['markets_over_1m', 'Markets over $1M a day', '--c2', int, 'bar']] },
    ] },
  { id: 'quality', tab: 'Quality', h: 'Market quality', lede: 'Book depth, headroom to the OI caps, funding and the published fee schedule.',
    cards: [
      { t: 'BTC book depth', d: 'Bid and ask notional by distance from mid price (bps)', ds: 'Book depth', kind: 'cbar', x: 'bps_from_mid', xl: v => v + ' bps', fmt: usd,
        y: [['bid_notional', 'Bids', '--up'], ['ask_notional', 'Asks', '--dn']] },
      { t: 'OI vs per-account cap', d: 'Open interest as % of the per-account OI cap, top 20', ds: 'OI vs cap', kind: 'hbar', hl: 'closest to its cap', x: 'market', fmt: pct(1), pick: top('pct_of_account_cap'), y: [['pct_of_account_cap', '% of per-account cap']],
        cols: [['market', 'Market', sym], ['oi_usd', 'Open interest', usd], ['per_account_cap', 'Per-account cap', usd], ['pct_of_account_cap', '% of account cap', pct(1)], ['platform_cap', 'Platform cap', usd], ['pct_of_platform_cap', '% of platform cap', pct(2)]] },
      { t: 'Funding by market (bps/hr)', d: '20 largest rates by size', ds: 'Funding', kind: 'hbar', hl: 'largest', x: 'symbol', fmt: dp(3), pick: top('funding_bps'), y: [['funding_bps', 'Funding (bps/hr)']] },
      { t: 'BTC funding rate (bps/hr)', d: 'Hourly, last 30 days', ds: 'BTC funding', kind: 'line', diff: 1, x: 'hour', fmt: dp(3), tall: 1, y: [['funding_bps', 'BTC funding (bps/hr)']] },
      { t: 'Funding table', ds: 'Funding', kind: 'table', full: 1, search: 1,
        cols: [['symbol', 'Market', sym], ['funding_bps', 'Funding (bps/hr)', dp(3)], ['interval_hours', 'Interval (h)', int], ['next_funding', 'Next funding', hourF], ['min_rate_bps', 'Min (bps)', dp(0)], ['max_rate_bps', 'Max (bps)', dp(0)]] },
      { t: 'Fee schedule by VIP tier', d: 'Published schedule in bps, not collected revenue', ds: 'Fee schedule', kind: 'cbar', x: 'vip', xl: v => 'VIP ' + v, full: 1, fmt: v => v.toFixed(2) + ' bps',
        y: [['maker_bps', 'Maker', '--c1'], ['taker_bps', 'Taker', '--c2']] },
    ] },
  { id: 'fees', tab: 'Fees', h: 'Fees and liquidations', lede: 'What traders paid in fees, what PopDEX paid back as maker, referral and builder rebates and trader rewards, what is left as net revenue, and positions liquidated. Daily since launch on 3 Jul.',
    bands: [[['Fees collected', 'Fee totals', 'fees_alltime', usd, 'since 3 Jul'], ['Rebates paid', 'Fee totals', 'rebates_alltime', usd, 'since 3 Jul'],
      ['Net fee revenue', 'Fee totals', 'net_fee_revenue_alltime', usd, 'fees minus rebates, since 3 Jul'], ['Liquidated', 'Fee totals', 'liquidations_alltime', usd, 'since 3 Jul']],
      [['Fees 7d', 'Fee totals', 'fees_7d', usd, 'full UTC days'], ['Fees 30d', 'Fee totals', 'fees_30d', usd, 'full UTC days'], ['Rebates 7d', 'Fee totals', 'rebates_7d', usd, 'full UTC days'],
        ['Rebates 30d', 'Fee totals', 'rebates_30d', usd, 'full UTC days'], ['Liquidated 7d', 'Fee totals', 'liquidations_7d', usd, 'full UTC days'], ['Liquidated 30d', 'Fee totals', 'liquidations_30d', usd, 'full UTC days']]],
    cards: [
      { t: 'Daily fees and rebates', d: 'Rebates are drawn below zero', ds: 'Fees and liquidations', kind: 'bar', stack: 1, x: 'day', full: 1, range: 1, fmt: usd,
        y: [['fees', 'Fees', '--c1'], ['rebates_paid', 'Rebates paid', '--c2']] },
      { t: 'Daily liquidations', ds: 'Fees and liquidations', kind: 'bar', x: 'day', range: 1, fmt: usd, y: [['liquidation_volume', 'Liquidated', '--c4']] },
      { t: 'Cumulative fees and rebates', ds: 'Fees and liquidations', kind: 'line', x: 'day', fmt: usd,
        y: [['cumulative_fees', 'Fees', '--c1'], ['cumulative_rebates', 'Rebates', '--c2'], ['cumulative_net_fee_revenue', 'Net revenue', '--c3']] },
      { t: 'Where rebates go', ds: 'Fees and liquidations', kind: 'bar', stack: 1, hv: 0, x: 'day', range: 1, fmt: usd,
        y: [['maker_rebates', 'Maker rebates', '--c1'], ['referral_rebates', 'Referral rebates', '--c2'], ['builder_fees', 'Builder fees', '--c3'], ['trader_rewards', 'Trader rewards', '--c4']] },
      { t: 'Net fee revenue', d: 'Fees minus rebates, per day', ds: 'Fees and liquidations', kind: 'bar', stack: 1, hv: ['net_fee_revenue'], diff: 1, x: 'day', range: 1, fmt: usd,
        y: [['net_gain', 'Net gain', '--up'], ['net_loss', 'Net loss', '--dn']] },
      { t: 'Take rate', d: 'Per $10,000 traded: fees charged, rebates paid back, and what PopDEX keeps. 7-day rolling, in bps.', ds: 'Daily ratios', kind: 'line', x: 'day', full: 1, range: 1, diff: 1, scale: false, fmt: bps,
        y: [['take_rate_7d_bps', 'Fees', '--c1'], ['rebate_rate_7d_bps', 'Rebates', '--c2'], ['net_take_rate_7d_bps', 'Net, kept by PopDEX', '--c3']] },
      { t: 'Rebates as % of fees', d: 'Above 100% means PopDEX paid out more than it charged. 7-day rolling.', ds: 'Daily ratios', kind: 'line', x: 'day', range: 1, diff: 1, scale: false, fmt: pct(1),
        y: [['rebates_pct_of_fees_7d', 'Rebates / fees', '--c2']] },
      { t: 'Liquidations per $ of volume', d: 'Liquidated volume / traded volume, 7-day rolling, in bps', ds: 'Daily ratios', kind: 'line', x: 'day', range: 1, diff: 1, scale: false, fmt: bps,
        y: [['liquidations_bps_7d', 'Liquidated / volume', '--c4']] },
    ] },
  { id: 'vault', tab: 'Vault', h: 'Liquidity vault', lede: "The protocol's own market-making capital. The margin buffer and structure come first; the ratios underneath explain them.",
    bands: [[['Margin buffer', 'Vault health', 'buffer_pct', pct(1), 'above maintenance margin'], ['Vault TVL', 'Liquidity vault', 'tvl_usd', usd], ['Vault NAV', 'Liquidity vault', 'nav', dp(4), 'per share'],
      ['Vault APR', 'Liquidity vault', 'apr_pct', pct(2), 'annualised'], ['Vault PnL', 'Liquidity vault', 'all_time_pnl_usd', usd, 'all-time']],
      [['Insurance', 'Protocol balances', 'insurance_usd', usd, 'inside LP vault'], ['Insurance vs OI', 'Protocol balances', 'insurance_vs_oi_pct', pct(1), 'of open interest'],
        ['Vault cap used', 'Protocol balances', 'cap_used_pct', pct(2), 'of $1B cap'], ['7d max drawdown', 'Vault risk', 'max_dd_pct', pct(3), 'NAV peak to trough'],
        ['Top LP share', 'LP concentration', 'top1_share_pct', pct(2), 'of vault equity'], ['Vault depositors', 'Vault depositors', 'depositors', int, 'addresses']]],
    cards: [
      { t: 'Vault margin structure', d: 'Vault equity split by how much margin is used', ds: 'Vault health', kind: 'stack1', x: 'layer', fmt: usd,
        y: [['maintenance_margin', 'Maintenance margin', '--c4'], ['committed_above_floor', 'Committed above floor', '--c2'], ['available_margin', 'Available', '--c3']] },
      { t: 'Vault AUM', ds: 'Vault AUM', kind: 'area', x: 'day', fmt: usd, y: [['vault_aum', 'Vault AUM']] },
      { t: 'Vault NAV per share (% above 1.00)', ds: 'Vault NAV', kind: 'line', diff: 1, x: 'day', fmt: pct(2), y: [['nav_above_par_pct', 'NAV above 1.00']],
        cols: [['day', 'Day', dayF], ['nav_per_share', 'NAV per share', dp(6)], ['nav_above_par_pct', '% above 1.00', pct(3)]] },
      { t: 'Vault 7d PnL', d: 'PnL per point, last 7 days', ds: 'Vault PnL', kind: 'bar', sign: 1, hv: 0, x: 'hour', fmt: usd, y: [['pnl_usd', 'PnL']] },
      { t: 'LP deposits and withdrawals', d: 'Completed transfers, withdrawals drawn below zero', ds: 'LP flows', kind: 'bar', stack: 1, hv: ['net_usdt'], sum: 'net since the vault opened', x: 'day', full: 1, range: 1, fmt: usd,
        y: [['deposits_usdt', 'Deposits', '--up'], ['withdrawals_usdt', 'Withdrawals', '--dn']] },
      { t: 'Vault position size by market', d: 'Notional, top 20 of all positions', ds: 'Vault positions', kind: 'hbar', hl: 'largest', x: 'symbol', full: 1, fmt: usd, pick: top('notional'), y: [['notional', 'Notional']],
        cols: [['symbol', 'Market', sym], ['side', 'Side', v => v, v => v === 'Long' ? 'up' : 'dn'], ['qty', 'Quantity', price], ['mark', 'Mark', price], ['notional', 'Notional', usd],
          ['unpnl', 'Unrealised PnL', usd, v => v >= 0 ? 'up' : 'dn'], ['im', 'Initial margin', usd], ['funding', 'Funding', usd]] },
    ] },
  { id: 'btc', tab: 'BTC', h: 'BTC and majors', lede: 'BTC is the largest single market. BTC share in Growth has the live figure.',
    cards: [
      { t: 'BTC volume and price', d: 'Daily candles, two panels on one time axis', ds: 'BTC', kind: 'panels', x: 'day', full: 1, range: 1, fmt: usd,
        y: [['close', 'Close price', '--c2', v => '$' + price(v), 'line'], ['volume_usd', 'Volume', '--c1', usd, 'bar']] },
      { t: 'ETH daily volume', ds: 'ETH', kind: 'bar', x: 'day', range: 1, fmt: usd, y: [['volume_usd', 'Volume', '--c1']], cols: [['day', 'Day', dayF], ['close', 'Close', price], ['volume_usd', 'Volume', usd]] },
      { t: 'SOL daily volume', ds: 'SOL', kind: 'bar', x: 'day', range: 1, fmt: usd, y: [['volume_usd', 'Volume', '--c3']], cols: [['day', 'Day', dayF], ['close', 'Close', price], ['volume_usd', 'Volume', usd]] },
      { t: 'BTC hourly volume', d: 'Last 200 hours', ds: 'BTC hourly', kind: 'bar', x: 'hour', fmt: usd, y: [['volume_usd', 'Volume', '--c2']], cols: [['hour', 'Hour', hourF], ['close', 'Close', price], ['volume_usd', 'Volume', usd]] },
      { t: 'BTC fill tape price', d: 'Last 100 fills', ds: 'BTC tape', kind: 'line', x: 'filled_at', fmt: v => '$' + price(v), y: [['price', 'Fill price', '--c2']] },
      { t: 'BTC fills', ds: 'BTC tape', kind: 'table', full: 1,
        cols: [['filled_at', 'Time', timeF], ['side', 'Side', v => v, v => v === 'Buy' ? 'up' : 'dn'], ['price', 'Price', price], ['size_btc', 'Size (BTC)', v => v.toFixed(4)], ['notional_usd', 'Notional', v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })], ['exec_id', 'Exec id', v => v, () => 'mono']] },
    ] },
  { id: 'reference', h: 'Reference', lede: 'Contract specs for every listed market. Fee rates in Market quality are the published schedule, not collected revenue.',
    cards: [
      { t: 'Market specs', ds: 'Market specs', kind: 'table', full: 1, search: 1,
        cols: [['market', 'Market', sym], ['status', 'Status'], ['settles_in', 'Settles in'], ['tick_size', 'Tick size', price], ['lot_size', 'Lot size', price],
          ['min_notional', 'Min notional', v => '$' + int(v)], ['max_notional', 'Max notional', usd], ['funding_hrs', 'Funding interval (h)', int]] },
    ] },
];

// ---------- method notes (how each dataset is built; mirrors engine/fetch.mjs) ----------
const METHOD = {
  'Market summary': 'Sums over every market in /public/market/tickers. OI = openInterest × markPrice. BTC share = BTC turnover24h / all turnover24h. Funding = each market\'s rate from /market/funding-rate weighted by its OI; APR = that × 24 × 365.',
  'Markets': 'One row per market from /public/market/tickers: lastPrice, price24hPcnt, turnover24h, openInterest × markPrice, fundingRate, status.',
  'Order book': 'Best bid and best ask from /public/market/tickers. Spread (bps) = (ask − bid) / mark price × 10,000.',
  'Volume share': 'The 8 markets with the most turnover24h; every other market summed as Other.',
  '24h movers': 'price24hPcnt × 100 for every market.',
  'OI vs cap': 'Each market\'s OI divided by totalNotionalValue (platform cap) and by notionalValue (per-account cap) from /public/market/oi-limit.',
  'Protocol balances': 'Insurance = equity of the /public/insurance-fund wallets; wallets that are vault subvaults are not counted twice. Cap used = vault totalEquity / vaultCap. Insurance vs OI = insurance / total OI.',
  'Funding': '/market/funding-rate for every market. Rates × 10,000 = bps.',
  'Protocol history': 'Daily candles (16:00 to 16:00 UTC) for every trading market, turnover summed per day. Closed days are cached and a delisted market\'s past volume stays in. 7d average = mean of the last 7 daily totals. All-time = sum of every daily total.',
  'BTC': 'BTCUSDT daily candles: close and turnover.', 'ETH': 'ETHUSDT daily candles: close and turnover.', 'SOL': 'SOLUSDT daily candles: close and turnover.',
  'Protocol volume': 'Hourly candles for every trading market, turnover summed over the last 7 × 24 and 30 × 24 hours (rolling).',
  'BTC hourly': 'The last 200 hourly BTCUSDT candles.',
  'BTC tape': 'The last 100 BTCUSDT fills. Notional = price × size.',
  'BTC funding': 'BTCUSDT funding history with startTime set 30 days back (the endpoint returns 7 days by default). Rate × 10,000 = bps.',
  'Book depth': 'BTCUSDT order book, 200 levels a side. Each level\'s price × size is grouped by its distance from mid, rounded to whole bps, up to 60 bps.',
  'Fee schedule': 'BTCUSDT maker and taker rates per VIP level from /public/fee-rate. Rate × 10,000 = bps. A schedule, not income.',
  'Market specs': 'Every listed market in /config/symbols.',
  'Liquidity vault': 'The PopDEX Liquidity Vault in /vaults: totalEquity, nav, apr, allTimePnl, vaultCap.',
  'Vault PnL': 'The vault\'s weekPnl series in /vaults.',
  'Vault depositors': 'Every address in /vault/…/depositors and its equity.',
  'LP concentration': 'Largest depositor\'s equity / total depositor equity, from /vault/…/depositors.',
  'Vault risk': '7d max drawdown = largest fall from a running peak of NAV (account value / shares) in the Week series of /vault/…/history/portfolio.',
  'Vault NAV': 'NAV = account value / shares, Month series of /vault/…/history/portfolio. % above 1.00 = (NAV − 1) × 100.',
  'Vault AUM': 'Account value, Alltime series of /vault/…/history/portfolio.',
  'Vault health': 'From /vault/…/overview. Maintenance margin = mmr × equity. Committed above floor = initialMargin − maintenance margin. Available = availableMargin. Margin buffer = (1 − mmr) × 100.',
  'Vault positions': '/vault/…/positions. Notional = holdQty × markPrice.',
  'LP flows': '/vault/…/history/funds-transfer read in 30-day windows since the vault was created; a window that returns 100 rows is split. Completed transfers only, grouped by UTC day.',
  'Fees and liquidations': 'One /public/perps-metrics call per day (16:00 to 16:00 UTC). Fees = fees; rebates = supplySideRevenue; net = revenue; liquidated = liquidationVolume. The rebate split is makerRebate, referralRebate, builderFee and traderRewards.',
  'Fee totals': 'All-time = sum of the daily rows. 7d and 30d = one /public/perps-metrics call over the last 7 or 30 complete UTC days, as DefiLlama counts them.',
  'Bridge custody': 'USDT.balanceOf(bridge) read on Arbitrum and Morph L2 through public RPC, times PopDEX\'s USDT rate from /public/market/exchange-rates.',
  'Bridge depositors': 'Deposit events of both bridge contracts (eth_getLogs over public RPC). An account counts once, on the UTC day of its first deposit on either chain.',
  'Recorded OI': 'A snapshot of every market\'s OI (openInterest × markPrice), funding, 24h turnover and mark price, taken on the first refresh of each UTC day. Starts on the first recording; never backfilled.',
  'Daily ratios': 'Computed in the page from Protocol history and Fees and liquidations; complete days only. Momentum = mean daily volume of the last 7 days / mean of the last 30. Take rate = fees / volume over the last 7 days × 10,000; rebate rate and net take rate the same with rebates and net revenue. Liquidations per $ = liquidated / volume over 7 days × 10,000. Volume is candle turnover, which can differ from the volume inside perps-metrics.',
  'Market concentration': 'Computed in the page from Market daily; complete days only. Top 5 share = volume of the 5 largest markets that day / all volume, volume-weighted over 7 days. Markets over $1M = markets whose daily turnover passed $1M.',
  'Ratios now': 'Computed in the page. Volume / OI = 24h volume / open interest (Market summary). OI / TVL = open interest / Exchange TVL (Bridge custody). Vault / OI = vault TVL / open interest. Insurance / OI from Protocol balances.',
  'Market daily': 'Daily candles of every market (close and turnover), the same cached candles behind Protocol history. Index = close / the first close in the chosen range × 100.',
};

// ---------- page ----------
$('logo').innerHTML = await (await fetch('assets/logo.svg')).text();
const asofLabel = iso => (new Date().toISOString().slice(0, 10) === iso.slice(0, 10) ? '' : dayF(iso).replace(/ \d{4}$/, '') + ' ') + iso.slice(11, 16) + ' UTC';
$('asof').textContent = asofLabel(data.generatedAt);
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const srcHtml = d => `<span class="src">Source ${[].concat(d.source).map(s => `<code title="${s}">${s.replace(/0x([0-9a-f]{4})[0-9a-f]{32}([0-9a-f]{4})/i, '0x$1…$2').replace(/\s*\(.*\)$/, '')}</code>`).join('')}</span><span>As of ${utc(d.asOf)}</span>`;
const staleHtml = d => d?.stale ? `<span class="stale" title="${esc(d.error || '')}">Stale</span>` : '';

// Numbers count up from 0 the first time their view opens. nums[i] = [value, format].
const nums = [];
const numHtml = (v, f) => v == null ? 'n/a' : `<span data-n="${nums.push([v, f]) - 1}">${f(v)}</span>`;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const countUp = root => root.querySelectorAll('[data-n]:not([data-done])').forEach(el => {
  el.dataset.done = 1; if (still) return;
  const [to, f] = nums[el.dataset.n], t0 = performance.now();   // a frame stamp can precede t0, so k is clamped at 0
  const step = t => { const k = Math.min(1, Math.max(0, (t - t0) / 650)); el.textContent = f(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
});

const counter = ([l, ds, col, f, q, at]) => {
  const rows = D[ds]?.rows || [], r = at === -1 ? rows.at(-1) : rows[0];
  return `<div><div class="l">${l}${staleHtml(D[ds])}</div><div class="v" title="${ds}: ${col}">${numHtml(r?.[col], f)}</div>${q ? `<div class="q">${typeof q === 'function' ? q(r) : q}</div>` : ''}</div>`;
};
const band = (b, i = 0) => `<div class="band${i ? ' sm' : ''}${b.length > 4 ? ' many' : ''}" style="grid-template-columns:repeat(${b.length},1fr)">${b.map(counter).join('')}</div>`;
const rangeHtml = '<div class="range" title="Date range for every daily chart on the site"><div class="seg" data-g><button data-d="7">7D</button><button data-d="30">30D</button><button data-d="90" class="on">90D</button><button data-d="0">All</button></div><input type="date" data-gf aria-label="From"><span>to</span><input type="date" data-gt aria-label="To"></div>';

// Headline for a chart card: the latest value and how it moved. Bars: last complete period against the average of the 7 before it. Levels: change over 30 days.
const chgOf = (v, ref, f, diff) => { if (!diff && ref > 0 && v >= 0) { const p = (v / ref - 1) * 100; return `<span class="chg ${p >= 0 ? 'up' : 'dn'}">${spct(1)(p)}</span>`; }
  const d = v - ref; return `<span class="chg ${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : ''}${f(d).replace(/%$/, ' pts')}</span>`; };
const hvHtml = (v, f, q) => `<div class="hv"><b>${numHtml(v, f)}</b><span>${q}</span></div>`;
const headline = c => {
  if (c.kind === 'table' || c.compare || c.kind === 'cbar' || c.kind === 'stack1' || c.hv === 0) return '';
  const d = D[c.ds], [k, , , f0, t0] = c.hv || c.y[0], f = f0 || c.fmt, t = r => Date.parse(r[c.x]);
  let rows = (c.rows ? c.rows(d.rows) : d.rows).filter(r => r[k] != null);
  if (c.kind === 'hbar') { const r = (c.pick ? c.pick(rows) : rows)[0]; return r ? hvHtml(r[k], f, `${esc(sym(r[c.x]))} ${c.hl || 'leads'}`) : ''; }
  if (c.sum) return hvHtml(sumBy(rows, r => r[k]), f, c.sum);
  const bar = c.kind === 'bar' || c.kind === 'mix' || t0 === 'bar', span = c.x === 'day' ? 864e5 : 36e5;
  if (bar) rows = rows.filter(r => t(r) + span <= Date.parse(d.asOf));     // complete periods only
  const last = rows.at(-1); if (!last) return '';
  const when = c.x === 'day' ? dayF(t(last)).replace(/ \d{4}$/, '') : c.x === 'hour' ? hourF(t(last)) : 'latest';
  const ref = bar ? mean(rows.slice(-8, -1).map(r => r[k])) : [...rows].reverse().find(r => t(r) <= t(last) - 30 * 864e5)?.[k];
  return hvHtml(last[k], f, `${when}${ref == null ? '' : ` · ${chgOf(last[k], ref, f, c.diff)} ${bar ? `vs ${span === 864e5 ? '7-day' : '7-hour'} average` : 'in 30 days'}`}`);
};

$('tabs').insertAdjacentHTML('beforeend', [['overview', 'Overview'], ['peers', 'Peers'], ...S.map(s => [s.id, s.tab || s.h])].map(([id, l]) => `<a href="#${id}" data-id="${id}">${l}</a>`).join(''));
$('sections').innerHTML = S.map(s => `<section class="view" id="v-${s.id}"><div class="head"><div><h1>${s.h}</h1><p class="lede">${s.lede}</p></div>${s.cards.some(c => c.range) ? rangeHtml : ''}</div>
  ${(s.bands || []).map(band).join('')}
  <div class="grid">${s.cards.map(c => {
    const id = slug(c.t), tbl = c.kind === 'table';
    return `<article class="card${c.full ? ' full' : ''}${tbl ? ' tbl' : ''}" id="${id}">
      <h3>${c.t}${staleHtml(D[c.ds])}</h3>${c.d ? `<div class="d">${c.d}</div>` : ''}${headline(c)}
      <div class="bar">${tbl ? '' : '<div class="seg" data-v><button class="on">Chart</button><button>Table</button></div>'}
        ${c.compare ? '<div class="dd" data-pick><button class="ddb"><span></span><i class="car d"></i></button><div class="ddp"><input class="search" placeholder="Search market"><div class="ddl"></div></div></div><div class="seg" data-metric><button class="on" data-m="volume">Volume</button><button data-m="index">Price, indexed to 100</button></div>' : ''}<span class="sp"></span>
        ${c.search ? '<input class="search" placeholder="Search market" data-q>' : ''}
        ${c.range ? '<div class="seg" data-r><button data-d="30">30D</button><button data-d="90" class="on">90D</button><button data-d="0">All</button></div>' : ''}</div>
      ${tbl ? '' : `<div class="chart${c.tall || c.kind === 'hbar' ? ' tall' : ''}"></div>`}<div class="tv"></div>${c.compare ? '<div class="cmp"></div>' : ''}
      <div class="ft">${srcHtml(D[c.ds])}<span class="sp"></span><a data-m>Method</a><a data-csv>CSV</a><a data-json>JSON</a>${tbl ? '' : '<a data-png>PNG</a>'}<a data-link>Link</a></div>
      <div class="method" hidden>${METHOD[c.ds] || ''}<br><span>Fields: <code>${Object.keys(D[c.ds].rows?.[0] || {}).concat(D[c.ds].columns || []).join(', ')}</code></span></div></article>`;
  }).join('')}</div></section>`).join('');

// ---------- charts ----------
const isTime = x => x in xFmt;
const valOf = p => Array.isArray(p.value) ? p.value[1] : p.value;
const axisStyle = () => ({ axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: css('--muted'), fontFamily: 'PopdexSans', fontSize: 12, hideOverlap: true }, splitLine: { lineStyle: { color: css('--grid') } } });
const tip = (c, head) => ({
  trigger: 'axis', axisPointer: { type: c.kind === 'hbar' || c.kind === 'cbar' ? 'shadow' : 'line', lineStyle: { color: css('--muted') }, shadowStyle: { color: css('--grid'), opacity: .6 } },
  backgroundColor: css('--card'), borderColor: css('--line'), textStyle: { color: css('--ink'), fontFamily: 'PopdexSans', fontSize: 13 }, confine: true,
  formatter: ps => { ps = [].concat(ps).filter(p => valOf(p) != null); if (!ps.length) return '';
    return `<b>${esc(head(ps[0]))}</b><br>` + ps.map(p => `${p.marker}${esc(p.seriesName)}<b style="float:right;margin-left:18px">${(c.y[p.seriesIndex]?.[3] || c.fmt)(valOf(p))}</b>`).join('<br>'); },
});
const legend = c => c.y.length > 1 ? { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: css('--ink'), fontFamily: 'PopdexSans', fontSize: 13 } } : undefined;
const colour = (c, i) => css(c.y[i][2] || '--c1');
const signColour = p => valOf(p) >= 0 ? css('--up') : css('--dn');
const yAxisFor = (f, extra = {}) => ({ type: 'value', ...axisStyle(), axisLabel: { ...axisStyle().axisLabel, formatter: f === usd ? usdAxis : f }, ...extra });

function option(c, rows) {
  const base = { animationDuration: 700, animationEasing: 'cubicOut', animationDurationUpdate: 300, useUTC: true, legend: legend(c), textStyle: { fontFamily: 'PopdexSans' } };
  const top = c.y.length > 1 ? 36 : 10;
  if (c.kind === 'hbar') {
    return { ...base, grid: { left: 4, right: c.sign ? 24 : 64, top, bottom: 4, containLabel: true }, tooltip: tip(c, p => p.name),
      xAxis: yAxisFor(c.ax || c.fmt), yAxis: { type: 'category', inverse: true, data: rows.map(r => sym(r[c.x])), ...axisStyle(), splitLine: { show: false }, axisLabel: { ...axisStyle().axisLabel, color: css('--ink'), interval: 0 } },
      series: c.y.map(([k, l], i) => ({ name: l, type: 'bar', data: rows.map(r => r[k]), barMaxWidth: 16, itemStyle: { color: c.sign ? signColour : colour(c, i), borderRadius: 3 },
        label: c.sign ? undefined : { show: true, position: 'right', color: css('--muted'), fontFamily: 'PopdexSans', fontSize: 12, formatter: p => c.fmt(p.value) } })) };
  }
  if (c.kind === 'cbar' || c.kind === 'stack1') {
    const horiz = c.kind === 'stack1', cat = { type: 'category', data: rows.map(r => c.xl ? c.xl(r[c.x]) : r[c.x]), ...axisStyle(), splitLine: { show: false } };
    return { ...base, grid: { left: 12, right: 24, top, bottom: 4, containLabel: true }, tooltip: tip(c, p => p.name),
      xAxis: horiz ? yAxisFor(c.fmt) : cat, yAxis: horiz ? { ...cat, axisLabel: { show: false } } : yAxisFor(c.fmt),
      series: c.y.map(([k, l], i) => ({ name: l, type: 'bar', stack: horiz ? 's' : undefined, data: rows.map(r => r[k]), barMaxWidth: horiz ? 90 : 28,
        itemStyle: { color: colour(c, i), borderColor: css('--card'), borderWidth: horiz ? 2 : 0, borderRadius: horiz ? 0 : [3, 3, 0, 0] },
        label: horiz ? { show: true, color: '#fff', fontFamily: 'PopdexSans', fontWeight: 700, formatter: p => p.value / c.y.reduce((a, [k]) => a + rows[0][k], 0) > .1 ? c.fmt(p.value) : '' } : undefined })) };
  }
  const head = p => xFmt[c.x](p.value[0]);
  const xAx = (gi = 0, show = true) => ({ type: 'time', gridIndex: gi, minInterval: c.x === 'day' ? 864e5 : undefined, ...axisStyle(), splitLine: { show: false }, axisLabel: { ...axisStyle().axisLabel, show } });
  const series = (k, l, i, type, extra = {}) => {
    const s = { name: l, type, data: rows.map(r => [Date.parse(r[c.x]), r[k]]), ...extra };
    if (type === 'bar') Object.assign(s, { stack: c.stack ? 's' : undefined, barMaxWidth: 18, itemStyle: { color: c.sign ? signColour : colour(c, i), borderRadius: c.stack ? 0 : 2 } });
    else Object.assign(s, { showSymbol: !!c.dots || rows.length < 3, symbolSize: 8, step: c.kind === 'step' ? 'end' : undefined, lineStyle: { width: 2, color: colour(c, i) }, itemStyle: { color: colour(c, i) },
      areaStyle: c.kind === 'area' ? { color: colour(c, i), opacity: .12 } : undefined });
    return s;
  };
  if (c.kind === 'panels') {
    return { ...base, axisPointer: { link: [{ xAxisIndex: 'all' }] }, tooltip: tip(c, head),
      grid: [{ left: 8, right: 16, top: 40, height: '42%', containLabel: true }, { left: 8, right: 16, bottom: 4, height: '32%', containLabel: true }],
      xAxis: [xAx(0, false), xAx(1)], yAxis: c.y.map((y, i) => yAxisFor(y[3] === undefined ? c.fmt : (y[3] === usd ? usd : y[3]), { gridIndex: i, scale: y[4] === 'line', splitNumber: 3 })),
      series: c.y.map(([k, l, , , t], i) => series(k, l, i, t, { xAxisIndex: i, yAxisIndex: i })) };
  }
  const type = c.kind === 'bar' ? 'bar' : 'line';
  return { ...base, grid: { left: 8, right: 16, top, bottom: 4, containLabel: true }, tooltip: tip(c, head), xAxis: xAx(),
    yAxis: yAxisFor(c.fmt, { scale: c.scale ?? (type === 'line' && c.kind !== 'area' && c.kind !== 'step' && !/cumulative|fees/i.test(c.t)) }),
    series: c.y.map(([k, l, , , t], i) => series(k, l, i, c.kind === 'mix' ? t : type)) };
}

// ---------- tables ----------
function table(el, cols, rows, st, q = '') {
  const shown = rows.filter(r => !q || String(r[cols[0][0]]).toLowerCase().includes(q.toLowerCase()));
  if (st.k) shown.sort((a, b) => (a[st.k] > b[st.k] ? 1 : a[st.k] < b[st.k] ? -1 : 0) * st.dir);
  el.innerHTML = `<table><thead><tr>${cols.map(([k, l], i) => `<th data-k="${k}" class="${i ? 'n' : ''}">${l}${st.k === k ? `<i class="car ${st.dir < 0 ? 'd' : 'u'}"></i>` : ''}</th>`).join('')}</tr></thead>
    <tbody>${shown.map(r => `<tr>${cols.map(([k, , f = v => v, cl], i) => `<td class="${i ? 'n' : 'b'} ${cl && r[k] != null ? cl(r[k]) : ''}">${r[k] == null ? '' : esc(f(r[k]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  el.querySelectorAll('th').forEach(th => th.onclick = () => { st.dir = st.k === th.dataset.k ? -st.dir : -1; st.k = th.dataset.k; table(el, cols, rows, st, q); });
}

const download = (name, body, type) => Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([body], { type })), download: name }).click();
const toCsv = rows => { const cols = Object.keys(rows[0] || {}); return [cols.join(','), ...rows.map(r => cols.map(c => JSON.stringify(r[c] ?? '')).join(','))].join('\n'); };

// ---------- wire every card ----------
const drawn = new Set();
const markets = new Map(D['Markets'].rows.map(r => [r.symbol, r]));
const flash = (a, t) => { const o = a.textContent; a.textContent = t; setTimeout(() => a.textContent = o, 1400); };

function compare(c, card) {   // dynamic series: picked markets, volume or price indexed to 100
  const picks = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']; let metric = 'volume';
  const bySym = D['Market daily'].bySymbol;
  const list = [...markets.keys()].filter(s => bySym[s]?.length);
  const dd = card.querySelector('[data-pick]'), lbl = dd.querySelector('.ddb span'), q = dd.querySelector('input'), ul = dd.querySelector('.ddl');
  const drawList = () => {
    lbl.textContent = picks.map(sym).join(', ') || 'Pick markets';
    ul.innerHTML = list.filter(s => s.toLowerCase().includes(q.value.toLowerCase())).map(s => `<div class="ddi${picks.includes(s) ? ' on' : ''}${!picks.includes(s) && picks.length >= 4 ? ' off' : ''}" data-s="${esc(s)}"><i></i><b>${esc(sym(s))}</b><span>${usd(markets.get(s).volume_24h_usd)}</span></div>`).join('');
  };
  dd.querySelector('.ddb').onclick = e => { e.stopPropagation(); dd.classList.toggle('open'); if (dd.classList.contains('open')) q.focus(); };
  dd.querySelector('.ddp').onclick = e => e.stopPropagation();
  document.addEventListener('click', () => dd.classList.remove('open'));
  q.oninput = drawList;
  ul.onclick = e => { const it = e.target.closest('.ddi'); if (!it || it.classList.contains('off')) return; const s = it.dataset.s, i = picks.indexOf(s);
    if (i >= 0) { if (picks.length > 1) picks.splice(i, 1); } else picks.push(s); drawList(); c.draw(); };
  card.querySelector('[data-metric]').onclick = e => { const b = e.target.closest('button'); if (!b) return; metric = b.dataset.m;
    b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); c.draw(); };
  c.dyn = () => {
    const fixed = { BTCUSDT: '--c2', ETHUSDT: '--c1', SOLUSDT: '--c3' }, free = ['--c1', '--c2', '--c3', '--c4'].filter(v => !picks.some(p => fixed[p] === v));
    c.y = picks.map(s => [s, sym(s), fixed[s] || free.shift()]); c.fmt = metric === 'volume' ? usd : dp(1); c.scale = metric === 'index';
    const m = new Map();
    for (const s of picks) for (const [t, close, vol] of bySym[s] || []) (m.get(t) || m.set(t, { day: new Date(t).toISOString() }).get(t))[s] = metric === 'volume' ? vol : close;
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  };
  c.post = rows => { if (metric !== 'index') return rows; const base = {};
    return rows.map(r => { const o = { day: r.day }; for (const s of picks) if (r[s] != null) o[s] = r[s] / (base[s] ??= r[s]) * 100; return o; }); };
  c.after = () => card.querySelector('.cmp').innerHTML = picks.map((s, i) => { const r = markets.get(s);
    return `<div><div class="l"><i style="background:var(${c.y[i][2]})"></i>${esc(sym(s))}</div><b>$${price(r.last_price)}</b><span class="${r.change_24h >= 0 ? 'up' : 'dn'}">${spct(2)(r.change_24h * 100)}</span>
      <dl><dt>24h volume</dt><dd>${usd(r.volume_24h_usd)}</dd><dt>Open interest</dt><dd>${usd(r.oi_usd)}</dd><dt>Funding</dt><dd>${(r.funding_rate * 1e4).toFixed(3)} bps/h</dd></dl></div>`; }).join('');
  drawList();
}

S.flatMap(s => s.cards).forEach(c => {
  const card = $(slug(c.t)), el = card.querySelector('.chart'), tv = card.querySelector('.tv'), d = D[c.ds];
  if (c.compare) compare(c, card);
  const src = () => c.dyn ? c.dyn() : c.rows ? c.rows(d.rows) : d.rows;
  c.win = { days: c.range ? 90 : 0, from: null, to: null };   // daily charts open on 90 days
  const rows = () => { const all = src(); if (!isTime(c.x) || !all.length) return all; const w = c.win, t = r => Date.parse(r[c.x]);
    if (w.from != null || w.to != null) return all.filter(r => (w.from == null || t(r) >= w.from) && (w.to == null || t(r) < w.to + 864e5));
    if (!w.days) return all; const end = t(all.at(-1)); return all.filter(r => t(r) > end - w.days * 864e5); };
  const view = () => c.post ? c.post(rows()) : rows();
  const cols = () => c.cols || [[c.x, isTime(c.x) ? (c.x === 'day' ? 'Day' : 'Time') : 'Market', isTime(c.x) ? xFmt[c.x] : (c.xl || sym)], ...c.y.map(([k, l, , f]) => [k, l, f || c.fmt])];
  const st = {};
  const tableRows = () => c.tableRows ? c.tableRows(d.rows) : isTime(c.x) ? [...view()].reverse() : src();
  const drawTable = () => table(tv, cols(), tableRows(), st, card.querySelector('[data-q]')?.value);
  c.opt = () => option(c, c.pick ? c.pick(view()) : view());
  c.draw = () => { if (el) { const o = c.opt(); if (c.once) o.animationDuration = 300; c.once = 1; (echarts.getInstanceByDom(el) || echarts.init(el, null, { renderer: 'svg' })).setOption(o, true); } drawTable(); c.after?.(); };   // draw-in once, quick redraws after
  c.pills = days => card.querySelectorAll('[data-r] button').forEach(x => x.classList.toggle('on', days != null && +x.dataset.d === days));
  if (el) new ResizeObserver(() => echarts.getInstanceByDom(el)?.resize()).observe(el);
  card.querySelector('[data-v]')?.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
    b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); card.classList.toggle('t', b.textContent === 'Table'); });
  card.querySelector('[data-r]')?.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
    c.win = { days: +b.dataset.d, from: null, to: null }; c.pills(+b.dataset.d); c.draw(); });
  card.querySelector('[data-q]')?.addEventListener('input', drawTable);
  const rowsForFile = () => d.rows || view();
  card.querySelector('[data-csv]').onclick = () => download(`popdex-${slug(c.t)}.csv`, toCsv(rowsForFile()), 'text/csv');
  card.querySelector('[data-json]').onclick = () => download(`popdex-${slug(c.t)}.json`, JSON.stringify(d.rows ? d : { asOf: d.asOf, source: d.source, rows: view() }, null, 1), 'application/json');
  card.querySelector('[data-m]').onclick = () => { const m = card.querySelector('.method'); m.hidden = !m.hidden; };
  card.querySelector('[data-link]').onclick = e => { const u = location.origin + location.pathname + '#' + card.id;
    navigator.clipboard.writeText(u).then(() => flash(e.target, 'Copied'), () => { location.hash = card.id; }); };
  card.querySelector('[data-png]')?.addEventListener('click', () => png(c, card));
  card._c = c;
});

// PNG for posts: a 1200 x 675 canvas copy of the chart with its title, source and time.
function png(c, card) {
  const box = Object.assign(document.createElement('div'), { style: 'position:fixed;left:-9999px;top:0;width:1200px;height:675px' });
  document.body.append(box);
  const ch = echarts.init(box, null, { renderer: 'canvas', devicePixelRatio: 2 }), o = c.opt(), shift = 78;
  for (const g of [].concat(o.grid)) if (g.top != null) g.top = (typeof g.top === 'number' ? g.top : 0) + shift;
  if (!Array.isArray(o.grid)) o.grid.bottom = 40; else o.grid[1].bottom = 40;
  if (o.legend) o.legend = { ...o.legend, top: 64, left: 24 };
  o.grid = [].concat(o.grid).map(g => ({ ...g, left: 24, right: 32 })); if (o.grid.length === 1) o.grid = o.grid[0];
  o.animation = false;
  o.title = { text: c.t, left: 24, top: 18, textStyle: { color: css('--ink'), fontFamily: 'PopdexSans', fontSize: 26, fontWeight: 800 } };
  o.graphic = [{ type: 'text', right: 32, bottom: 12, style: { text: `PopDEX Analytics · ${[].concat(D[c.ds].source)[0].replace(/\s*\(.*\)$/, '')} · ${utc(D[c.ds].asOf)}`, fill: css('--muted'), font: '13px PopdexSans' } }];
  ch.setOption(o);
  const url = ch.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: css('--card') });
  ch.dispose(); box.remove();
  Object.assign(document.createElement('a'), { href: url, download: `popdex-${slug(c.t)}.png` }).click();
}

// Global date range: every daily card on the site at once; a card's own pills still override it. One control per section, kept in sync.
const dayCards = S.flatMap(s => s.cards).filter(c => c.range);
const applyRange = win => { dayCards.forEach(c => { c.win = { ...win }; c.pills(win.from == null && win.to == null ? win.days : null); }); drawn.forEach(el => el._c.range && el._c.draw()); };
const all = q => [...document.querySelectorAll(q)];
const day0 = D['Protocol history'].rows[0].day.slice(0, 10), day1 = D['Protocol history'].rows.at(-1).day.slice(0, 10);
all('[data-gf],[data-gt]').forEach(i => { i.min = day0; i.max = day1; });
all('[data-g]').forEach(g => g.onclick = e => { const b = e.target.closest('button'); if (!b) return;
  all('[data-g] button').forEach(x => x.classList.toggle('on', x.dataset.d === b.dataset.d)); all('[data-gf],[data-gt]').forEach(i => i.value = '');
  applyRange({ days: +b.dataset.d, from: null, to: null }); });
all('[data-gf],[data-gt]').forEach(i => i.onchange = () => {
  const k = i.matches('[data-gf]') ? '[data-gf]' : '[data-gt]'; all(k).forEach(x => x.value = i.value); all('[data-g] button').forEach(x => x.classList.remove('on'));
  const f = document.querySelector('[data-gf]').value, t = document.querySelector('[data-gt]').value;
  applyRange({ days: 0, from: f ? Date.parse(f) : null, to: t ? Date.parse(t) : null }); });

// Draw a card only when its view is open and it comes near the screen.
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && !drawn.has(e.target)) { drawn.add(e.target); e.target._c.draw(); } }), { rootMargin: '600px' });
document.querySelectorAll('#sections .card').forEach(c => io.observe(c));   // board cards only; overview and Peers draw themselves

// ---------- overview ----------
const R = k => D[k].rows, one = k => D[k].rows[0];
const hist = R('Protocol history'), done = hist.slice(0, -1), fl = R('Fees and liquidations').slice(0, -1), acc = R('Bridge depositors');
const sum = (a, k) => a.reduce((s, r) => s + (r[k] || 0), 0);
const vs = (a, k, n) => { const cur = sum(a.slice(-n), k), prev = sum(a.slice(-2 * n, -n), k); return prev ? (cur / prev - 1) * 100 : null; };
const ser = (rows, k, name, c = '--pop', x = 'day') => ({ name, c, data: rows.map(r => [Date.parse(r[x]), r[k]]) });
const cum = k => { let s = 0; return hist.map(r => [Date.parse(r.day), s += r[k] || 0]); };
const chgHtml = (v, unit = '%') => v == null ? '' : `<span class="chg ${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : ''}${unit === '%' ? v.toFixed(1) + '%' : int(v)}</span> `;
// ---------- ratios right now ----------
$('ratios').outerHTML = band([['24h volume / open interest', 'Ratios now', 'volume_to_oi', xr, 'how fast positions turn over'], ['Open interest / exchange TVL', 'Ratios now', 'oi_to_tvl', xr, 'leverage on deposited USDT'],
  ['Vault AUM / open interest', 'Ratios now', 'vault_to_oi', xr, 'vault capital per $ of OI'], ['Insurance / open interest', 'Ratios now', 'insurance_vs_oi_pct', pct(1), 'insurance fund cover']], 1);

// ---------- signals: today's reading and where it sits in its own history ----------
const DRr = D['Daily ratios'].rows, FEr = D['Daily ratios'].fees, MCr = D['Market concentration'].rows;
const lastOf = (rows, k) => [...rows].reverse().find(r => r[k] != null)?.[k];
const histOf = (rows, k, n = 90) => rows.filter(r => r[k] != null).slice(-n).map(r => r[k]);
const liqStress = FEr.map((r, i) => i < 30 ? null : r.liquidation_volume / mean(FEr.slice(i - 30, i).map(x => x.liquidation_volume))).filter(v => v != null);
const SIG = [
  { l: 'Volume momentum', what: '7-day average daily volume / 30-day average', v: lastOf(DRr, 'momentum'), f: xr, h: histOf(DRr, 'momentum') },
  { l: 'Liquidation stress', what: "Last full day's liquidations / the 30-day average", v: liqStress.at(-1), f: xr, h: liqStress.slice(-90) },
  { l: 'Fee level', what: 'Take rate: fees / volume, 7-day rolling', v: lastOf(DRr, 'take_rate_7d_bps'), f: bps, h: histOf(DRr, 'take_rate_7d_bps') },
  { l: 'Market concentration', what: 'Share of volume in the 5 largest markets, 7-day rolling', v: lastOf(MCr, 'top5_share_7d'), f: pct(1), h: histOf(MCr, 'top5_share_7d') },
  { l: 'BTC funding', what: 'BTC funding rate, latest hour', v: D['BTC funding'].rows.at(-1)?.funding_bps, f: v => v.toFixed(3) + ' bps/h', h: D['BTC funding'].rows.map(r => r.funding_bps), unit: 'hours' },
  { l: 'Leverage', what: 'Open interest / exchange TVL', v: D['Ratios now'].rows[0].oi_to_tvl, f: xr, h: [], none: 'No history yet. PopDEX publishes no open interest history; this site records it daily, so this fills in over time.' },
];
const pctile = (h, v) => Math.round(h.filter(x => x < v).length / h.length * 100);
const svgLine = (vals, w = 240, h = 44) => { const v = vals.filter(x => x != null); if (v.length < 2) return ''; const lo = Math.min(...v), hi = Math.max(...v), s = hi - lo || 1;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${v.map((x, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - 3 - (x - lo) / s * (h - 6)).toFixed(1)}`).join(' ')}"/></svg>`; };
const svgBars = (vals, w = 600, h = 30) => { const v = vals.map(x => x ?? 0); if (v.length < 2) return ''; const lo = Math.min(0, ...v), hi = Math.max(0, ...v), s = hi - lo || 1, bw = w / v.length, y0 = h - (0 - lo) / s * h;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${v.map((x, i) => { const y = h - (x - lo) / s * h; return `<rect class="${x < 0 ? 'neg' : ''}" x="${(i * bw + bw * .15).toFixed(1)}" width="${(bw * .7).toFixed(1)}" y="${Math.min(y, y0).toFixed(1)}" height="${Math.max(.5, Math.abs(y0 - y)).toFixed(1)}"/>`; }).join('')}</svg>`; };
// One row per signal: every day of its history is a faint tick placed by value, today is the purple bar. Log scale for ratios when all values are positive.
$('signals').innerHTML = SIG.map(s => { const p = s.h.length > 9 && s.v != null ? pctile(s.h, s.v) : null;
  const head = `<div class="sg-n"><b>${s.l}</b><span>${s.what}</span></div><div class="sg-v">${s.v == null ? 'n/a' : numHtml(s.v, s.f)}</div>`;
  if (p == null) return `<div class="sg">${head}<div class="none">${s.none || 'Not enough history yet.'}</div></div>`;
  const all = [...s.h, s.v]; let lo = Math.min(...all), hi = Math.max(...all), nLo = 0, nHi = 0; const lg = s.f === xr && lo > 0;
  const span = (a, b) => lg ? Math.log(b / a) : b - a, srt = [...s.h].sort((a, b) => a - b), q = k => srt[Math.round(k * (srt.length - 1))];
  // A few extreme days (liquidation stress once hit 224x) would squeeze the rest into a sliver: when the middle 90% spans
  // under half the width, the scale covers that middle 90% and the outliers sit on the edge, counted in the end labels.
  const tlo = Math.min(q(.05), s.v), thi = Math.max(q(.95), s.v);
  if (thi > tlo && span(tlo, thi) < span(lo, hi) / 2) { nLo = s.h.filter(v => v < tlo).length; nHi = s.h.filter(v => v > thi).length; lo = tlo; hi = thi; }
  const x = v => Math.min(100, Math.max(0, (lg ? Math.log(v / lo) / Math.log(hi / lo || 2) : (v - lo) / (hi - lo || 1)) * 100)).toFixed(2);
  const unit = s.unit || 'days', end = (n, sign, v) => n ? `${sign} ${s.f(v)} <em>(${n} ${n === 1 ? unit.slice(0, -1) : unit})</em>` : s.f(v);
  return `<div class="sg">${head}<div class="sg-s"><div class="dist">${s.h.map(v => `<i style="left:${x(v)}%"></i>`).join('')}<b style="left:${x(s.v)}%" title="Now: ${s.f(s.v)}"></b></div>
    <div class="ends"><span>${end(nLo, '≤', lo)}</span><span>${lg ? 'log scale' : ''}</span><span>${end(nHi, '≥', hi)}</span></div></div>
    <div class="sg-p">Higher than <b>${p}%</b> of the last ${s.h.length} ${s.unit || 'days'}</div></div>`; }).join('');

// ---------- key metrics: last 7 and 30 complete days against the period before (Token Terminal style) ----------
const HIr = doneRows('Protocol history'), BDr = doneRows('Bridge depositors');
// [group, label, format, kind, rows, numerator, denominator, scale, anchor]
const KM = [
  ['Activity', 'Volume', usd, 'sum', HIr, r => r.total_volume],
  ['Activity', 'BTC share of volume', pct(1), 'ratio', HIr, r => r.btc, r => r.total_volume, 100],
  ['Activity', 'Top 5 markets, share of volume', pct(1), 'ratio', MCr, r => r.volume * r.top5_share_pct / 100, r => r.volume, 100],
  ['Economics', 'Fees', usd, 'sum', FEr, r => r.fees],
  ['Economics', 'Rebates paid', usd, 'sum', FEr, r => r.rebates_abs],
  ['Economics', 'Net fee revenue', usd, 'sum', FEr, r => r.net_fee_revenue],
  ['Economics', 'Take rate (fees / volume)', bps, 'ratio', FEr, r => r.fees, r => r.volume, 1e4],
  ['Economics', 'Net take rate', bps, 'ratio', FEr, r => r.net_fee_revenue, r => r.volume, 1e4],
  ['Economics', 'Rebates / fees', pct(1), 'ratio', FEr, r => r.rebates_abs, r => r.fees, 100],
  ['Risk', 'Liquidated', usd, 'sum', FEr, r => r.liquidation_volume],
  ['Risk', 'Liquidated / volume', bps, 'ratio', FEr, r => r.liquidation_volume, r => r.volume, 1e4],
  ['Users', 'New depositor accounts', int, 'sum', BDr, r => r.new_accounts],
  ['Vault', 'Net LP flows', usd, 'sum', D['LP flows'].rows, r => r.net_usdt, null, 1, BDr.length ? T(BDr.at(-1)) : null],
  ['Vault', 'Vault NAV return', spct(2), 'return', D['Vault NAV'].rows, r => r.nav_per_share],
];
const kmCalc = ([, , , kind, rows, num, den, k = 1, anchor], n, off = 0) => {
  if (!rows.length) return null;
  const end = (anchor ?? T(rows.at(-1))) - off * 864e5, start = end - n * 864e5;
  if (T(rows[0]) > start + 864e5) return null;                                    // not a full window of history
  if (kind === 'return') { const at = t => [...rows].reverse().find(r => T(r) <= t); const a = at(start), b = at(end); return a && b ? (num(b) / num(a) - 1) * 100 : null; }
  const w = rows.filter(r => T(r) <= end && T(r) > start), s = sumBy(w, num);
  return kind === 'sum' ? s : (sumBy(w, den) ? s / sumBy(w, den) * k : null);
};
// Green/red only where up is plainly good for the exchange. Shares, rebates and liquidations are shown in plain ink.
const KM_NEUTRAL = new Set(['BTC share of volume', 'Top 5 markets, share of volume', 'Rebates paid', 'Rebates / fees', 'Liquidated', 'Liquidated / volume']);
const kmChg = (m, a, b) => {
  if (a == null || b == null) return '<td class="n mute">n/a</td>';
  const tone = up => KM_NEUTRAL.has(m[1]) ? '' : up ? 'up' : 'dn';
  // A % change off a tiny or negative base (net LP flows) says nothing, so those show the change in the metric's own unit.
  if (m[3] === 'sum') { const p = (a / b - 1) * 100, d = a - b; return b > 0 && a >= 0 && Math.abs(p) <= 999 ? `<td class="n ${tone(p >= 0)}">${spct(1)(p)}</td>`
    : `<td class="n ${tone(d >= 0)}" title="Change in ${m[2] === int ? 'count' : 'dollars'}: the prior 30 days were ${m[2](b)}">${d >= 0 ? '+' : '-'}${m[2](Math.abs(d))}</td>`; }
  const d = +(a - b).toFixed(2), unit = m[2] === bps ? ' bps' : ' pts';
  return `<td class="n ${tone(d >= 0)}">${d >= 0 ? '+' : ''}${d.toFixed(2)}${unit}</td>`;
};
const kmTrend = m => { const out = []; for (let i = 89; i >= 0; i--) out.push(m[3] === 'sum' ? kmCalc(m, 1, i) : kmCalc(m, 7, i)); return out; };
let lastGroup = '';
// 7-day numbers live in "This week" above, so this table carries 30 days, since launch and the 90-day trend.
const launchT = T(HIr[0]), kmEnd = m => m[8] ?? T(m[4].at(-1));
const kmAll = m => !m[4].length || T(m[4][0]) > launchT + 2 * 864e5 ? null : kmCalc(m, Math.round((kmEnd(m) - T(m[4][0])) / 864e5) + 1);   // n/a when the source starts after launch
$('km').innerHTML = `<table><thead><tr><th>Metric</th><th class="n">Last 30d</th><th class="n">vs prior 30d</th><th class="n">Since launch</th><th class="tr">Last 90 days</th></tr></thead><tbody>${KM.map(m => {
  const g = m[0] !== lastGroup ? `<tr class="grp"><td colspan="5">${(lastGroup = m[0])}</td></tr>` : '';
  const a30 = kmCalc(m, 30), b30 = kmCalc(m, 30, 30), all = kmAll(m), fm = v => v == null ? '<span class="mute">n/a</span>' : m[2](v);
  return `${g}<tr><td>${m[1]}</td><td class="n b">${fm(a30)}</td>${kmChg(m, a30, b30)}<td class="n b">${fm(all)}</td><td class="spark" title="${m[3] === 'sum' ? 'Daily' : '7-day rolling'}, last 90 days">${m[3] === 'sum' ? svgBars(kmTrend(m)) : svgLine(kmTrend(m), 600, 30)}</td></tr>`;
}).join('')}</tbody></table>`;

// Headline, numbers strip, story charts, peers and this week. Every number and every pin is computed from data.json.
const ms0 = one('Market summary'), dshort = t => dayF(t).replace(/ \d{4}$/, '');
$('headline').innerHTML = `<em>${numHtml(ms0.volume_24h_usd, usd)}</em> traded on PopDEX in the last 24 hours. ${ms0.btc_volume_share_pct.toFixed(1)}% of it was BTC.`;
$('headsub').textContent = `${ms0.markets} markets live · open interest ${usd(ms0.oi_usd)} · funding ${ms0.avg_funding_apr_pct.toFixed(1)}% APR, OI-weighted`;
$('strip').innerHTML = band([['All-time volume', 'Protocol history', 'cumulative_volume', usd, 'since 3 Jul', -1], ['Fees paid', 'Fee totals', 'fees_alltime', usd, 'all time'],
  ['Net fee revenue', 'Fee totals', 'net_fee_revenue_alltime', usd, 'fees minus rebates, all time'], ['Exchange TVL', 'Bridge custody', 'tvl_usd', usd, 'USDT in the two bridges'],
  ['Depositor accounts', 'Bridge depositors', 'accounts_total', int, 'wallets that bridged USDT in', -1]]);

// events found in the data
const EV = (() => {
  const m100 = hist.find(r => r.live_markets >= 100), peak = done.reduce((a, r) => r.total_volume > a.total_volume ? r : a, done[0]);
  const all = R('Fees and liquidations'), low = all.reduce((a, r) => r.cumulative_net_fee_revenue < a.cumulative_net_fee_revenue ? r : a, all[0]);
  const pos = all.find(r => T(r) > T(low) && r.cumulative_net_fee_revenue > 0);
  const rate = r => r.fees / r.volume * 1e4, i = FEr.findIndex((r, k) => k > 0 && rate(r) > 1 && FEr.slice(0, k).every(p => rate(p) < 1));
  return { m100, peak, low, pos, sw: FEr[i], swRate: i > 0 && FEr[i + 1] ? [rate(FEr[i - 1]), rate(FEr[i + 1])] : null };
})();
$('sv-v').innerHTML = numHtml(done.at(-1).total_volume, usd);
$('sv-say').textContent = `Last full day, ${dshort(T(done.at(-1)))}. Peak day ${dshort(T(EV.peak))} at ${usd(EV.peak.total_volume)}.` + (EV.m100 ? ` 100 markets live since ${dshort(T(EV.m100))}.` : '');
const netNow = R('Fees and liquidations').at(-1).cumulative_net_fee_revenue;
$('sn-v').innerHTML = numHtml(netNow, usd);
$('sn-say').textContent = (EV.sw && EV.swRate ? `Fees went from ${EV.swRate[0].toFixed(2)} to ${EV.swRate[1].toFixed(2)} bps of volume in the day from ${dshort(T(EV.sw))} 16:00 UTC. ` : '')
  + `Low ${usd(EV.low.cumulative_net_fee_revenue)} on ${dshort(T(EV.low))}` + (EV.pos ? `, positive since ${dshort(T(EV.pos))}.` : '.');

const pinLine = (t, text, end) => ({ xAxis: t, label: { formatter: text, align: end ? 'right' : 'center', offset: end ? [6, 0] : [0, 0] } });
const storyBase = (c, f) => ({ animationDuration: 700, animationEasing: 'cubicOut', useUTC: true, textStyle: { fontFamily: 'PopdexSans' },
  grid: { left: 8, right: 16, top: 30, bottom: 4, containLabel: true }, tooltip: tip(c, p => dayF(p.value[0])),
  xAxis: { type: 'time', minInterval: 864e5, ...axisStyle(), splitLine: { show: false } }, yAxis: yAxisFor(f) });
const markStyle = () => ({ symbol: 'none', silent: true, lineStyle: { color: css('--muted'), type: [4, 4], width: 1 },
  label: { position: 'end', color: css('--ink'), fontFamily: 'PopdexSans', fontSize: 12, fontWeight: 500 } });
const t1 = T(done.at(-1)), nearEnd = t => t > t1 - 25 * 864e5;
const volOpt = () => {
  const ser = [['btc', 'BTC', '--c2'], ['eth', 'ETH', '--c1'], ['sol', 'SOL', '--c3'], ['other', 'Other markets', '--other']].map(([k, n, c]) =>
    ({ name: n, type: 'bar', stack: 'v', barMaxWidth: 10, data: done.map(r => [T(r), r[k]]), itemStyle: { color: css(c) } }));
  if (EV.m100) ser[0].markLine = { ...markStyle(), data: [pinLine(T(EV.m100), '100 markets', nearEnd(T(EV.m100)))] };
  const c = { y: ser.map(s => [0, s.name]), fmt: usd, kind: 'bar' };
  return { ...storyBase(c, usd), legend: legend(c), series: ser };
};
const netOpt = () => {
  const rows = R('Fees and liquidations'), c = { y: [[0, 'Net fee revenue, cumulative']], fmt: usd, kind: 'line' };
  const pt = (r, text, pos) => ({ coord: [T(r), r.cumulative_net_fee_revenue], value: text, label: { position: pos } });
  return { ...storyBase(c, usd), series: [{ name: 'Net fee revenue, cumulative', type: 'line', showSymbol: false, data: rows.map(r => [T(r), r.cumulative_net_fee_revenue]),
    lineStyle: { width: 2.5, color: css('--pop') }, itemStyle: { color: css('--pop') }, areaStyle: { color: css('--pop'), opacity: .08 },
    markLine: { ...markStyle(), data: [EV.sw && pinLine(T(EV.sw), 'Fee rates change'), { yAxis: 0, label: { show: false }, lineStyle: { type: 'solid', color: css('--line') } }].filter(Boolean) },
    markPoint: { symbol: 'circle', symbolSize: 10, itemStyle: { color: css('--pop'), borderColor: css('--card'), borderWidth: 2 },
      label: { formatter: p => p.value, color: css('--ink'), fontFamily: 'PopdexSans', fontSize: 12, fontWeight: 700, distance: 8 },
      data: [pt(EV.low, `Low ${usd(EV.low.cumulative_net_fee_revenue)}`, 'right'), EV.pos && pt(EV.pos, `Positive ${dshort(T(EV.pos))}`, 'left')].filter(Boolean) } }] };
};
const story = [[$('sv-chart'), volOpt], [$('sn-chart'), netOpt]].map(([el, f]) => { const ch = echarts.init(el, null, { renderer: 'svg' }); new ResizeObserver(() => ch.resize()).observe(el); return [ch, f]; });
const drawStory = () => story.forEach(([ch, f]) => ch.setOption(f(), true));

// peers: one closed UTC day on every exchange (exact fees / volume), dot plots, and the last 30 UTC days
const PD = (D['Peer daily']?.rows || []), PS = new Map((D['Peers']?.rows || []).map(r => [r.exchange, r]));
const pdDays = [...new Set(PD.filter(r => r.exchange === 'PopDEX' && r.volume_usd && r.fees_usd).map(r => r.day))].sort();
const pDay = pdDays.at(-1), fx = v => v.toFixed(1) + 'x', bp2 = v => v.toFixed(2) + ' bps';
// Lighter publishes no UTC-day volume: its rolling 24h total recorded on the first run of the next UTC day stands in, marked "≈"
const nextDay = pDay && new Date(Date.parse(pDay) + 864e5).toISOString();
const stand = n => (D['Peer history']?.rows || []).find(r => r.day === nextDay && r.exchange === n);
const PR = pDay ? PD.filter(r => r.day === pDay).map(r => {
  const sn = stand(r.exchange);
  if (r.volume_usd || !sn?.volume_24h_usd) return r;
  const v = sn.volume_24h_usd;
  return { ...r, volume_usd: v, volume_to_oi: r.oi_usd ? v / r.oi_usd : null, take_rate_bps: r.fees_usd ? r.fees_usd / v * 1e4 : null, approx: 1, approxAt: sn.at };
}) : [];
const PCOL = [['volume_usd', 'Volume', usd], ['oi_usd', 'Open interest', usd], ['volume_to_oi', 'Volume / OI', fx], ['fees_usd', 'Fees', usd], ['take_rate_bps', 'Fees / volume', bp2]];
const peerTable = rows => {
  const mx = Object.fromEntries(PCOL.map(([k]) => [k, Math.max(...rows.map(r => r[k] || 0))]));
  const tip = (r, k) => r.approx && k !== 'oi_usd' && k !== 'fees_usd' ? ` class="ax" title="Lighter publishes only a rolling 24h volume: this one ends ${utc(r.approxAt)}"`
    : r.volume_hip3_usd && k === 'volume_to_oi' ? ' title="Core markets only: DefiLlama\'s Hyperliquid open interest leaves out HIP-3 markets"' : '';
  const cell = (r, [k, , f]) => r[k] == null ? '<td><div class="m"><span class="na">no data</span><i></i></div></td>'
    : `<td><div class="m"><span${tip(r, k)}>${f(r[k])}</span><i><b style="width:${Math.max(3, r[k] / mx[k] * 100).toFixed(1)}%"></b></i></div></td>`;
  return `<table><thead><tr><th>Exchange</th>${PCOL.map(([, l]) => `<th><div class="m"><span>${l}</span><i></i></div></th>`).join('')}</tr></thead><tbody>${
    [...rows].sort((a, b) => (b.volume_usd || 0) - (a.volume_usd || 0)).map(r => `<tr${r.exchange === 'PopDEX' ? ' class="me"' : ''}><td>${esc(r.exchange)}</td>${PCOL.map(c => cell(r, c)).join('')}</tr>`).join('')}</tbody></table>`;
};
const N = D['Peer daily']?.notes || {};
const lt = PR.find(r => r.approx);
const peerMethod = `Every number is for one UTC day, ${pDay ? dayF(Date.parse(pDay)) : ''}, so fees / volume compares the same 24 hours. Perps only on every exchange.
  <span>Volume: PopDEX hourly candles (0.1 to 0.2% above PopDEX's perps-metrics volume); Aster 1d klines (quote volume); edgeX DAY_1 klines; Hyperliquid ${esc(N.Hyperliquid || 'hourly candles')}, HIP-3 markets included; checked on 5 Dec 2026 against its exact rolling 24h total: within 0.4% on each of its 6 largest coins, 0.02% on BTC. Lighter ${esc(N.Lighter || '')}: its perps markets' rolling 24h total${lt ? `, recorded ${utc(lt.approxAt)},` : ''} is used, marked ≈.
  Open interest and fees: DefiLlama's perps-only series, re-read every run because DefiLlama revises the newest days; a DefiLlama zero is a gap and shows as no data. PopDEX fees: perps-metrics itself (DefiLlama's copy was 18% off on 29 Nov).
  Hyperliquid: DefiLlama's open interest leaves out HIP-3 markets, so its volume / OI uses core markets only; its fees include builder-code fees, order priority fees and stablecoin reserve yield, so its fees / volume reads high.</span>`;
const peerFt = (open) => `<span>Perps only · volume from each exchange's API · open interest and fees from DefiLlama · ${pDay ? dayF(Date.parse(pDay)) + ', UTC day' : ''}</span><span class="sp"></span><a data-pm>Method</a><a data-peer-csv>CSV</a>${open ? '<a href="#peers">Open Peers</a>' : ''}`;
const me = PR.find(r => r.exchange === 'PopDEX');
let drawDots, drawPeerCharts = () => {};
if (PR.filter(r => r.volume_usd && r.oi_usd).length >= 3 && me) {
  const turns = PR.filter(r => r.volume_to_oi).map(r => r.volume_to_oi), dl = dayF(Date.parse(pDay)).replace(/ \d{4}$/, '');
  $('peer-sub').textContent = `PopDEX against four perp DEXs on ${dl}, one UTC day. Volume / open interest: PopDEX ${fx(me.volume_to_oi)}, range ${fx(Math.min(...turns))} to ${fx(Math.max(...turns))}.`;
  $('peer-table').innerHTML = $('peer-table2').innerHTML = peerTable(PR);
  $('peer-ft').innerHTML = peerFt(1); $('peer-ft2').innerHTML = peerFt(0);
  document.querySelectorAll('.pt .method').forEach(m => m.innerHTML = peerMethod);
  document.addEventListener('click', e => {
    if (e.target.closest('[data-peer-csv]')) download('popdex-peers-daily.csv', toCsv(PD), 'text/csv');
    const m = e.target.closest('[data-pm]'); if (m) { const box = m.closest('.card').querySelector('.method'); box.hidden = !box.hidden; }
  });
  // dot plots, drawn at the real pixel width so labels stay 12.5 px on a phone
  const rank = k => { const s = PR.filter(r => r[k] != null).sort((a, b) => b[k] - a[k]); return `#${s.indexOf(me) + 1} of ${s.length}`; };
  const dotSvg = (k, f, log, W) => {
    const rs = PR.filter(r => r[k] != null).sort((a, b) => a[k] - b[k]), v = rs.map(r => r[k]), lo = Math.min(...v), hi = Math.max(...v);
    const sc = x => log ? (Math.log(x) - Math.log(lo)) / (Math.log(hi) - Math.log(lo) || 1) : (x - lo) / (hi - lo || 1);
    const last = { 30: -1e9, 82: -1e9, 12: -1e9, 100: -1e9 }, tw = s => s.length * 6.9, pad = 12;   // tw: label width at 12.5 px
    const g = rs.map(r => { const x = pad + sc(r[k]) * (W - 2 * pad), mine = r === me, txt = `${r.exchange} ${r.approx && k !== 'oi_usd' && k !== 'fees_usd' ? '≈' : ''}${f(r[k])}`, w = tw(txt);
      const lx = Math.min(Math.max(x, w / 2), W - w / 2), y = [30, 82, 12, 100].find(y => lx - w / 2 > last[y] + 10) ?? 100; last[y] = lx + w / 2;
      return `<circle cx="${x}" cy="56" r="${mine ? 8 : 6}" fill="${css(mine ? '--pop' : '--other')}"/><text x="${lx}" y="${y}" text-anchor="middle" font-size="12.5" font-family="PopdexSans" fill="${css(mine ? '--ink' : '--muted')}" font-weight="${mine ? 700 : 500}">${esc(txt)}</text>`; }).join('');
    const miss = PR.filter(r => r[k] == null).map(r => r.exchange);
    return `<svg width="${W}" height="108" viewBox="0 0 ${W} 108"><line x1="${pad}" x2="${W - pad}" y1="56" y2="56" stroke="${css('--line')}" stroke-width="2"/>${g}</svg>${miss.length ? `<div class="miss">${miss.join(', ')}: no data</div>` : ''}`;
  };
  const DOTS = [['Volume', 'traded in the UTC day', 'volume_usd', usd, 1], ['Open interest', 'DefiLlama daily value', 'oi_usd', usd, 1],
    ['Volume / open interest', 'times open interest turned over', 'volume_to_oi', fx, 1], ['Fees', 'paid by traders in the UTC day', 'fees_usd', usd, 1], ['Fees / volume', 'take rate, same UTC day', 'take_rate_bps', bp2, 0]];
  drawDots = () => { $('dots').innerHTML = DOTS.map(([l, q, k, f]) => `<div class="dr"><div><div class="l">${l}</div><div class="q">${q}</div></div>
    <div><div class="v">${me[k] == null ? 'no data' : f(me[k])}</div><div class="rk">${me[k] == null ? '' : rank(k)}</div></div><div class="plot"></div></div>`).join('');
    $('dots').querySelectorAll('.plot').forEach((el, i) => { const [, , k, f, log] = DOTS[i]; el.innerHTML = dotSvg(k, f, log, el.clientWidth); }); };
  let dotsW = 0; new ResizeObserver(() => { const w = $('dots').clientWidth; if (w && w !== dotsW) { dotsW = w; drawDots(); } }).observe($('dots'));
  // last 30 UTC days: PopDEX in purple, the field in grey, each line named at its end
  const ex = ['PopDEX', 'Hyperliquid', 'Aster', 'edgeX', 'Lighter'];
  const PC = [['pc-turn', 'volume_to_oi', fx, 1], ['pc-take', 'take_rate_bps', bp2, 0], ['pc-vol', 'volume_usd', usd, 1], ['pc-oi', 'oi_usd', usd, 1]];
  const charts = [];   // created on first open of the Peers tab: a hidden container has no size
  drawPeerCharts = () => { if (!$('v-peers').classList.contains('on')) return; PC.forEach(([id, k, f, log], i) => {
    if (!charts[i]) { const el = $(id); charts[i] = echarts.init(el, null, { renderer: 'svg' }); new ResizeObserver(() => charts[i].resize()).observe(el); }
    const series = ex.map(n => ({ name: n, type: 'line', showSymbol: false, data: PD.filter(r => r.exchange === n && r[k] != null).map(r => [Date.parse(r.day), r[k]]),
      lineStyle: { width: n === 'PopDEX' ? 3 : 1.5, color: css(n === 'PopDEX' ? '--pop' : '--other') }, itemStyle: { color: css(n === 'PopDEX' ? '--pop' : '--other') }, z: n === 'PopDEX' ? 3 : 2,
      endLabel: { show: true, formatter: n, color: css(n === 'PopDEX' ? '--ink' : '--muted'), fontFamily: 'PopdexSans', fontSize: 12, fontWeight: n === 'PopDEX' ? 700 : 500 },
      labelLayout: { moveOverlap: 'shiftY' } })).filter(s => s.data.length);
    charts[i].setOption({ animationDuration: 600, useUTC: true, textStyle: { fontFamily: 'PopdexSans' }, grid: { left: 8, right: 92, top: 16, bottom: 4, containLabel: true },
      tooltip: { trigger: 'axis', valueFormatter: f, backgroundColor: css('--card'), borderColor: css('--line'), textStyle: { color: css('--ink'), fontFamily: 'PopdexSans' } },
      xAxis: { type: 'time', minInterval: 864e5, ...axisStyle(), splitLine: { show: false } },
      yAxis: { type: log ? 'log' : 'value', ...axisStyle(), axisLabel: { ...axisStyle().axisLabel, formatter: f === usd ? usdAxis : f } }, series }, true);
  }); };
  const noVol = ex.filter(n => !PD.some(r => r.exchange === n && r.volume_usd)).join(', ');
  $('pc-note').textContent = `${pdDays.length} UTC days, ${dayF(Date.parse(PD[0].day)).replace(/ \d{4}$/, '')} to ${dayF(Date.parse(PD.at(-1).day))}. Log scale on volume, open interest and turnover.` + (noVol ? ` ${noVol}: no UTC-day volume, so no volume line.` : '');
  drawDots();
} else {
  const why = `Peer data did not load on the last run${D['Peer daily']?.error ? ` (${esc(D['Peer daily'].error)})` : ''}. Nothing is shown rather than a partial comparison.`;
  $('peer-sub').textContent = why; $('peer-card').hidden = $('peer-card2').hidden = $('peer-more').hidden = true;
  $('v-peers').querySelector('.lede').textContent = why;
}

// this week: the same windows as Key metrics below
const WK = [['Volume', usd, HIr, r => r.total_volume], ['Fees', usd, FEr, r => r.fees], ['Net fee revenue', usd, FEr, r => r.net_fee_revenue],
  ['Liquidated', usd, FEr, r => r.liquidation_volume, 1], ['New depositor accounts', int, BDr, r => r.new_accounts]];
{ const e = T(HIr.at(-1)) + 864e5, hm = t => `${dayF(t).replace(/ \d{4}$/, '')} 16:00`;   // candle days end at 16:00 UTC
  $('week-sub').textContent = `${hm(e - 7 * 864e5)} to ${hm(e)} UTC against the 7 days before (new depositor accounts: UTC days). Days run 16:00 to 16:00 UTC, so these differ from the Fees tab's UTC-midnight 7d totals.`; }
$('week').innerHTML = WK.map(([l, f, rows, fn, neutral]) => {
  const m = ['', l, f, 'sum', rows, fn], a = kmCalc(m, 7), b = kmCalc(m, 7, 7), p = a != null && b > 0 ? (a / b - 1) * 100 : null;
  return `<div class="sig"><div class="l">${l}</div><div class="v">${a == null ? 'n/a' : numHtml(a, f)}</div>
    <div class="q">${p == null ? '' : `<span class="chg ${neutral ? 'flat' : p >= 0 ? 'up' : 'dn'}">${spct(1)(p)}</span> `}vs ${b == null ? 'n/a' : f(b)}</div></div>`;
}).join('');

const specs = new Map(R('Market specs').map(r => [r.market, r]));
const TILES = [
  ['growth', 'Growth', 'Last full day', done.at(-1).total_volume, usd, done.slice(-60).map(r => r.total_volume), 'bar'],
  ['markets', 'Markets', 'Markets live', one('Market summary').markets, int, hist.map(r => r.live_markets), 'line'],
  ['quality', 'Market quality', 'BTC spread, with book depth', R('Order book').find(r => r.symbol === 'BTCUSDT')?.spread_bps, v => v.toFixed(2) + ' bps', R('Book depth').map(r => r.bid_notional + r.ask_notional), 'bar'],
  ['fees', 'Fees', 'Net fee revenue', one('Fee totals').net_fee_revenue_alltime, usd, fl.map(r => r.cumulative_net_fee_revenue), 'line'],
  ['vault', 'Liquidity vault', 'Vault AUM', one('Liquidity vault').tvl_usd, usd, R('Vault AUM').map(r => r.vault_aum), 'line'],
  ['btc', 'BTC and majors', 'BTC price, last daily close', R('BTC').at(-1).close, v => '$' + int(v), R('BTC').slice(-60).map(r => r.close), 'line'],
  ['daily-liquidations', 'Liquidations', 'Liquidated, 30d', one('Fee totals').liquidations_30d, usd, fl.slice(-60).map(r => r.liquidation_volume), 'bar'],
  ['reference', 'Reference', 'Contract specs', R('Market specs').length, v => int(v) + ' markets', null, null,
    `<dl>${['BTCUSDT', 'ETHUSDT', 'SOLUSDT'].map(s => specs.get(s)).filter(Boolean).map(r => `<dt>${esc(sym(r.market))}</dt><dd>tick ${price(r.tick_size)} · lot ${price(r.lot_size)}</dd>`).join('')}</dl>`],
];
$('tiles').innerHTML = TILES.map(([id, h, l, v, f, s, , extra], i) => `<a class="tile" href="#${id}"><h3>${h}</h3><span class="l">${l}</span><span class="v">${numHtml(v, f)}</span>${extra || ''}<span class="go">Open ${h}</span>${s ? `<div class="spark" id="sp${i}"></div>` : ''}</a>`).join('');
const sparks = TILES.map(([, , , , , s, kind], i) => s && [echarts.init($('sp' + i), null, { renderer: 'svg' }), s, kind]).filter(Boolean);
// resize first: the charts are created while Overview may still be hidden, which leaves them at a default width
const drawSparks = () => sparks.forEach(([ch, s, kind]) => ch.resize() || ch.setOption({ animationDuration: 700, animationEasing: 'cubicOut', grid: { left: 0, right: 0, top: 6, bottom: 0 },
  xAxis: { type: 'category', show: false }, yAxis: { type: 'value', show: false, scale: kind === 'line' },
  series: [{ type: kind, data: s, showSymbol: false, barCategoryGap: '30%', itemStyle: { color: css('--pop'), opacity: .8, borderRadius: [2, 2, 0, 0] }, lineStyle: { width: 2, color: css('--pop') }, areaStyle: kind === 'line' ? { color: css('--pop'), opacity: .08 } : undefined }] }, true));
addEventListener('resize', () => sparks.forEach(([ch]) => ch.resize()));
let overviewDrawn = false;
const drawOverview = () => { overviewDrawn = true; drawStory(); drawSparks(); };

// ---------- tabs ----------
// View ids are v-<tab>, so the browser never jumps to them on its own.
const views = new Map(all('.view').map(v => [v.id.slice(2), v])), tabLinks = all('#tabs a'), pill = $('tabs').querySelector('.pill');
const movePill = a => { pill.style.left = a.offsetLeft + 'px'; pill.style.width = a.offsetWidth + 'px'; };
let current;
function route() {
  const id = decodeURIComponent(location.hash.slice(1)), el = id ? document.getElementById(id) : null;
  const view = views.get(id) || el?.closest('.view') || views.get('overview');
  if (view !== current) {
    current?.classList.remove('on'); view.classList.add('on'); current = view; scrollTo(0, 0);
    const a = tabLinks.find(x => x.dataset.id === view.id.slice(2)); tabLinks.forEach(x => x.classList.toggle('on', x === a)); movePill(a); a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (view.id === 'v-overview') drawOverview();
    if (view.id === 'v-peers') drawPeerCharts();
    countUp(view);
  }
  if (el?.classList.contains('card')) requestAnimationFrame(() => { el.scrollIntoView({ block: 'start' }); el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); });
}
addEventListener('hashchange', route);
addEventListener('resize', () => movePill(tabLinks.find(x => x.classList.contains('on'))));
document.fonts.ready.then(() => movePill(tabLinks.find(x => x.classList.contains('on'))));

// ---------- theme ----------
const ICON = { moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' };
const setThemeIcon = () => { const dark = document.documentElement.dataset.theme === 'dark'; $('theme').innerHTML = dark ? ICON.sun : ICON.moon; $('theme').title = dark ? 'Light theme' : 'Dark theme'; };
setThemeIcon();
$('theme').onclick = () => { const r = document.documentElement; r.dataset.theme = localStorage.theme = r.dataset.theme === 'dark' ? 'light' : 'dark'; setThemeIcon();
  drawn.forEach(c => c._c.draw()); if (overviewDrawn) { drawStory(); drawSparks(); } if (drawDots) drawDots(); drawPeerCharts(); };

// ---------- refresh ----------
// Asks the site's /api/refresh to start the data run (shared 10-minute cooldown), then waits for new data.
const toast = $('toast'), btn = $('refresh'); let toastT;
const say = (html, sticky) => { toast.innerHTML = html; toast.classList.add('show'); clearTimeout(toastT); if (!sticky) toastT = setTimeout(() => toast.classList.remove('show'), 7000); };
async function waitForNewData() {
  for (let i = 0; i < 40; i++) {           // up to 20 minutes
    await new Promise(r => setTimeout(r, 30000));
    const h = await fetch('data/data.json', { method: 'HEAD', cache: 'no-store' });   // headers only; the 677 KB file is read once it changed
    if (etag0 && h.headers.get('etag') === etag0) continue;
    const g = (await (await fetch('data/data.json', { cache: 'no-store' })).json()).generatedAt;
    if (g !== data.generatedAt) { say(`New data from ${utc(g)}. <a href="">Reload</a>`, true); return; }
  }
  say('The refresh is taking longer than usual. Try reloading in a few minutes.');
}
btn.onclick = async () => {
  btn.disabled = true;
  try {
    const r = await fetch('api/refresh', { method: 'POST' });
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : {};
    if (r.status === 202) { say('Refresh started. New data in about 2 minutes; this page will tell you.', true); return waitForNewData(); }
    if (r.status === 409) { say('A refresh is already running. This page will tell you when the data is new.', true); return waitForNewData(); }
    if (r.status === 429) say(`Refreshed less than 10 minutes ago. Next refresh possible in ${Math.ceil(j.retryInSeconds / 60)} min.`);
    else if (r.status === 404 || r.status === 501) say('Refresh works on the live site only.');
    else say('Refresh is unavailable right now. Data still refreshes daily around 08:20 UTC.');
  } catch { say('Refresh is unavailable right now. Data still refreshes daily around 08:20 UTC.'); }
  btn.disabled = false;
};

route();
