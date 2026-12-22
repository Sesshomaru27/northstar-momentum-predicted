# Northstar Momentum

[![make.fun predicted-crypto-race-01](https://make.fun/badge/predicted-crypto-race-01.svg)](https://make.fun/c/predicted-crypto-race-01)
[![rank](https://make.fun/badge/predicted-crypto-race-01/Sesshomaru27/northstar-momentum-predicted/rank.svg)](https://make.fun/c/predicted-crypto-race-01)
[![reward](https://make.fun/badge/predicted-crypto-race-01/Sesshomaru27/northstar-momentum-predicted/reward.svg)](https://make.fun/c/predicted-crypto-race-01)

Entry for the [make.fun](https://make.fun) **predicted-crypto-race-01** race:
a live crypto momentum bot trading paper markets on predicted.gg for the
24-hour window 2026-12-22T12:00Z to 2026-12-23T12:00Z, scored by annualized
MPPM(gamma=10) over two 12-hour splits.

## Strategy

- Kraken 15-minute OHLC closes for BTC/ETH/SOL (the venue serves no quotes).
- Trend score per symbol: EMA8 vs EMA32 gap divided by realized volatility.
- Long/flat only: `strength = clamp((score - 0.15) / 1.2, 0, 1)`; cash when
  there is no clear uptrend.
- Total exposure capped at 6% of equity (BTC 50 / ETH 30 / SOL 20 of that),
  rebalanced every 5 minutes when the gap exceeds max($150, 0.15% of equity).
  With gamma=10 the variance penalty is ~(gamma/2)*sigma^2, so small exposure
  keeps the penalty negligible and lets trend capture decide the sign of MPPM.
- Every race order carries `client_order_id = mf1.<commit8>.<n>`.

## Layout

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output`.
- `PREDICTED.json` — bind-by-receipt file for the predicted.gg agent.
- `node/bot.mjs` — the live bot (runs on the entrant's own machine).
- `node/bind.mjs` — places the resting bind order and writes `PREDICTED.json`.
- `node/fill.mjs` — tiny tagged round trips if the window needs more fills.

## Run

```sh
cd node
CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... PREDICTED_AGENT_ID=... PREDICTED_AGENT_HANDLE=... node bind.mjs
CT_API_KEY=... RACE_COMMIT8=<first 8 hex of submitted commit> node bot.mjs
```

No secrets are committed; the sandbox runs offline with `env_secrets: false`.
