# Strategy

Bot: `main.ts` — a from-scratch trend-following bot for the btc-ledger/v1
harness. It starts with 1 BTC of paper money and trades ETH, SOL and RAY
quoted in BTC on 15-minute candles (288 steps per window). It is fully
deterministic: no randomness, no wall clock, no network, no environment
variables. The kit's grader confirms the two executions reproduce byte
for byte.

## Indicators

Per asset, EMAs of the log close price:

- Fast EMA, span 12 steps (3 hours)
- Slow EMA, span 96 steps (24 hours)

## Entry

A buy is placed only when all of these hold:

- Fast EMA is above slow EMA (uptrend), and the close sits at least 1%
  above the slow EMA (`ENTRY_BUF = 0.01`).
- At least 96 candles have been seen for the asset (the slow EMA is warmed up).
- Not inside the drawdown-guard pause, and at least 24 steps have passed
  since this asset's last exit (`REENTRY_COOLDOWN = 24`).
- Step 270 or earlier — no new entries in the last steps, where an order
  could not fill and would only add fee risk.

## Sizing

Buys target deploying ~90% of total holdings (`DEPLOY_TARGET_PCT = 90`).
The room left to deploy is split evenly across the assets currently in an
uptrend; a buy is placed only if its share is at least 20% of total
holdings (the protocol minimum).

## Exit

The whole position is sold when any of these triggers:

- Trend break: fast EMA falls below slow EMA, or the close falls at least
  2% below the slow EMA (`EXIT_BUF = 0.02`).
- Trailing stop: the close falls 5% below the position's peak close
  (`TRAIL_PCT = 0.05`).
- Portfolio drawdown guard: estimated equity falls 4% below its peak
  (`GUARD_DD = 0.04`). This closes every position and pauses new entries
  for 24 steps (6 hours, `PAUSE_STEPS = 24`).

## Tuned parameters

| Parameter | Value |
| --- | --- |
| Fast EMA span | 12 |
| Slow EMA span | 96 |
| Entry buffer | 0.01 (1%) |
| Exit buffer | 0.02 (2%) |
| Trailing stop | 0.05 (5%) |
| Drawdown guard | 0.04 (4%) |
| Guard pause | 24 steps |
| Re-entry cooldown | 24 steps |
| Deploy target | 90% of holdings |
| Last entry step | 270 |

Chosen by a grid sweep (fast 12/24 × slow 48/96 × entry 0.002/0.005/0.01 ×
exit 0.004/0.01/0.02, trailing stop 5%, cooldown 24) scored on the dev
window, the time-mirrored window, and three shuffled windows, picking the
best mean score across all five — not just the best dev score.

## Why these parameters

The first version (fast 12 / slow 48, 0.2% entry / 0.4% exit buffers)
whipsawed in the flat first ~227 steps of the dev window and scored
0.882632. Slower, stronger trend confirmation — a 24-hour slow EMA, a 1%
entry buffer and a 2% exit buffer — cut the false entries to 3 trades
while keeping the late-window trend gains.

## Results (local replay harness, exact BigInt ledger)

| Variant | Score (BTC) | Final BTC | Worst DD | Trades |
| --- | --- | --- | --- | --- |
| dev | 1.007019 | 1.044849 | 3.62% | 3 |
| mirror | 0.994850 | 0.997751 | 0.29% | 2 |
| shuffle seed 7 | 1.1064 | — | — | — |
| shuffle seed 42 | 0.913756 | 0.966000 | 5.41% | 2 |
| shuffle seed 99 | 0.9759 | — | — | — |
| flat | 1.000000 | 1.000000 | 0% | 0 |

Mean across dev / mirror / 3 shuffles: 0.9996; worst case 0.9138.
The kit's own grader (`grade-local`, process driver) confirms the dev
score: 1,007,019,413,660 pBTC, final 1.044849 BTC, worst drawdown 36,206
millionths, 3 trades, 0 of 864 decisions rejected.
