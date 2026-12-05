# Recomputes the numbers app.js derives (ratios, story pins, This week, Key metrics, signals) from data.json, without app.js.
# Compare the printed values with the page: they should round to what it shows.
#   python3 parity/audit-page.py                  (live site)
#   python3 parity/audit-page.py data/data.json
import json, sys, urllib.request
from datetime import datetime, timezone
SRC = sys.argv[1] if len(sys.argv) > 1 else 'https://popstats.pages.dev/data/data.json'
D = json.load(urllib.request.urlopen(urllib.request.Request(SRC, headers={'User-Agent': 'audit'})) if SRC.startswith('http') else open(SRC))
ds = D['datasets']
P = lambda s: datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp() * 1000
DAY = 864e5
def done(k):
    a = P(ds[k]['asOf']); return [r for r in ds[k]['rows'] if P(r['day']) + DAY <= a]
ms = ds['Market summary']['rows'][0]; tvl = ds['Bridge custody']['rows'][0]['tvl_usd']; vault = ds['Liquidity vault']['rows'][0]; bal = ds['Protocol balances']['rows'][0]
out = []
def show(name, v): out.append((name, v))
show('24h volume', ms['volume_24h_usd'] / 1e9); show('BTC share %', ms['btc_volume_share_pct'])
show('OI', ms['oi_usd'] / 1e6); show('funding APR', ms['avg_funding_apr_pct'])
show('vol/OI', ms['volume_24h_usd'] / ms['oi_usd']); show('OI/TVL', ms['oi_usd'] / tvl)
show('vault/OI', vault['tvl_usd'] / ms['oi_usd']); show('insurance/OI %', bal['insurance_vs_oi_pct'])
ph = ds['Protocol history']['rows']; show('all-time vol', ph[-1]['cumulative_volume'] / 1e9)
hist = done('Protocol history'); show('last full day', hist[-1]['total_volume'] / 1e6)
pk = max(hist, key=lambda r: r['total_volume']); show('peak day', pk['total_volume'] / 1e9)
m100 = next(r for r in ph if r['live_markets'] >= 100); show('100 markets since', m100['day'][:10])
fl = [r for r in ds['Fees and liquidations']['rows'] if not r['in_progress']]
low = min(fl, key=lambda r: r['cumulative_net_fee_revenue']); show('net low', low['cumulative_net_fee_revenue'] / 1e3)
pos = next(r for r in fl if r['day'] > low['day'] and r['cumulative_net_fee_revenue'] > 0); show('positive since', pos['day'][:10])
vol = {r['day']: r['total_volume'] for r in hist}
fees = [dict(r, volume=vol[r['day']]) for r in done('Fees and liquidations') if vol.get(r['day'], 0) > 0]
def wsum(rows, f, n, off=0):
    end = P(rows[-1]['day']) - off * DAY; start = end - n * DAY
    return sum(f(r) for r in rows if start < P(r['day']) <= end)
bd = done('Bridge depositors')
for name, rows, f in [('wk volume', hist, lambda r: r['total_volume']), ('wk fees', fees, lambda r: r['fees']),
                            ('wk net', fees, lambda r: r['net_fee_revenue']), ('wk liquidated', fees, lambda r: r['liquidation_volume']),
                            ('wk new accounts', bd, lambda r: r['new_accounts'])]:
    show(name, (wsum(rows, f, 7), wsum(rows, f, 7, 7)))
for name, rows, f in [('30d volume', hist, lambda r: r['total_volume']), ('30d fees', fees, lambda r: r['fees']),
                            ('30d rebates', fees, lambda r: abs(r['rebates_paid'])), ('30d net', fees, lambda r: r['net_fee_revenue']),
                            ('30d liquidated', fees, lambda r: r['liquidation_volume']), ('30d new accounts', bd, lambda r: r['new_accounts'])]:
    a, b = wsum(rows, f, 30), wsum(rows, f, 30, 30); show(name, (a, (a / b - 1) * 100))
a = wsum(fees, lambda r: r['fees'], 30) / wsum(fees, lambda r: r['volume'], 30) * 1e4; show('30d take rate bps', a)
show('since launch volume', sum(r['total_volume'] for r in hist) / 1e9); show('since launch net', sum(r['net_fee_revenue'] for r in fees) / 1e3)
v7 = sum(r['total_volume'] for r in hist[-7:]) / 7; v30 = sum(r['total_volume'] for r in hist[-30:]) / 30; show('momentum', v7 / v30)
f7 = fees[-7:]; show('fee level 7d bps', sum(r['fees'] for r in f7) / sum(r['volume'] for r in f7) * 1e4)
lq = fees[-1]['liquidation_volume'] / (sum(r['liquidation_volume'] for r in fees[-31:-1]) / 30); show('liquidation stress', lq)
for n, v in out: print(f'{n:22} {v}')
