# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ranggaoscar/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ranggaoscar/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar whose numbers are fitted, not assumed. From a sealed DefiLlama snapshot it ranks the 198 protocols that record no token by what a token would be worth if one launched, gives each the odds that peers like it carry a token and a P10–P90 band, and costs a 12-week farm plan into a Farm / Marginal / Skip verdict. Every term in both models had to beat the simpler model on two held-out tests, and a placebo term had to fail.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
# then open out/dashboard/index.html (works from file://, no network)
```

Node 22.18+ runs `main.ts` as is, standard library only, in about half a second. In the grader it reads `/input/snapshot.json` and writes `/output`.

![board](screenshots/1-board.png)

## What it writes

| File | What |
| --- | --- |
| `board.json` | 198 rows ranked by `implied_value_usd`, each with its fitted multiple, P10–P90 band, token odds, farm plan (`farm_steps`, capital, gas, fees, hours, expected drop, net, verdict) and `reasoning`; plus both models' test tables, coefficients, the 758-protocol ledger and a checksum |
| `data.js` | the snapshot and the run's checksum, so the page refits and checks itself |
| `dashboard/` | `index.html`, `app.css`, `app.js`, `model.js`: no framework, no network, ~58 KB |
| `dossier.json` | built by `vendor/makefun-board.ts` (the kit's copy, unchanged) |

**One model, two runtimes.** `dashboard/model.js` is the whole engine. `main.ts` runs it through `node:vm` to write `board.json`; the page runs the same file on the same snapshot and shows an integrity strip: rows recomputed, ranks in order, total, checksum equal to the run's, watchlist covered, 758 of 758 protocols accounted for.

## Methodology

**Who is ranked.** Every protocol whose record has no `gecko_id` and no `symbol` (342 of 758), minus bridge, liquid-staking, versioned, wrapped and exchange products of tokens that already trade, by the house watchlist's own rule applied at every size. 198 remain: all 40 on the watchlist and 158 early ones below its $50M floor. The ledger puts all 758 in exactly one group. "Records no token" is DefiLlama's record, not proof.

**Value if a token launches.** The snapshot has TVL, 7-day change, listing date and market cap, but no fees or supply, so the target is `ln(mcap / TVL)` over the 119 protocols whose token trades with a market cap (exchanges out). A ridge regression tries terms in a fixed order: size (ln TVL), family effects, 7-day growth, years tracked, chain count. A term is kept only if it lowers the typical miss both leave-one-out and on a time split (fitted on the older two thirds of listings, tested on the newest third). Last comes a placebo built from a hash of each slug, which must fail.

| | leave-one-out | newest third |
| --- | --- | --- |
| flat median multiple | ×4.88 | ×4.53 |
| fitted (size + growth kept) | **×3.32** | **×2.75** |

Family effects, years tracked and chain count failed; so did the placebo. A 10× bigger TVL trades at ×0.30 the multiple; a +10% TVL week lowers it ×0.83 (the jump lands in the denominator first).

**The range.** P10/P25/P75/P90 come from out-of-sample residuals. Checked honestly: quantiles from the older listings' own leave-one-out fits put 55% of the newer comps inside P25–P75 (stated 50%) and 75% inside P10–P90 (stated 80%).

**Token odds.** A logistic regression of "records a token" over 702 non-exchange protocols, same procedure (10-fold and time split, Brier score). All five terms survived and the placebo failed: Brier 0.222 against 0.345 for the base rate on newer listings. Years tracked is the strongest term (×1.92 odds a year): it says who records a token, not what it is worth, which is why it fails the value model and enters through the odds.

**Farm verdict.** `expected drop = odds × 7% × value × deposit / (TVL + deposit) × weeks / 52`; `net = expected drop − gas − protocol fees`, with gas from the protocol's cheapest chain. **Farm** if net ≥ $25 and ≥ $20 an hour of your time, **Marginal** if positive, else **Skip**. At the default $10K for 12 weeks: 11 Farm, 88 Marginal, 99 Skip. The page's sliders (deposit, drop share, horizon) recompute every verdict live; the rank never moves. Not priced: smart-contract, depeg and lock-up risk.

## Determinism

No clock, no randomness, no network; fixed Newton steps; every sort ends on `slug`; numbers are formatted without `Intl`; `.gitattributes` pins LF so the dossier's bytes match on every checkout. Two runs write byte-identical `/output` trees. `scripts/shoot.sh` renders the four screenshots with headless Chrome from URL hashes (`#p=vesu`, `#verdict=Farm&sort=net`, `#tab=evidence`).

Not financial advice: values and odds are this model's reading of one snapshot, not a forecast that any token will launch.

---

<sub>Entered on [make.fun](https://make.fun/?ref=msynfq40&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
