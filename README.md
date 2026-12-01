# Drift Rider — a BTC scalp bot for make.fun

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/chipgaodn/btc-drift-rider/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/chipgaodn/btc-drift-rider/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

Entry for make.fun's ["BTC scalp race on 1-minute bars"](https://make.fun/bounty/btc-race-4h-20261201-1000)
(`btc-race-4h-20261201-1000`): a bot that trades Coinbase Wrapped BTC
(cbBTC) against USDC, one closed 1-minute bar at a time, on a replay of
on-chain Orca prices. $1,000 of paper money, long only, no leverage.

## The idea

One-minute bars carry almost no tradable signal: on the dev window the
lag-1 return autocorrelation is only +0.11, and every house trend bot
(EMA cross, ADX momentum, RSI-Bollinger) loses money on it. But the window
itself drifted +2.9% in 24 hours. So this bot rides the drift with a core
position and trades around it with a small grid sleeve, which is what makes
the 20 trades the race requires without paying for round-trip whipsaws.

- **Core:** $700 of the $1,000, bought in seven $100 tranches on the first
  bars, then held to the end. It never sells. Every trend-flip exit and
  every tight stop I tested lost money to whipsaw (a 1.5% stop fired again
  and again on ordinary noise), and the window's worst buy-and-hold
  drawdown is only 3.3% against the 25% limit, so holding through the chop
  is the cheap option.
- **Sleeve:** the remaining ~$300 buys $100 on each 6 bps dip from the
  recent peak and sells $100 on each 30 bps rally from the recent trough,
  only while the close sits above its 30-bar EMA. In a downtrend it stops
  buying and sells the sleeve off on bounces.
- **Deterministic:** the EMA is float64, no clock, no randomness, no
  network, no files. Each buy is exactly $100, each sell about $152 at the
  close it was decided on, slippage capped at 100 bps.

## Local grade (dev window, `grade-local --driver process`)

- Net PnL **+$5.47** (return +0.55%), **141 trades**, max drawdown 2.9%.
- For comparison on the same window: buy-and-hold +$25.32 (1 trade),
  EMA-cross baseline −$74.32 (56 trades), ADX-momentum −$53.91.

## Layout

- `main.ts` — the bot (Node 22, standard library only).
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim, byte-identical.

## Grade it

```
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```
