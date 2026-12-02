/* Token Launch Radar: the valuation, token-odds and farm model (engine v2).
 * One file, two runtimes: main.ts runs it in Node (node:vm) to write board.json; the page runs the same file on the
 * same snapshot, so every figure on screen is refitted in the browser. Nothing is hand-tuned to a protocol name:
 *  - value: ln(mcap/TVL) of the traded protocols, ridge regression; a term is kept only if it lowers the error both
 *    leave-one-out and on a time split (fit on older listings, test on newer). A placebo term must fail.
 *  - odds: logistic regression of "records a token" over every non-CEX protocol, same two tests, Brier score.
 *  - range: P10/P25/P75/P90 from out-of-sample residuals, and checked on the time split.
 *  - farm: expected drop = odds x share x value x your slice of TVL x time, minus gas and fees -> a verdict.
 * Deterministic: no clock, no randomness, fixed iteration counts, every sort ends on slug. No network. */
(function (root) {
  'use strict';

  var FAMILY = {
    Dexs: 'DEX', 'Liquidity Manager': 'DEX', Lending: 'Lending', 'Uncollateralized Lending': 'Lending',
    Derivatives: 'Perps', Options: 'Perps', Synthetics: 'Perps', 'Prediction Market': 'Perps', 'Interest Rate Derivatives': 'Perps',
    Yield: 'Yield', 'Yield Aggregator': 'Yield', 'Risk Curators': 'Yield', 'Onchain Capital Allocator': 'Yield', 'Leveraged Farming': 'Yield',
    Farm: 'Yield', 'Basis Trading': 'Yield', Indexes: 'Yield', 'Options Vault': 'Yield', 'Governance Incentives': 'Yield', CeDeFi: 'Yield',
    'Liquid Staking': 'Staking', 'Liquid Restaking': 'Staking', Restaking: 'Staking', 'Staking Pool': 'Staking', 'Restaked BTC': 'Staking',
    'Anchor BTC': 'Staking', 'Decentralized BTC': 'Staking', 'Collateral Markets': 'Staking',
    Bridge: 'Bridge', 'Canonical Bridge': 'Bridge', 'Cross Chain Bridge': 'Bridge',
    CDP: 'Stable', 'CDP Manager': 'Stable', 'Dual-Token Stablecoin': 'Stable', 'Algo-Stables': 'Stable', 'Stablecoin Issuer': 'Stable',
    'Stablecoin Wrapper': 'Stable', 'Reserve Currency': 'Stable',
    RWA: 'RWA', Payments: 'RWA', 'OTC Marketplace': 'RWA', 'Crypto Card Issuer': 'RWA',
    Chain: 'Infra', Privacy: 'Infra', 'AI Agents': 'Infra', 'Decentralized AI': 'Infra'
  };
  var FAMILIES = ['DEX', 'Lending', 'Perps', 'Yield', 'Staking', 'Bridge', 'Stable', 'RWA', 'Infra', 'Other'];
  var K = {
    ridgeFamily: 3,     // L2 penalty on family effects: a family on few comps leans on the pooled fit
    ridgeOdds: 1,       // L2 penalty on the odds model's slopes
    folds: 10,          // odds model cross-validation folds (row i in fold i mod 10, rows in slug order)
    testShare: 1 / 3,   // time split: the newest third of listings is the test set
    irls: 14,           // fixed Newton steps for the logistic fit
    dropShare: 0.07,    // share of supply airdropped to users at launch
    weeks: 12,          // farm horizon
    farmNet: 25, farmHour: 20, // verdict: Farm needs >= $25 net and >= $20 per hour of your time
    deposit: 10000      // default plan size; the page's slider changes it (gas and hours are fixed, so size amortises them)
  };
  var TERMS = ['size', 'family', 'growth', 'age', 'chains'];
  var TERM_LABEL = { size: 'size curve, ln TVL', family: 'family effect, ridge ' + K.ridgeFamily, growth: '7-day TVL growth', age: 'years tracked', chains: 'chain count, ln', placebo: 'placebo: slug hash (must fail)' };
  var EXCLUDE_CATEGORY = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];
  var EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
  var VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  var DERIVATIVE_WORD = /(^|[^A-Za-z])(wrapped|staked|staking)([^A-Za-z]|$)/i;
  var GAS = { Solana: 0.01, Ripple: 0.01, Stellar: 0.01, Algorand: 0.01, Polygon: 0.02, Sui: 0.02, Aptos: 0.02, Base: 0.03, Arbitrum: 0.03, Optimism: 0.03, Sonic: 0.03, Monad: 0.03, 'Hyperliquid L1': 0.03, Unichain: 0.03, Ink: 0.03, Plasma: 0.03, Linea: 0.04, Scroll: 0.04, Mantle: 0.04, Katana: 0.04, Berachain: 0.04, TON: 0.05, Binance: 0.06, Avalanche: 0.08, Tron: 1.2, Bitcoin: 2, Ethereum: 3 };

  // ---- helpers ----
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function sorted(xs) { return xs.slice().sort(function (a, b) { return a - b; }); }
  function quantile(xs, q) { var s = sorted(xs), i = q * (s.length - 1), lo = Math.floor(i); return lo + 1 < s.length ? s[lo] + (i - lo) * (s[lo + 1] - s[lo]) : s[lo]; }
  function median(xs) { return quantile(xs, 0.5); }
  function mean(xs) { var t = 0; for (var i = 0; i < xs.length; i++) t += xs[i]; return t / xs.length; }
  function day(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }
  function round(x, d) { var f = Math.pow(10, d); return Math.round(x * f) / f; }
  function bySlug(a, b) { return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0; }
  function trim(v) { return v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10); }
  function usd(x) {
    var a = Math.abs(x), s = x < 0 ? '-$' : '$';
    return a >= 1e9 ? s + trim(a / 1e9) + 'B' : a >= 1e6 ? s + trim(a / 1e6) + 'M' : a >= 1e4 ? s + trim(a / 1e3) + 'K' : a >= 100 ? s + Math.round(a) : s + Math.round(a * 100) / 100;
  }
  function fnv(str) { var h = 0x811c9dc5; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); }
  function family(p) { return FAMILY[p.category] || 'Other'; }
  function recordsToken(p) { return p.gecko_id !== null || p.symbol !== null; }
  function exclusion(p, watch) {
    if (watch[p.slug]) return null; // the house watchlist is the floor: always ranked
    if (EXCLUDE_CATEGORY.indexOf(p.category) >= 0) return p.category === 'CEX' ? 'exchange' : /Bridge/.test(p.category) ? 'bridge' : 'liquid staking';
    if (VERSIONED.test(p.name) || DERIVATIVE_WORD.test(p.name)) return 'versioned or wrapped';
    for (var i = 0; i < EXCHANGES.length; i++) if (p.name.indexOf(EXCHANGES[i]) === 0) return 'exchange';
    return null;
  }

  // ---- linear algebra: small dense systems, solved exactly the same way every run ----
  function solve(A, b) {
    var n = b.length, M = A.map(function (r, i) { return r.concat([b[i]]); });
    for (var c = 0; c < n; c++) {
      var piv = c;
      for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      var t = M[c]; M[c] = M[piv]; M[piv] = t;
      for (r = c + 1; r < n; r++) { var f = M[r][c] / M[c][c]; for (var k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    var x = new Array(n);
    for (r = n - 1; r >= 0; r--) { var s = M[r][n]; for (k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
    return x;
  }
  function dot(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
  function normal(X, w, pen) { // X'WX + diag(pen)
    var p = pen.length, A = [];
    for (var i = 0; i < p; i++) { A.push(new Array(p).fill(0)); A[i][i] = pen[i]; }
    for (var r = 0; r < X.length; r++) { var x = X[r], wr = w ? w[r] : 1; for (i = 0; i < p; i++) { var xi = x[i] * wr; if (xi) for (var j = i; j < p; j++) A[i][j] += xi * x[j]; } }
    for (i = 0; i < p; i++) for (var j2 = 0; j2 < i; j2++) A[i][j2] = A[j2][i];
    return A;
  }
  function ridge(X, y, pen) {
    var b = new Array(pen.length).fill(0);
    for (var r = 0; r < X.length; r++) for (var i = 0; i < b.length; i++) b[i] += X[r][i] * y[r];
    return solve(normal(X, null, pen), b);
  }
  function sigmoid(z) { return 1 / (1 + Math.exp(-z)); }
  function logistic(X, y, pen) { // penalised Newton (IRLS), a fixed number of steps
    var p = pen.length, beta = new Array(p).fill(0);
    for (var it = 0; it < K.irls; it++) {
      var w = [], g = beta.map(function (bj, j) { return -pen[j] * bj; });
      for (var r = 0; r < X.length; r++) { var mu = sigmoid(dot(X[r], beta)); w.push(mu * (1 - mu) + 1e-9); for (var j = 0; j < p; j++) g[j] += X[r][j] * (y[r] - mu); }
      var step = solve(normal(X, w, pen), g);
      for (j = 0; j < p; j++) beta[j] += step[j];
    }
    return beta;
  }

  // ---- features and the design matrix ----
  function features(p, ctx) {
    var h = parseInt(fnv('placebo:' + p.slug), 16) / 4294967296;
    return {
      size: Math.log(p.tvl_usd) - ctx.lnTvl,
      growth: p.change_7d === null ? 0 : clamp(p.change_7d, -50, 50) / 100,
      age: p.listed_at ? (ctx.asOf - day(p.listed_at)) / 365.25 : ctx.ageMedian,
      chains: Math.log(p.chains.length || 1),
      placebo: h - 0.5,
      family: family(p), listed: p.listed_at || '0000-00-00', slug: p.slug
    };
  }
  function design(rows, terms, famPen, slopePen) {
    var pen = [0], X;
    terms.forEach(function (t) { if (t === 'family') FAMILIES.forEach(function () { pen.push(famPen); }); else pen.push(slopePen); });
    X = rows.map(function (r) {
      var x = [1];
      terms.forEach(function (t) { if (t === 'family') FAMILIES.forEach(function (f) { x.push(r.f.family === f ? 1 : 0); }); else x.push(r.f[t]); });
      return x;
    });
    return { X: X, pen: pen };
  }
  function fit(kind, rows, terms) {
    var d = design(rows, terms, K.ridgeFamily, kind === 'value' ? 1e-6 : K.ridgeOdds), y = rows.map(function (r) { return r.y; });
    var beta = kind === 'value' ? ridge(d.X, y, d.pen) : logistic(d.X, y, d.pen);
    var g = function (r) { var z = dot(design([r], terms, 0, 0).X[0], beta); return kind === 'value' ? z : sigmoid(z); };
    g.coef = { intercept: round(beta[0], 4) }; // the slopes of the continuous terms (family effects stay in beta)
    var j = 1; terms.forEach(function (t) { if (t === 'family') j += FAMILIES.length; else g.coef[t] = round(beta[j++], 4); });
    return g;
  }
  function loss(kind, pred, y) { return kind === 'value' ? Math.abs(pred - y) : (pred - y) * (pred - y); }
  function summary(kind, xs) { return kind === 'value' ? median(xs) : mean(xs); }

  /** Out-of-sample error of a term set: cross-validated (leave-one-out for value, 10-fold for odds) and time split. */
  function evaluate(kind, rows, terms) {
    var cvLoss = [], resid = [], folds = kind === 'value' ? rows.length : K.folds;
    for (var k = 0; k < folds; k++) {
      var train = rows.filter(function (r, i) { return i % folds !== k; }), test = rows.filter(function (r, i) { return i % folds === k; });
      var f = fit(kind, train, terms);
      test.forEach(function (r) { var pr = f(r); cvLoss.push(loss(kind, pr, r.y)); resid.push(r.y - pr); });
    }
    var byTime = rows.slice().sort(function (a, b) { return a.f.listed < b.f.listed ? -1 : a.f.listed > b.f.listed ? 1 : bySlug(a.f, b.f); });
    var cut = Math.round(byTime.length * (1 - K.testShare)), old = byTime.slice(0, cut), recent = byTime.slice(cut), ft = fit(kind, old, terms);
    var tLoss = recent.map(function (r) { return loss(kind, ft(r), r.y); });
    return { cv: summary(kind, cvLoss), time: summary(kind, tLoss), resid: resid, old: old, recent: recent, ft: ft };
  }
  /** Forward selection in a fixed order; then the placebo, which a sound procedure must reject. */
  function select(kind, rows) {
    var kept = [], base = evaluate(kind, rows, []), cur = base, steps = [{ term: 'baseline', cv: base.cv, time: base.time, kept: true }];
    TERMS.concat(['placebo']).forEach(function (t) {
      var e = evaluate(kind, rows, kept.concat([t])), better = e.cv < cur.cv && e.time < cur.time;
      steps.push({ term: t, cv: e.cv, time: e.time, kept: better && t !== 'placebo', passed: better });
      if (better && t !== 'placebo') { kept.push(t); cur = e; }
    });
    steps.forEach(function (s) { s.label = TERM_LABEL[s.term] || 'flat ' + (kind === 'value' ? 'median multiple' : 'base rate'); s.cv = round(s.cv, 4); s.time = round(s.time, 4); });
    return { kept: kept, steps: steps, base: base, best: cur, predict: fit(kind, rows, kept) };
  }

  // ---- farm plan: concrete costed steps and a verdict ----
  function cheapest(chains) {
    var best = null, g = Infinity;
    chains.forEach(function (c) { var x = GAS[c] === undefined ? 0.1 : GAS[c]; if (x < g) { g = x; best = c; } });
    return { chain: best || 'its main chain', gas: best ? g : 0.1 };
  }
  function plan(r, opt) {
    opt = opt || {};
    var c = cheapest(r.chains), gas = c.gas, W = opt.weeks || K.weeks, share = opt.dropShare || K.dropShare;
    var cap = opt.deposit || K.deposit, f = r.family, nm = r.name, txs, fees, min, act;
    if (f === 'DEX') { txs = 6 + 3 * W; fees = 3 * W * 150 * 0.003; min = 30 + 20 * W;
      act = ['Put ' + usd(cap * 0.6) + ' into ' + nm + "'s deepest pool as LP: 2 transactions, about " + usd(2 * gas) + ' gas, 10 minutes.',
        'Each week for ' + W + ' weeks make 3 swaps of ~$150 in its main pairs (0.3% pool fee, about ' + usd(1.35) + ' a week), 5 minutes each; re-centre the LP every 4 weeks.'];
    } else if (f === 'Lending') { txs = 12; fees = cap * 0.3 * 0.02 * W / 52; min = 20 + 5 * W;
      act = ['Supply ' + usd(cap) + ' to ' + nm + ' and borrow 30% of it in a stablecoin (3 transactions, ' + usd(3 * gas) + '); keep the health factor above 2.0.',
        'The borrow costs about a 2% APR spread, ' + usd(cap * 0.3 * 0.02 * W / 52) + ' over ' + W + ' weeks; every 2 weeks repay and re-borrow a slice, 5 minutes a week.'];
    } else if (f === 'Perps') { txs = 2 + 4 * W; fees = 4 * W * 1000 * 0.0005; min = 30 + 15 * W;
      act = ['Deposit ' + usd(cap * 0.5) + ' as margin on ' + nm + ' and keep the rest as a buffer: 2 transactions, 10 minutes.',
        'Twice a week open and close a $1,000-notional position at 2x or less, hedged on another venue (taker fee ~0.05% a side, $2 a week plus funding), 15 minutes a week.'];
    } else if (f === 'Bridge') { txs = 2 * W; fees = 2 * W * 300 * 0.0005; min = 15 + 10 * W;
      act = ['Each week bridge ~$300 across two of its chains and back with ' + nm + ' (fee ~0.05%, $0.3 a week), 10 minutes.',
        'Use at least 3 chains over the plan and vary amounts: bridge drops usually weight distinct chains and months active.'];
    } else if (f === 'RWA') { txs = 4; fees = cap * 0.005 * W / 52; min = 120 + 2 * W;
      act = ['Complete ' + nm + "'s onboarding (KYC or accreditation is common): 1 to 3 days, about 2 hours of paperwork.",
        'Subscribe with ' + usd(cap) + ' after checking its minimum ticket; ~0.5% a year in fees, ' + usd(cap * 0.005 * W / 52) + ' over ' + W + ' weeks. Hold: rewards follow balance-days.'];
    } else { txs = 6; fees = cap * 0.06 * 0.1 * W / 52; min = 20 + 2 * W;
      act = ['Deposit ' + usd(cap) + ' into ' + nm + "'s largest vault or main product (approve + deposit: 2 transactions, " + usd(2 * gas) + ', 10 minutes).',
        'Top up 3 times over ' + W + ' weeks rather than once (balance-days and active weeks are what points usually count); a 10% performance fee on ~6% yield costs ' + usd(fees) + '.'];
    }
    var cost = txs * gas + fees, hours = min / 60;
    var drop = share * r.implied_value_usd * (cap / (r.tvl_usd + cap)) * (W / 52); // if a token launches, your slice of a year-long drop
    var ev = r.token_odds * drop, net = ev - cost, perHour = net / hours;
    var verdict = net >= K.farmNet && perHour >= K.farmHour ? 'Farm' : net > 0 ? 'Marginal' : 'Skip';
    var steps = ['Fund a fresh wallet on ' + c.chain + (r.chains.length > 1 ? ' (cheapest of its ' + r.chains.length + ' chains)' : '') + ' with ' + usd(cap) + ' in USDC plus ' + usd(Math.max(1, gas * 12)) + ' of gas; bridging in takes about 15 minutes.']
      .concat(act, ['Exit if TVL falls 30% in a month or a token launches with no retro rewards: 1 transaction, ' + usd(gas) + '. DefiLlama records no token for ' + nm + '; confirm any points program on its own site first.',
        'Verdict ' + verdict + ': ' + usd(cap) + ' for ' + W + ' weeks costs ' + usd(cost) + ' and ' + round(hours, 1) + ' h; expected drop ' + usd(ev) + ' (' + Math.round(r.token_odds * 100) + '% odds x ' + usd(drop) + ' if it launches), net ' + usd(net) + ', ' + usd(perHour) + '/h.']);
    return { verdict: verdict, chain: c.chain, gas_per_tx: gas, capital_usd: cap, weeks: W, txs: txs, cost_usd: round(cost, 2), hours: round(hours, 1), drop_if_launch_usd: round(drop, 2), ev_usd: round(ev, 2), net_usd: round(net, 2), net_per_hour_usd: round(perHour, 2), steps: steps };
  }

  // ---- the board ----
  function build(snapshot) {
    var asOf = day(snapshot.as_of), watch = {}, P = snapshot.protocols;
    snapshot.watchlist.forEach(function (s) { watch[s] = true; });
    var ages = P.filter(function (p) { return p.listed_at; }).map(function (p) { return (asOf - day(p.listed_at)) / 365.25; });
    var ctx = { asOf: asOf, ageMedian: median(ages), lnTvl: median(P.map(function (p) { return Math.log(p.tvl_usd); })) };
    var all = P.map(function (p) { return { p: p, f: features(p, ctx) }; });

    // Value model on traded comparables: y = ln(mcap / TVL).
    var comps = all.filter(function (r) { return recordsToken(r.p) && r.p.mcap_usd > 0 && r.p.category !== 'CEX'; });
    comps.forEach(function (r) { r.y = Math.log(r.p.mcap_usd / r.p.tvl_usd); });
    var V = select('value', comps);
    var q = [0.1, 0.25, 0.75, 0.9].map(function (x) { return quantile(V.best.resid, x); });
    // Is the printed range honest? Quantiles from the older listings' own leave-one-out residuals, scored on the newer.
    var oldLoo = evaluate('value', V.best.old, V.kept).resid, oq = [0.1, 0.25, 0.75, 0.9].map(function (x) { return quantile(oldLoo, x); });
    var in50 = 0, in80 = 0;
    V.best.recent.forEach(function (r) { var e = r.y - V.best.ft(r); if (e >= oq[1] && e <= oq[2]) in50++; if (e >= oq[0] && e <= oq[3]) in80++; });

    // Token odds on every non-CEX protocol: y = 1 when its record carries a token.
    var pop = all.filter(function (r) { return r.p.category !== 'CEX'; });
    pop.forEach(function (r) { r.y = recordsToken(r.p) ? 1 : 0; });
    var O = select('odds', pop), baseRate = mean(pop.map(function (r) { return r.y; }));

    var rows = [], excluded = [], groups = {};
    function count(g) { groups[g] = (groups[g] || 0) + 1; }
    all.forEach(function (r) {
      var p = r.p;
      if (p.category === 'CEX') return count('Out · exchange');
      if (recordsToken(p)) return count(p.mcap_usd > 0 ? 'Token trades · priced comp' : 'Token recorded · no market cap');
      var why = exclusion(p, watch);
      if (why) { count('Out · ' + why); excluded.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: why }); return; }
      count(watch[p.slug] ? 'Ranked · watchlist' : 'Ranked · early');
      var lnm = V.predict(r), m = Math.exp(lnm);
      rows.push({ p: p, f: r.f, m: m, implied: Math.max(1, Math.round(p.tvl_usd * m)), odds: O.predict(r) });
    });
    rows.sort(function (a, b) { return b.implied - a.implied || bySlug(a.p, b.p); });
    var out = rows.map(function (x, i) {
      var p = x.p, mo = p.listed_at ? (asOf - day(p.listed_at)) / 30.44 : null;
      var row = {
        rank: i + 1, slug: p.slug, name: p.name, category: p.category, family: x.f.family, chains: p.chains,
        tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, months_tokenless: mo === null ? null : round(mo, 1),
        on_watchlist: !!watch[p.slug], implied_value_usd: x.implied, multiple: round(x.m, 4),
        range_usd: { p10: Math.round(x.implied * Math.exp(q[0])), p25: Math.round(x.implied * Math.exp(q[1])), p75: Math.round(x.implied * Math.exp(q[2])), p90: Math.round(x.implied * Math.exp(q[3])) },
        token_odds: round(x.odds, 4), method: 'fitted ln(mcap/TVL): ' + (V.kept.join(' + ') || 'flat median')
      };
      row.farm = plan(row);
      row.farm_steps = row.farm.steps;
      row.reasoning = '#' + (i + 1) + ' by value if a token launches: ' + usd(p.tvl_usd) + ' TVL x fitted ' + round(x.m, 3) + 'x mcap/TVL = ' + usd(x.implied) +
        ' (P25-P75 ' + usd(row.range_usd.p25) + '-' + usd(row.range_usd.p75) + '). Peers like it record a token ' + Math.round(x.odds * 100) + '% of the time; at the default plan the farm verdict is ' + row.farm.verdict + '.';
      return row;
    });
    var check = fnv(out.map(function (r) { return r.rank + ':' + r.slug + ':' + r.implied_value_usd; }).join('|'));
    var groupList = Object.keys(groups).sort().map(function (g) { return { group: g, n: groups[g] }; });
    var verdicts = { Farm: 0, Marginal: 0, Skip: 0 }; out.forEach(function (r) { verdicts[r.farm.verdict]++; });
    return {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, constants: K,
      counts: { protocols: P.length, traded: P.filter(recordsToken).length, comps: comps.length, odds_population: pop.length, board: out.length, watchlist: snapshot.watchlist.length, excluded: excluded.length },
      value: { kept: V.kept, coef: V.predict.coef, steps: V.steps, miss_cv: round(Math.exp(V.best.cv), 3), miss_time: round(Math.exp(V.best.time), 3), flat_cv: round(Math.exp(V.base.cv), 3), flat_time: round(Math.exp(V.base.time), 3), resid_q: q.map(function (x) { return round(x, 4); }), in50: round(in50 / V.best.recent.length, 3), in80: round(in80 / V.best.recent.length, 3), tested: V.best.recent.length },
      odds: { kept: O.kept, coef: O.predict.coef, steps: O.steps, brier_cv: round(O.best.cv, 4), brier_time: round(O.best.time, 4), base_cv: round(O.base.cv, 4), base_time: round(O.base.time, 4), base_rate: round(baseRate, 4) },
      comps: comps.map(function (r) { return { slug: r.p.slug, name: r.p.name, symbol: r.p.symbol, family: r.f.family, tvl_usd: r.p.tvl_usd, mcap_usd: r.p.mcap_usd, multiple: round(Math.exp(r.y), 4), fitted: round(Math.exp(V.predict(r)), 4) }; }).sort(bySlug),
      accounting: groupList, verdicts: verdicts, total_implied_usd: out.reduce(function (a, r) { return a + r.implied_value_usd; }, 0), checksum: check,
      rows: out, excluded: excluded.sort(bySlug)
    };
  }

  root.RadarModel = { build: build, plan: plan, usd: usd, FAMILIES: FAMILIES, K: K };
})(typeof window !== 'undefined' ? window : globalThis);
