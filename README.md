# u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/waz5211/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/waz5211/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trend-following bot that trades ETH, SOL and RAY against BTC on 15-minute candles. It enters only in a confirmed uptrend (fast EMA above slow EMA, close clearing the slow EMA by 1%), sizes buys toward 90% of total holdings split across trending assets, and exits in full on a trend break, a 5% trailing stop, or a 4% portfolio drawdown guard. See [STRATEGY.md](STRATEGY.md) for the full rules.

Dev (practice window) score with the kit's own grader: **1.007019 BTC** — final 1.044849 BTC, worst drawdown 3.62%, 3 trades (ETH 1, RAY 2), 0 rejected decisions.

## Run it

```sh
node main.ts
```

The bot reads one JSON candle line per asset on stdin (`{"asset","t","open","high","low","close","volume"}`) and answers each line with one JSON decision (`{"action":"hold"}`, `{"action":"buy","pct":N}` or `{"action":"sell","pct":N}`). Requires Node 22 or later; no dependencies, no network, no randomness.

---

<sub>Entered on [make.fun](https://make.fun/?ref=5bnvgbf3&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
