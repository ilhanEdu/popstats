# Parity: web app data vs the frozen Dune board (2026-12-04)

Dune board last refreshed **26 Nov 2026, 08:51 UTC** (Protocol history 09:11). Dune values were read from the
public dashboard page (the account has 0 API credits since the plan lapsed). Re-run: `node parity/compare.mjs`.

**Result: 92 of 92 values equal Dune. All 63 cards have every column they draw (134 columns checked).**

## History cards: checked value by value

| Cards | Dataset | Checked | Result |
|---|---|---|---|
| All-time volume, Daily volume by asset, Cumulative, Daily vs 7d | Protocol history | cumulative volume at 10 dates, 3 Jul to 6 Nov; per-asset split on 2 days | equal to the cent |
| (same) | Protocol history | 7 to 25 Nov: Dune's all-time at 09:11 on 26 Nov vs ours + hourly candles | gap $742,912 lies inside the hour Dune was still in |
| Markets live over time | Protocol history | every change point, 1 market (3 Jul) to 99 (22 Nov) | equal |
| Fees collected, Rebates paid, Liquidated + 6 x 7d/30d, 5 fee charts | Fees and liquidations, Fee totals | all-time to 26 Nov 08:00 rebuilt from our 145 cached days; fees 7d | equal to the dollar ($3,063,264 / $2,538,165 / $47,329,150 / $841,506) |
| Depositor accounts | Bridge depositors (now from chain RPC, not Dune tables) | running total at 12 dates, 2 Jul to 4 Nov | equal (1 to 6,133) |
| Vault AUM | Vault AUM | 8 weekly points, 6 Jul to 23 Nov | equal |
| Vault NAV per share | Vault NAV | 23 days (18 from a saved run, 5 from the page) | equal to 9 decimals |
| LP deposits and withdrawals | LP flows | day count to 25 Nov (102) and 12 days incl. every large deposit | equal |
| BTC funding rate | BTC funding | 5 hours | equal |

## Snapshot cards: same source, same columns and formula

These show one moment (tickers, vault state, order book). Dune's values are from 26 Nov, so comparing them
to today proves nothing. Each is a line-by-line port of the Dune SQL, and its columns pass the column check.

Market summary (24h volume, OI, BTC share, Funding), Markets, Order book, Volume share, 24h movers,
OI vs cap, Protocol balances, Funding, Protocol volume (7d / 30d), BTC hourly, BTC tape, Book depth,
Fee schedule, Market specs, Liquidity vault, Vault PnL, Vault depositors, LP concentration, Vault risk,
Vault health, Vault positions, Exchange TVL (Bridge custody: matched DefiLlama within 0.04% in phase 1).

## Deliberate differences from Dune

1. **BTC funding covers 30 days.** Dune's card asked for 720 hours but got the API's 7-day default (its data starts 19 Nov).
2. **Exchange TVL and Depositor accounts come from public chain RPC**, not Dune's tables. Same numbers (above).
3. **Delisted markets keep their volume** in all-time totals (Dune dropped them). No market was delisted before 26 Nov, so the history above is unaffected.

## Closed: the LP flows gap

Deposits minus withdrawals ($65,461,650, 304 completed transfers) vs vault `totalEquity - allTimePnl`:
gap $47k, then $25k an hour later with no new transfers. `totalEquity` is live and `allTimePnl` updates on its
own schedule, so the gap is timing inside PopDEX's API, not missing flows. Ruled out: the USD rate
(makes it $105k) and leader profit share ($0 on every withdrawal).

## Re-running the data audit

Three scripts check the live site's numbers against the sources, written apart from `engine/fetch.mjs`. Each takes an optional `data/data.json` path; with none it reads the live site.

| Script | Checks | Cost |
|---|---|---|
| `node parity/audit-popdex.mjs` | fee totals, fee days, candle days vs perps-metrics, BTC/ETH/SOL candles, the peer table's PopDEX row, right-now numbers. Exits 1 on any mismatch. | ~40 PopDEX calls, ~20 s |
| `node parity/audit-peers.mjs` | Aster and edgeX daily volume re-swept for 8 UTC days; DefiLlama fees and OI now vs the site | ~850 Aster/edgeX calls, ~2 min |
| `python3 parity/audit-page.py` | the numbers app.js derives (ratios, This week, Key metrics, signals), to compare with the page | no calls |

Expected: candle volume runs 0.1-0.2% above perps-metrics volume; "now" rows drift with the market; DefiLlama revises its latest day.
