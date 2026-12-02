# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ranggaoscar/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ranggaoscar/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot, finds every protocol whose record carries no token, prices what a token would be worth if the protocol's record stayed as it is (TVL × the market's mcap/TVL multiple for its peer family × 7-day growth × tokenless runway), ranks them by that implied value, and gives each one a costed 12-week farm plan, in an offline dashboard with a board, a detail drawer, filters, the traded comparables and the methodology.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
# then open out/dashboard/index.html (works from file://, no network)
```

Node 22.18+ runs `main.ts` as is, standard library only. In the grader it reads `/input/snapshot.json` and writes `/output`.

![board](screenshots/1-board.png)

## What it writes

| File | What |
| --- | --- |
| `board.json` | 198 pre-token protocols ranked by `implied_value_usd`, each with its valuation factors, sub-scores, farm plan (`farm_steps` + capital, gas, fees, hours, expected drop) and a one-line `reasoning` |
| `data.js` | the snapshot, so the page recomputes the same board in the browser |
| `dashboard/` | `index.html`, `app.css`, `app.js` and `model.js`: no framework, no network, ~50 KB |
| `dossier.json` | built by `vendor/makefun-board.ts` (the kit's copy, unchanged) |

**One model, two runtimes.** `dashboard/model.js` is the whole valuation and farm model. `main.ts` runs it in Node through `node:vm` to write `board.json`, and the page runs the same file on the same snapshot, so every number on screen comes from the code beside it.

## Methodology

**1. Who is on the board.** Every protocol whose DefiLlama record has no `gecko_id` and no `symbol` (342 of 758). Wrapped, staked, bridged, versioned and exchange products of tokens that already trade are set aside by the house watchlist's own rule, applied at every size, not only above the $50M floor: category `Bridge`, `Canonical Bridge`, `Liquid Staking`, `Liquid Restaking`, `Restaked BTC` or `CEX`; a name ending in a version marker (`V2`, `2.0`); a whole word *wrapped*, *staked* or *staking*; a name starting with an exchange (Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex, Gemini). That sets 144 aside (listed in the *Set aside* tab) and leaves 198 ranked: all 40 on the watchlist plus 158 early ones below its floor. A protocol the watchlist names is never set aside. "Records no token" is DefiLlama's record, not proof there is none.

**2. Implied value.** The snapshot carries TVL, 7-day change, listing date and market cap, but no fees or supply, so the yardstick is market cap / TVL of the 119 protocols whose token trades (CEXs excluded).

```
implied        = TVL × family multiple × growth × runway
family multiple = exp((n·ln median_family + 5·ln median_market) / (n + 5))      # median mcap/TVL, shrunk to the market
growth          = clamp(1 + 0.5 × change_7d, 0.8, 1.25)
runway          = 0.8 + 0.4 × min(months tracked with no token, 24) / 24        # unknown listing: 0.9
```

Categories are folded into ten peer families (DEX, Lending, Perps, Yield, Staking, Bridge, Stable, RWA, Infra, Other). Medians keep one outlier comp from moving a family; the shrinkage (a prior worth 5 comps) keeps a family priced on 4 comps close to the market and lets one priced on 27 stand on its own. Market cap stands in for FDV, the conservative read. Ranks follow implied value with ties broken by slug, so rank 1 is the most valuable launch.

**3. Farm priority (0–100), a second sort, never the rank.**

```
priority     = 100 × (0.40·value + 0.35·airdrop + 0.25·farmability)
value        = log10(implied) min-max scaled across the board
airdrop      = 0.35·family propensity + 0.25·runway fit + 0.20·momentum + 0.10·traction + 0.10·multichain
farmability  = 0.6·action clarity + 0.4·chain access
```

Runway fit peaks between 6 and 30 months live with no token; curators and capital allocators, mostly firms running vaults, carry a low propensity.

**4. Farm plans.** Built from the family, the protocol's cheapest chain (gas per transaction from a fixed table) and its TVL: working capital, transaction count, gas, protocol fees, hours over 12 weeks, and an expected drop if 7% of the implied value goes to users pro rata to TVL over a year. Every plan ends with its budget and a reminder to confirm a points program on the protocol's own site.

## Determinism

No clock, no randomness, no network; every sort ends on `slug`; numbers are formatted without `Intl`. Two runs write byte-identical `/output` trees (about 0.2 s a run). The screenshots are made by `scripts/shoot.sh` with headless Chrome from URL hashes (`#p=<slug>`, `#fam=Lending`), so they are reproducible too.

Not financial advice: implied values are this model's claim from one snapshot, not a forecast that any token will launch.

---

<sub>Entered on [make.fun](https://make.fun/?ref=msynfq40&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
