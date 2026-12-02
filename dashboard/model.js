/* Token Launch Radar: the valuation + farm model.
 * One file, two runtimes: main.ts runs it in Node (node:vm) to write board.json, and the page runs the very
 * same code on the same snapshot, so every number on screen is recomputed from the snapshot in the browser.
 * Pure and deterministic: no clock, no randomness, every sort ends on slug. No network. */
(function (root) {
  'use strict';

  // ---- 1. Families: DefiLlama categories folded into peer groups big enough to price against ----------------
  var FAMILY = {
    Dexs: 'DEX', 'Liquidity Manager': 'DEX',
    Lending: 'Lending', 'Uncollateralized Lending': 'Lending',
    Derivatives: 'Perps', Options: 'Perps', Synthetics: 'Perps', 'Prediction Market': 'Perps', 'Interest Rate Derivatives': 'Perps',
    Yield: 'Yield', 'Yield Aggregator': 'Yield', 'Risk Curators': 'Yield', 'Onchain Capital Allocator': 'Yield',
    'Leveraged Farming': 'Yield', Farm: 'Yield', 'Basis Trading': 'Yield', Indexes: 'Yield', 'Options Vault': 'Yield',
    'Governance Incentives': 'Yield', CeDeFi: 'Yield',
    'Liquid Staking': 'Staking', 'Liquid Restaking': 'Staking', Restaking: 'Staking', 'Staking Pool': 'Staking',
    'Restaked BTC': 'Staking', 'Anchor BTC': 'Staking', 'Decentralized BTC': 'Staking', 'Collateral Markets': 'Staking',
    Bridge: 'Bridge', 'Canonical Bridge': 'Bridge', 'Cross Chain Bridge': 'Bridge',
    CDP: 'Stable', 'CDP Manager': 'Stable', 'Dual-Token Stablecoin': 'Stable', 'Algo-Stables': 'Stable',
    'Stablecoin Issuer': 'Stable', 'Stablecoin Wrapper': 'Stable', 'Reserve Currency': 'Stable',
    RWA: 'RWA', Payments: 'RWA', 'OTC Marketplace': 'RWA', 'Crypto Card Issuer': 'RWA',
    Chain: 'Infra', Privacy: 'Infra', 'AI Agents': 'Infra', 'Decentralized AI': 'Infra'
  };
  var FAMILIES = ['DEX', 'Lending', 'Perps', 'Yield', 'Staking', 'Bridge', 'Stable', 'RWA', 'Infra', 'Other'];

  // ---- 2. Tunables, all in one place and all shown on the Methodology tab -------------------------------------
  var K = {
    shrink: 5,               // prior weight (in comps) pulling a family's median multiple toward the global one
    growthBeta: 0.5,         // half of the 7-day TVL change carries into value...
    growthClamp: [0.8, 1.25],// ...clamped so one noisy week cannot dominate
    runwayFloor: 0.8,        // tokenless runway: 0 months -> x0.80, 24+ months -> x1.20 (survived without emissions)
    runwayCap: 1.2, runwayMonths: 24, runwayUnknown: 0.9,
    weights: { value: 0.4, airdrop: 0.35, farm: 0.25 }, // Farm Priority = 100 x weighted sum of 0..1 sub-scores
    dropShare: 0.07,         // share of supply a launch typically airdrops to users (5-10% band)
    horizonWeeks: 12,        // each farm plan is costed over 12 weeks
    activityYears: 1         // points programs usually run ~1 year: 12 weeks earn 12/52 of a full-period share
  };
  var EXCLUDE_CATEGORY = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];
  var EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
  var VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  var DERIVATIVE_WORD = /(^|[^A-Za-z])(wrapped|staked|staking)([^A-Za-z]|$)/i;

  // How often each family has historically airdropped (0..1), and how plainly a retail user can act in it.
  var PROPENSITY = { DEX: 0.9, Perps: 0.95, Lending: 0.85, Bridge: 0.85, Staking: 0.8, Stable: 0.7, Yield: 0.6, RWA: 0.45, Infra: 0.4, Other: 0.5 };
  var CLARITY = { DEX: 0.95, Perps: 0.9, Lending: 0.9, Bridge: 0.9, Staking: 0.85, Yield: 0.8, Stable: 0.75, RWA: 0.4, Infra: 0.35, Other: 0.5 };
  // Category overrides: curators and allocators are mostly firms running vaults; they rarely issue a token.
  var CAT_PROPENSITY = { 'Risk Curators': 0.3, 'Onchain Capital Allocator': 0.4, CeDeFi: 0.4, Chain: 0.5, Payments: 0.25, 'Stablecoin Wrapper': 0.55 };
  var CAT_CLARITY = { 'Onchain Capital Allocator': 0.6, 'OTC Marketplace': 0.2, CeDeFi: 0.45, Payments: 0.3 };

  // Gas per transaction in USD on the cheapest chain a protocol lives on (order breaks ties).
  var GAS = { Solana: 0.01, Ripple: 0.01, Stellar: 0.01, Base: 0.03, Arbitrum: 0.03, Optimism: 0.03, Sonic: 0.03, Monad: 0.03, 'Hyperliquid L1': 0.03, Unichain: 0.03, Ink: 0.03, Plasma: 0.03, Linea: 0.04, Scroll: 0.04, Mantle: 0.04, Katana: 0.04, Berachain: 0.04, Binance: 0.06, Polygon: 0.02, Sui: 0.02, Aptos: 0.02, Avalanche: 0.08, TON: 0.05, Algorand: 0.01, Tron: 1.2, Bitcoin: 2.0, Ethereum: 3.0 };
  var GAS_DEFAULT = 0.1;

  // ---- 3. Small pure helpers --------------------------------------------------------------------------------
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function median(xs) {
    var s = xs.slice().sort(function (a, b) { return a - b; });
    var n = s.length; if (n === 0) return NaN;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function day(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }
  function round(x, d) { var f = Math.pow(10, d); return Math.round(x * f) / f; }
  function bySlug(a, b) { return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0; }
  function usd(x) { // locale-free: $1.2B, $340M, $12.5K, $8
    var a = Math.abs(x), s = x < 0 ? '-$' : '$';
    if (a >= 1e9) return s + trim(a / 1e9) + 'B';
    if (a >= 1e6) return s + trim(a / 1e6) + 'M';
    if (a >= 1e4) return s + trim(a / 1e3) + 'K';
    if (a >= 100) return s + Math.round(a);
    return s + (Math.round(a * 100) / 100);
  }
  function trim(v) { return v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10); }
  function family(p) { return FAMILY[p.category] || 'Other'; }
  function recordsToken(p) { return p.gecko_id !== null || p.symbol !== null; }

  /** Why a pre-token protocol is set aside as a derivative of a token that already trades, or null to keep it. */
  function exclusion(p, watch) {
    if (watch[p.slug]) return null; // the house's list is the floor: always on the board
    if (EXCLUDE_CATEGORY.indexOf(p.category) >= 0) return 'category ' + p.category + ' (wrapped/staked/bridged product)';
    if (VERSIONED.test(p.name)) return 'versioned deployment of an existing protocol';
    if (DERIVATIVE_WORD.test(p.name)) return 'wrapped/staked product by name';
    for (var i = 0; i < EXCHANGES.length; i++) if (p.name.indexOf(EXCHANGES[i]) === 0) return 'exchange product (' + EXCHANGES[i] + ')';
    return null;
  }

  function cheapestChain(chains) {
    var best = null, bestGas = Infinity;
    for (var i = 0; i < chains.length; i++) {
      var g = GAS[chains[i]] === undefined ? GAS_DEFAULT : GAS[chains[i]];
      if (g < bestGas) { best = chains[i]; bestGas = g; }
    }
    return { chain: best || 'its main chain', gas: best ? bestGas : GAS_DEFAULT };
  }

  // ---- 4. Comparable multiples: market cap / TVL of protocols whose token already trades ----------------------
  function comparables(protocols) {
    var comps = [];
    protocols.forEach(function (p) {
      if (!recordsToken(p) || !(p.mcap_usd > 0) || !(p.tvl_usd > 0) || p.category === 'CEX') return;
      comps.push({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, family: family(p), tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, multiple: p.mcap_usd / p.tvl_usd });
    });
    comps.sort(bySlug);
    var gLog = median(comps.map(function (c) { return Math.log(c.multiple); }));
    var fam = {};
    FAMILIES.forEach(function (f) {
      var logs = comps.filter(function (c) { return c.family === f; }).map(function (c) { return Math.log(c.multiple); });
      var n = logs.length, fLog = n ? median(logs) : gLog;
      // Shrink toward the global median: a family priced on 2 comps leans on the market, one on 30 on itself.
      var shrunk = (n * fLog + K.shrink * gLog) / (n + K.shrink);
      fam[f] = { n: n, median: Math.exp(fLog), multiple: Math.exp(shrunk) };
    });
    return { comps: comps, global: Math.exp(gLog), families: fam };
  }

  // ---- 5. The farm plan: concrete steps, each with what it costs and how long it takes -----------------------
  function farmPlan(p, f, impliedUsd) {
    var c = cheapestChain(p.chains), gas = c.gas, onL1 = gas >= 1;
    var cap = f === 'RWA' ? 5000 : onL1 ? 2000 : 500;
    var W = K.horizonWeeks, txs, fees, minutes, steps;
    var where = c.chain + (p.chains.length > 1 ? ' (cheapest of its ' + p.chains.length + ' chains)' : '');
    var setup = 'Fund a fresh wallet on ' + where + ' with ' + usd(cap) + ' in USDC plus ' + usd(Math.max(1, gas * 12)) + ' of gas; bridging in costs about ' + usd(onL1 ? 6 : 0.5) + ' and takes 15 minutes.';
    if (f === 'DEX') {
      txs = 2 + 3 * W + 4; fees = 3 * W * 150 * 0.003; minutes = 30 + W * 20;
      steps = [setup,
        'Week 1: put ' + usd(cap * 0.6) + ' into ' + p.name + "'s deepest stable or ETH pool as LP; 2 transactions, about " + usd(2 * gas) + ' gas, 10 minutes.',
        'Every week for ' + W + ' weeks: make 3 swaps of ~$150 through ' + p.name + ' in its main pairs (pool fees ~0.3%, about ' + usd(3 * 150 * 0.003) + ' a week), 5 minutes each.',
        'Every 4 weeks: re-centre the LP range and claim fees (2 transactions, ' + usd(2 * gas) + '); volume plus liquidity-days are what points programs on DEXs usually count.'];
    } else if (f === 'Lending') {
      txs = 4 + 8; fees = cap * 0.3 * 0.02 * W / 52; minutes = 20 + W * 5;
      steps = [setup,
        'Supply ' + usd(cap) + ' of a blue-chip asset to ' + p.name + ', then borrow 30% of it in a stablecoin to create utilisation (approve, supply, borrow: 3 transactions, ' + usd(3 * gas) + ').',
        'Keep the health factor above 2.0; the borrow costs roughly a 2% APR spread, about ' + usd(cap * 0.3 * 0.02 * W / 52) + ' over ' + W + ' weeks. Check it weekly, 5 minutes.',
        'Every 2 weeks repay and re-borrow a slice so the account shows steady activity (8 transactions over the plan, ' + usd(8 * gas) + ').'];
    } else if (f === 'Perps') {
      txs = 2 + 4 * W; fees = 4 * W * 1000 * 0.0005; minutes = 30 + W * 15;
      steps = [setup,
        'Deposit ' + usd(cap * 0.5) + ' as margin on ' + p.name + ' and keep the rest as a buffer; 2 transactions, 10 minutes.',
        'Twice a week open and close a $1,000-notional position at 2x or less (taker fee ~0.05% a side, about ' + usd(4 * 1000 * 0.0005) + ' a week plus funding); 15 minutes a week.',
        'Prefer delta-neutral: pair each long with a short on another venue, so the plan buys volume, not price risk. Stop if weekly funding exceeds the fee budget.'];
    } else if (f === 'Staking') {
      txs = 6; fees = cap * 0.001; minutes = 30 + W * 3;
      steps = [setup,
        'Stake ' + usd(cap) + ' through ' + p.name + ' and hold the receipt token (approve + stake: 2 transactions, ' + usd(2 * gas) + ').',
        'Re-deploy the receipt token where it earns a second layer (a lending market or an LP) so the same capital counts twice; 2 transactions, 15 minutes.',
        'Hold for the full ' + W + ' weeks: unbonding queues can take 7 to 21 days, so leave that time before you need the funds. Exit slippage is about 0.1% (' + usd(cap * 0.001) + ').'];
    } else if (f === 'Bridge') {
      txs = 2 * W; fees = 2 * W * 300 * 0.0005; minutes = 15 + W * 10;
      steps = [setup,
        'Every week bridge ~$300 across two of its supported chains and back with ' + p.name + ' (bridge fee ~0.05%, about ' + usd(2 * 300 * 0.0005) + ' a week); 10 minutes.',
        'Vary routes and amounts and use at least 3 chains over the plan; bridges that airdrop usually weight distinct chains and months active, not raw size.'];
    } else if (f === 'Stable') {
      txs = 6; fees = cap * 0.5 * 0.05 * W / 52; minutes = 20 + W * 3;
      steps = [setup,
        'Mint or buy ' + p.name + "'s stablecoin with " + usd(cap * 0.5) + ' (at a 200% collateral ratio if minting; stability fee ~5% APR, about ' + usd(cap * 0.5 * 0.05 * W / 52) + ' over the plan).',
        'Put the stablecoin in its main liquidity pool or savings module and leave it there; 2 transactions, ' + usd(2 * gas) + ', 10 minutes.',
        'Watch the peg weekly (3 minutes); exit if it trades below $0.98 for more than a day.'];
    } else if (f === 'RWA') {
      txs = 4; fees = cap * 0.005 * W / 52; minutes = 120 + W * 2;
      steps = [setup,
        'Complete ' + p.name + "'s onboarding: most tokenised-asset issuers require KYC or accreditation, typically 1 to 3 days and about 2 hours of paperwork.",
        'Subscribe with ' + usd(cap) + ' (check its minimum ticket first); management fees run ~0.5% a year, about ' + usd(cap * 0.005 * W / 52) + ' over ' + W + ' weeks.',
        'Hold through the plan; RWA rewards, where they exist, follow balance-days, so early and steady beats large and late.'];
    } else { // Yield, Infra, Other: the protocol's main deposit action
      txs = 6; fees = cap * 0.06 * W / 52 * 0.1; minutes = 20 + W * 2;
      steps = [setup,
        'Deposit ' + usd(cap) + ' into ' + p.name + "'s largest vault or main product (approve + deposit: 2 transactions, " + usd(2 * gas) + ', 10 minutes).',
        'Top up 3 times over ' + W + ' weeks rather than once: balance-days and number of active weeks are what points programs usually count. A 10% performance fee on ~6% yield costs about ' + usd(fees) + '.',
        'Withdraw only after the plan ends or if TVL drops more than 30% in a month; 1 transaction, ' + usd(gas) + '.'];
    }
    var gasUsd = txs * gas, cost = gasUsd + fees, hours = minutes / 60;
    // Expected drop: share of supply x your slice of the TVL x the slice of the reward period you were active.
    var drop = impliedUsd * K.dropShare * (cap / (p.tvl_usd + cap)) * (W / 52) / K.activityYears;
    steps.push('Budget: ' + usd(cap) + ' working capital, about ' + usd(cost) + ' in gas and fees and ' + round(hours, 1) + ' hours over ' + W + ' weeks. DefiLlama records no token for ' + p.name + ': confirm any points program on its own site before depositing.');
    return { chain: c.chain, gas_per_tx: gas, capital_usd: cap, txs: txs, gas_usd: round(gasUsd, 2), fees_usd: round(fees, 2), cost_usd: round(cost, 2), hours: round(hours, 1), weeks: W, est_drop_usd: round(drop, 2), steps: steps };
  }

  // ---- 6. The board --------------------------------------------------------------------------------------------
  function build(snapshot) {
    var asOf = day(snapshot.as_of), watch = {};
    snapshot.watchlist.forEach(function (s) { watch[s] = true; });
    var m = comparables(snapshot.protocols);
    var rows = [], excluded = [];
    snapshot.protocols.forEach(function (p) {
      if (recordsToken(p)) return;
      var why = exclusion(p, watch);
      if (why) { excluded.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: why }); return; }
      var f = family(p), fm = m.families[f];
      var months = p.listed_at ? Math.max(0, (asOf - day(p.listed_at)) / 30.44) : null;
      var growth = p.change_7d === null ? 1 : clamp(1 + K.growthBeta * p.change_7d / 100, K.growthClamp[0], K.growthClamp[1]);
      var runway = months === null ? K.runwayUnknown : K.runwayFloor + (K.runwayCap - K.runwayFloor) * Math.min(months, K.runwayMonths) / K.runwayMonths;
      var implied = Math.max(1, Math.round(p.tvl_usd * fm.multiple * growth * runway));
      rows.push({ p: p, f: f, months: months, growth: growth, runway: runway, implied: implied });
    });
    // Rank by implied value, ties to slug: rank 1 is the most valuable.
    rows.sort(function (a, b) { return b.implied - a.implied || bySlug(a.p, b.p); });
    var logV = rows.map(function (r) { return Math.log10(r.implied); }), logT = rows.map(function (r) { return Math.log10(r.p.tvl_usd); });
    var vMin = Math.min.apply(null, logV), vMax = Math.max.apply(null, logV), tMin = Math.min.apply(null, logT), tMax = Math.max.apply(null, logT);
    var out = rows.map(function (r, i) {
      var p = r.p, f = r.f, mo = r.months;
      var value = (logV[i] - vMin) / (vMax - vMin || 1);
      var traction = (logT[i] - tMin) / (tMax - tMin || 1);
      var prop = CAT_PROPENSITY[p.category] !== undefined ? CAT_PROPENSITY[p.category] : PROPENSITY[f];
      // Runway sweet spot: 6-30 months live with no token. Brand new is unproven; 4+ years tokenless may never launch.
      var runwayFit = mo === null ? 0.5 : mo < 6 ? 0.4 + 0.6 * mo / 6 : mo <= 30 ? 1 : Math.max(0.3, 1 - (mo - 30) / 36);
      var momentum = p.change_7d === null ? 0.5 : clamp(0.5 + p.change_7d / 40, 0, 1);
      var multichain = Math.min(1, p.chains.length / 4);
      var airdrop = 0.35 * prop + 0.25 * runwayFit + 0.2 * momentum + 0.1 * traction + 0.1 * multichain;
      var plan = farmPlan(p, f, r.implied);
      var access = plan.gas_per_tx >= 1 ? 0.55 : 1;
      var clarity = CAT_CLARITY[p.category] !== undefined ? CAT_CLARITY[p.category] : CLARITY[f];
      var farm = 0.6 * clarity + 0.4 * access;
      var score = 100 * (K.weights.value * value + K.weights.airdrop * airdrop + K.weights.farm * farm);
      var fm = m.families[f];
      return {
        rank: i + 1, slug: p.slug, name: p.name, category: p.category, family: f, chains: p.chains,
        tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, months_tokenless: mo === null ? null : round(mo, 1),
        on_watchlist: !!watch[p.slug], implied_value_usd: r.implied, method: 'tvl x family mcap/tvl median',
        valuation: { multiple: round(fm.multiple, 4), family_median: round(fm.median, 4), family_comps: fm.n, global_median: round(m.global, 4), growth_factor: round(r.growth, 4), runway_factor: round(r.runway, 4) },
        scores: { value: round(value, 4), airdrop: round(airdrop, 4), farm: round(farm, 4), momentum: round(momentum, 4), runway_fit: round(runwayFit, 4), propensity: prop, traction: round(traction, 4) },
        airdrop_likelihood: round(airdrop, 4), farmability: round(farm, 4), priority_score: round(score, 2),
        farm: plan, farm_steps: plan.steps,
        reasoning: '#' + (i + 1) + ' by implied value: ' + usd(p.tvl_usd) + ' TVL x ' + round(fm.multiple, 3) + ' (' + f + ' mcap/TVL, ' + fm.n + ' traded comps) x ' + round(r.growth, 2) + ' growth x ' + round(r.runway, 2) + ' runway = ' + usd(r.implied) + '. ' +
          (mo === null ? 'Listing date unknown' : round(mo, 0) + ' months tracked with no token recorded') + ', TVL ' + (p.change_7d === null ? 'change unreported' : (p.change_7d >= 0 ? '+' : '') + round(p.change_7d, 1) + '% in 7 days') + '.'
      };
    });
    // Priority rank: the composite, ties to implied value then slug.
    out.slice().sort(function (a, b) { return b.priority_score - a.priority_score || b.implied_value_usd - a.implied_value_usd || bySlug(a, b); })
      .forEach(function (r, i) { r.priority_rank = i + 1; });
    excluded.sort(bySlug);
    return {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
      counts: { protocols: snapshot.protocols.length, traded: snapshot.protocols.filter(recordsToken).length, comps: m.comps.length, board: out.length, watchlist: snapshot.watchlist.length, excluded: excluded.length },
      constants: K, global_multiple: round(m.global, 4), families: m.families, comps: m.comps, rows: out, excluded: excluded
    };
  }

  var api = { build: build, usd: usd, FAMILIES: FAMILIES, K: K };
  root.RadarModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
