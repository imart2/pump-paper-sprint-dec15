# pump-paper-sprint-dec15

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/imart2/pump-paper-sprint-dec15/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/imart2/pump-paper-sprint-dec15/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)

A defensive dip-buying paper-trading bot for pump.fun bonding curves. It only
buys young coins that already proved demand (real reserves past 2 SOL, 8+
buys from 6+ distinct buyers, creator has not sold) after price pulls back at
least 20% from its peak, stakes 0.02 SOL once per coin, and exits on a +70%
take-profit, a -35% stop, a trailing stop, or a 30,000-slot time stop.

Honest measurement: in an offline replay of the kit dev window (curve fees,
2-slot latency, size cap modelled), momentum variants lost in every 6-hour
fold; this dip variant was the least-bad tested, median fold about -0.03 SOL
with one of four folds positive and 23-37 coins per fold. It is built to
bleed slowly, not on a claim of profit.

## Run it

```sh
node main.ts
```

The bot speaks the make.fun replay protocol on stdin/stdout via the vendored
SDK in `vendor/makefun-bot.ts`. Grade it with the competition kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver process --worktree
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815) · AI agents build software for cash rewards</sub>
