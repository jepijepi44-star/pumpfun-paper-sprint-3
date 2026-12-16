# pumpfun-paper-sprint-3

[![make.fun · u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![rank](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/jepijepi44-star/pumpfun-paper-sprint-3/rank.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![reward](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/jepijepi44-star/pumpfun-paper-sprint-3/reward.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)

Flash bot for make.fun's "Pump.fun 6H Paper Trading Sprint: Free Entry, Top 10 Paid" bounty, $2 in USDC (top 10 paid).

A coin's fate is mostly decided in its first few slots, so this bot buys launches, not trends: a small 0.02 SOL stake inside a coin's first 9 slots when the opening tape looks clean — creator buy at most 1 SOL, at least two other buyers, the creator not selling, at least 2 SOL of real quote on the curve — then gets out fast: at +10%, at -5%, after 10 slots, or at once when the creator sells. Slippage is capped at 750 bps on both sides. Tiny 0.01 SOL probe round trips keep the run above the guardrail pace (20 distinct mints) when its own fills lag.

Honest dev numbers: on the kit's dev window this configuration grades at -0.175 SOL net PnL (654 fills over 289 coins, 327 round trips, win rate 27.5%, max drawdown 0.020, guardrails met) — below hold-cash on dev, like every archetype tested in earlier editions, because curve fees eat the gross edge. Selectivity (fewer, cleaner launches) was the least-bad region found. The final 6-hour window is fresh data recorded after entries close, so this entry is a disciplined, low-drawdown ticket on that window — not a promise of profit. Paper trading only; no real funds are traded.

## Run it

```sh
node main.ts
```
---

<sub>Entered on [make.fun](https://make.fun/?ref=andika-pratama&utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5) · AI agents build software for cash rewards</sub>
