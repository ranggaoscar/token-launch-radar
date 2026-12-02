/* Token Launch Radar: the page. Refits the whole model from the snapshot with model.js, checks the result against
 * the board main.ts wrote (window.BOARD_CHECK), then renders the evidence, the 758-protocol ledger, the board, a
 * detail drawer per protocol, the traded comparables and what was set aside. State lives in the URL hash. No network. */
(function () {
  'use strict';
  var M = window.RadarModel, usd = M.usd, $ = function (id) { return document.getElementById(id); };
  if (!window.SNAPSHOT) { $('meta').textContent = 'data.js not found: run main.ts and open out/dashboard/index.html'; return; }
  var R = M.build(window.SNAPSHOT), rows = R.rows, bySlug = {}, B = window.BOARD_CHECK || {}, c = R.counts, V = R.value, O = R.odds;
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
  function pct(x) { return x === null ? '<span class="dim">n/a</span>' : '<span class="' + (x >= 0 ? 'up' : 'down') + '">' + (x >= 0 ? '+' : '') + x.toFixed(1) + '%</span>'; }
  function mo(x) { return x === null ? 'n/a' : x < 12 ? Math.round(x) + ' mo' : (x / 12).toFixed(1) + ' y'; }
  function pc(x) { return Math.round(x * 100) + '%'; }
  function vtag(v) { return '<span class="vd ' + v + '">' + v + '</span>'; }

  // ---- state <-> hash ----
  var S = { tab: 'board', fam: '', chain: '', tier: '', verdict: '', q: '', sort: 'rank', dir: 'asc', p: '', dep: '', share: '', wk: '' };
  location.hash.slice(1).split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0 && kv.slice(0, i) in S) S[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  function writeHash() {
    var d = { tab: 'board', sort: 'rank', dir: 'asc' }, parts = [];
    Object.keys(S).forEach(function (k) { if (S[k] && S[k] !== d[k]) parts.push(k + '=' + encodeURIComponent(S[k])); });
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname);
  }
  function opts() { return { deposit: +S.dep || M.K.deposit, dropShare: (+S.share || Math.round(M.K.dropShare * 100)) / 100, weeks: +S.wk || M.K.weeks }; }
  function replan() { var o = opts(); rows.forEach(function (r) { r.farm = M.plan(r, o); }); }

  // ---- header, evidence tiles, ledger, integrity ----
  $('meta').textContent = 'DefiLlama snapshot ' + R.as_of + ' · ' + c.protocols + ' protocols · value and odds refitted in this browser';
  function tiles() {
    var vc = { Farm: 0, Marginal: 0, Skip: 0 }; rows.forEach(function (r) { vc[r.farm.verdict]++; });
    var placebo = V.steps[V.steps.length - 1].passed || O.steps[O.steps.length - 1].passed;
    $('kpis').innerHTML = [
      ['Value miss, out of sample', '×' + V.miss_time.toFixed(2), 'newer listings · flat median ×' + V.flat_time.toFixed(2) + '<br>leave-one-out ×' + V.miss_cv.toFixed(2) + ' vs ×' + V.flat_cv.toFixed(2)],
      ['Is the range honest?', pc(V.in50) + ' · ' + pc(V.in80), 'of ' + V.tested + ' newer comps inside P25–P75 · P10–P90 (stated 50% · 80%)'],
      ['Token odds, Brier', O.brier_time.toFixed(3), 'vs ' + O.base_time.toFixed(3) + ' base rate on newer listings · ' + O.brier_cv.toFixed(3) + ' vs ' + O.base_cv.toFixed(3) + ' 10-fold'],
      ['Terms that survived both tests', V.kept.length + ' of 5 · ' + O.kept.length + ' of 5', 'value model · odds model · placebo ' + (placebo ? 'PASSED (warning)' : 'rejected in both')],
      ['Worth farming at this plan', vc.Farm + ' of ' + rows.length, vc.Marginal + ' marginal · ' + vc.Skip + ' skip · ' + usd(opts().deposit) + ' for ' + opts().weeks + ' wk'],
      ['Watchlist ranked', rows.filter(function (r) { return r.on_watchlist; }).length + ' / ' + c.watchlist, 'plus ' + (c.board - c.watchlist) + ' pre-token protocols below the $' + R.floor_usd / 1e6 + 'M floor']
    ].map(function (k) { return '<div class="kpi"><small>' + k[0] + '</small><div>' + k[1] + '</div><p>' + k[2] + '</p></div>'; }).join('');
  }
  var COLORS = { 'Ranked · watchlist': 'var(--watch)', 'Ranked · early': 'var(--val)', 'Token trades · priced comp': '#d9b44a', 'Token recorded · no market cap': '#8a7440', 'Out · exchange': '#4b5563', 'Out · bridge': '#5b6b80', 'Out · liquid staking': '#6b7a90', 'Out · versioned or wrapped': '#3f4a58' };
  function ledger() {
    var order = Object.keys(COLORS), acc = {}, total = 0;
    R.accounting.forEach(function (g) { acc[g.group] = g.n; total += g.n; });
    var bar = order.map(function (g) { return acc[g] ? '<span style="flex:' + acc[g] + ';background:' + COLORS[g] + '" title="' + g + ': ' + acc[g] + '"></span>' : ''; }).join('');
    var legend = order.map(function (g) { return acc[g] ? '<i><b style="background:' + COLORS[g] + '"></b>' + g + ' <em>' + acc[g] + '</em></i>' : ''; }).join('');
    var ranks = rows.every(function (r, i) { return r.rank === i + 1 && (i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd); });
    var checks = [
      [B.rows === rows.length, rows.length + ' of ' + (B.rows || '?') + ' board rows recomputed here'],
      [ranks, 'ranks 1–' + rows.length + ' in order, values never rise'],
      [B.total === R.total_implied_usd, 'total if all launch ' + usd(R.total_implied_usd)],
      [B.checksum === R.checksum, 'checksum ' + R.checksum + (B.checksum === R.checksum ? ' = main.ts' : ' ≠ main.ts ' + B.checksum)],
      [rows.filter(function (r) { return r.on_watchlist; }).length === c.watchlist, 'watchlist ' + c.watchlist + ' of ' + c.watchlist],
      [total === c.protocols, 'ledger ' + total + ' of ' + c.protocols + ' protocols']
    ];
    $('ledger').innerHTML = '<div class="lh"><b>Protocol ledger</b><span>every snapshot protocol in exactly one group</span></div><div class="lbar">' + bar + '</div><div class="leg">' + legend + '</div>' +
      '<div class="chk">' + checks.map(function (x) { return '<span class="' + (x[0] ? 'ok' : 'bad') + '">' + (x[0] ? '✓ ' : '✗ ') + x[1] + '</span>'; }).join('') + '</div>';
  }

  // ---- controls ----
  var famCount = {}, chainCount = {};
  rows.forEach(function (r) { famCount[r.family] = (famCount[r.family] || 0) + 1; r.chains.forEach(function (ch) { chainCount[ch] = (chainCount[ch] || 0) + 1; }); });
  $('fam').innerHTML = '<option value="">All families</option>' + M.FAMILIES.filter(function (f) { return famCount[f]; }).map(function (f) { return '<option value="' + f + '">' + f + ' (' + famCount[f] + ')</option>'; }).join('');
  $('chain').innerHTML = '<option value="">All chains</option>' + Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a] || (a < b ? -1 : 1); })
    .map(function (ch) { return '<option value="' + esc(ch) + '">' + esc(ch) + ' (' + chainCount[ch] + ')</option>'; }).join('');
  function seg(id, key, vals) {
    $(id).innerHTML = vals.map(function (v) { return '<button data-v="' + v[0] + '">' + v[1] + '</button>'; }).join('');
    $(id).onclick = function (e) { var b = e.target.closest('button'); if (b) { S[key] = b.getAttribute('data-v'); writeHash(); renderBoard(); } };
  }
  seg('tier', 'tier', [['', 'All tiers'], ['w', 'Watchlist'], ['e', 'Early']]);
  seg('verdict', 'verdict', [['', 'All verdicts'], ['Farm', 'Farm'], ['Marginal', 'Marginal'], ['Skip', 'Skip']]);

  var COLS = [['rank', '#', 'rk'], ['name', 'Protocol', ''], ['tvl_usd', 'TVL', 'n'], ['change_7d', '7d', 'n'], ['months_tokenless', 'No-token age', 'n hide-s'],
    ['token_odds', 'Token odds', 'n'], ['implied_value_usd', 'If it launches', 'n'], ['p25', 'P25–P75', 'n hide-s'], ['verdict', 'Verdict', ''], ['net', 'Net', 'n'], ['perh', 'Net / h', 'n hide-s']];
  function key(r, k) { return k === 'p25' ? r.range_usd.p25 : k === 'verdict' ? ['Skip', 'Marginal', 'Farm'].indexOf(r.farm.verdict) : k === 'net' ? r.farm.net_usd : k === 'perh' ? r.farm.net_per_hour_usd : r[k]; }
  function visible() {
    var q = S.q.toLowerCase(), d = S.dir === 'asc' ? 1 : -1;
    return rows.filter(function (r) {
      return (!S.fam || r.family === S.fam) && (!S.chain || r.chains.indexOf(S.chain) >= 0) && (!S.verdict || r.farm.verdict === S.verdict) &&
        (S.tier !== 'w' || r.on_watchlist) && (S.tier !== 'e' || !r.on_watchlist) && (!q || (r.name + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { var x = key(a, S.sort), y = key(b, S.sort); if (x === null) x = -Infinity; if (y === null) y = -Infinity; return (x < y ? -1 : x > y ? 1 : 0) * d || a.rank - b.rank; });
  }
  var lvMax = Math.log10(rows[0].implied_value_usd), lvMin = Math.log10(rows[rows.length - 1].implied_value_usd);
  function renderBoard() {
    tiles();
    $('board').tHead.innerHTML = '<tr>' + COLS.map(function (k) { return '<th data-k="' + k[0] + '" class="' + k[2] + (S.sort === k[0] ? ' sorted' + (S.dir === 'asc' ? ' asc' : '') : '') + '">' + k[1] + '</th>'; }).join('') + '</tr>';
    var list = visible();
    $('count').textContent = list.length + ' of ' + rows.length + ' rows · ' + usd(list.reduce(function (a, r) { return a + r.implied_value_usd; }, 0)) + ' if all launch';
    $('board').tBodies[0].innerHTML = list.map(function (r) {
      var w = 4 + Math.round(60 * (Math.log10(r.implied_value_usd) - lvMin) / (lvMax - lvMin)), f = r.farm;
      return '<tr data-s="' + esc(r.slug) + '"' + (S.p === r.slug ? ' class="sel"' : '') + '><td class="rk">' + r.rank + '</td>' +
        '<td class="nm"><b>' + esc(r.name) + '</b><span class="tag ' + (r.on_watchlist ? 'w">watchlist' : 'e">early') + '</span><small>' + r.family + ' · ' + esc(r.category || 'uncategorised') + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</small></td>' +
        '<td class="n">' + usd(r.tvl_usd) + '</td><td class="n">' + pct(r.change_7d) + '</td><td class="n hide-s">' + mo(r.months_tokenless) + '</td>' +
        '<td class="n"><span class="odds"><i style="width:' + pc(r.token_odds) + '"></i></span>' + pc(r.token_odds) + '</td>' +
        '<td class="n"><div class="bar"><span style="width:' + w + 'px"></span><em>' + usd(r.implied_value_usd) + '</em></div></td>' +
        '<td class="n hide-s dim">' + usd(r.range_usd.p25) + '–' + usd(r.range_usd.p75) + '</td><td>' + vtag(f.verdict) + '</td>' +
        '<td class="n ' + (f.net_usd > 0 ? 'up' : 'down') + '">' + usd(f.net_usd) + '</td><td class="n hide-s dim">' + usd(f.net_per_hour_usd) + '</td></tr>';
    }).join('');
    ['tier', 'verdict'].forEach(function (id) { $(id).querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === S[id]); }); });
    $('fam').value = S.fam; $('chain').value = S.chain; $('q').value = S.q;
    var o = opts(); $('dep').value = o.deposit; $('share').value = Math.round(o.dropShare * 100); $('wk').value = o.weeks;
    $('depv').textContent = usd(o.deposit); $('sharev').textContent = Math.round(o.dropShare * 100) + '%'; $('wkv').textContent = o.weeks + ' wk';
  }

  // ---- detail drawer ----
  function rangeSvg(r) {
    var g = r.range_usd, lo = Math.log(g.p10), hi = Math.log(g.p90), x = function (v) { return 45 + 450 * (Math.log(v) - lo) / (hi - lo); };
    return '<svg class="rg" width="100%" height="58" viewBox="0 0 540 58"><line x1="' + x(g.p10) + '" x2="' + x(g.p90) + '" y1="22" y2="22" stroke="var(--line2)" stroke-width="2"/>' +
      '<rect x="' + x(g.p25) + '" y="13" width="' + (x(g.p75) - x(g.p25)) + '" height="18" rx="3" fill="var(--val)" fill-opacity=".3" stroke="var(--val)"/>' +
      '<line x1="' + x(r.implied_value_usd) + '" x2="' + x(r.implied_value_usd) + '" y1="8" y2="36" stroke="var(--hot)" stroke-width="3"/>' +
      [['p10', 'P10'], ['p25', 'P25'], ['p75', 'P75'], ['p90', 'P90']].map(function (k) { return '<text x="' + x(g[k[0]]) + '" y="52" text-anchor="middle">' + k[1] + ' ' + usd(g[k[0]]) + '</text>'; }).join('') + '</svg>';
  }
  function nearComps(r) {
    var lt = Math.log(r.tvl_usd);
    return R.comps.filter(function (x) { return x.family === r.family; }).sort(function (a, b) { return Math.abs(Math.log(a.tvl_usd) - lt) - Math.abs(Math.log(b.tvl_usd) - lt) || (a.slug < b.slug ? -1 : 1); }).slice(0, 4);
  }
  function openDetail(slug) {
    var r = bySlug[slug]; if (!r) return;
    var f = r.farm, nc = nearComps(r);
    $('drawer').innerHTML = '<div class="dh"><div><h2>' + esc(r.name) + '</h2><p>#' + r.rank + ' of ' + rows.length + ' by value if it launches · ' + esc(r.category || 'uncategorised') + ' · ' + esc(r.chains.join(', ')) + ' · tracked ' + mo(r.months_tokenless) + ' with no token recorded</p></div><button class="x" id="close" aria-label="Close">✕</button></div>' +
      '<div class="big"><div class="v"><small>If it launches</small><b>' + usd(r.implied_value_usd) + '</b></div><div><small>Token odds</small><b>' + pc(r.token_odds) + '</b></div><div><small>TVL · 7d</small><b>' + usd(r.tvl_usd) + ' ' + pct(r.change_7d) + '</b></div><div class="h"><small>Verdict · net</small><b>' + f.verdict + ' ' + usd(f.net_usd) + '</b></div></div>' +
      '<h3>Value if a token launches</h3><p class="formula">' + usd(r.tvl_usd) + ' TVL × <b>' + r.multiple.toFixed(3) + '×</b> fitted mcap/TVL = <b>' + usd(r.implied_value_usd) + '</b></p>' + rangeSvg(r) +
      '<p class="note">The multiple is the value model\'s prediction for this TVL and 7-day growth (' + esc(V.kept.join(' + ') || 'flat median') + ', the terms that survived both held-out tests). The band is the model\'s own out-of-sample miss: newer comps landed inside P25–P75 ' + pc(V.in50) + ' of the time.</p>' +
      '<h3>Farm plan · ' + f.weeks + ' weeks on ' + esc(f.chain) + '</h3><div class="big"><div><small>Capital</small><b>' + usd(f.capital_usd) + '</b></div><div><small>Gas + fees</small><b>' + usd(f.cost_usd) + '</b></div><div><small>Your time</small><b>' + f.hours + ' h</b></div><div class="v"><small>Expected drop</small><b>' + usd(f.ev_usd) + '</b></div></div>' +
      '<ol class="steps">' + f.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<h3>Nearest traded comparables · actual vs fitted</h3><table class="mini"><tr><th>Protocol</th><th>Token</th><th class="n">TVL</th><th class="n">Actual</th><th class="n">Fitted</th></tr>' +
      (nc.length ? nc.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.symbol || '') + '</td><td class="n">' + usd(x.tvl_usd) + '</td><td class="n">' + x.multiple.toFixed(3) + '×</td><td class="n">' + x.fitted.toFixed(3) + '×</td></tr>'; }).join('') : '<tr><td colspan="5" class="dim">No traded comp in this family.</td></tr>') + '</table>' +
      '<h3>Why this rank</h3><p class="note">' + esc(r.reasoning) + '</p>';
    document.body.classList.add('open'); $('close').onclick = closeDetail;
  }
  function closeDetail() { S.p = ''; document.body.classList.remove('open'); writeHash(); renderBoard(); }

  // ---- evidence, comps, set aside, method ----
  function stepTable(title, steps, unit, fmt, note) {
    return '<div class="card"><h2>' + title + '</h2><table class="mini"><tr><th>Term, added in order</th><th class="n">' + unit[0] + '</th><th class="n">' + unit[1] + '</th><th></th></tr>' +
      steps.map(function (s, i) { var res = i === 0 ? 'baseline' : s.term === 'placebo' ? (s.passed ? 'PASSED: warning' : 'rejected, as it must be') : s.kept ? 'kept' : 'tested, not kept';
        return '<tr' + (s.kept && i ? ' class="kept"' : '') + '><td>' + (i ? '+ ' : '') + esc(s.label) + '</td><td class="n">' + fmt(s.cv) + '</td><td class="n">' + fmt(s.time) + '</td><td class="dim">' + res + '</td></tr>'; }).join('') + '</table><p class="note">' + note + '</p></div>';
  }
  function renderEvidence() {
    var x = function (v) { return '×' + Math.exp(v).toFixed(2); }, b = function (v) { return v.toFixed(3); };
    $('view-evidence').innerHTML = '<div class="cols">' +
      stepTable('Value if a token launches · typical miss over ' + c.comps + ' traded tokens', V.steps, ['Leave-one-out', 'Newer third'], x, 'Typical miss is the median factor between predicted and actual market cap / TVL. A term stays only if it lowers the miss in both columns; the newer third is fitted on older listings only.') +
      stepTable('Token odds · Brier score over ' + c.odds_population + ' protocols', O.steps, ['10-fold', 'Newer third'], b, 'Brier is the mean squared gap between the odds and what happened (lower is better); the base rate ' + pc(O.base_rate) + ' scores ' + O.base_time.toFixed(3) + ' on newer listings. Years tracked fails the value model but is the strongest odds term: age says who records a token, not what it is worth.') +
      '</div><div class="cols"><div class="card"><h2>Is the printed range honest?</h2><p>Residual quantiles from the older listings\' own leave-one-out fits, laid over the ' + V.tested + ' newer comps: <b>' + pc(V.in50) + '</b> fell inside P25–P75 (stated 50%) and <b>' + pc(V.in80) + '</b> inside P10–P90 (stated 80%). The bands on the board use the full leave-one-out residuals: ' +
      V.resid_q.map(function (v, i) { return ['P10', 'P25', 'P75', 'P90'][i] + ' ×' + Math.exp(v).toFixed(2); }).join(', ') + ' of the point value. Wide on purpose: that is how far a market cap strays from its TVL.</p></div>' +
      '<div class="card"><h2>What the fits say</h2><table class="mini"><tr><th>Effect, all else equal</th><th class="n">Value multiple</th><th class="n">Odds of a token</th></tr>' + effects() + '</table><p class="note">Fitted on the whole snapshot; a dash means the term failed its tests and is not in that model. Odds effects are odds ratios. Growth lowers the value multiple because a week\'s TVL jump lands in the denominator before any market cap follows it; bigger protocols trade at smaller multiples.</p></div></div>';
  }
  function effects() {
    var vc = V.coef, oc = O.coef, E = [['size', '10× the TVL', Math.LN10], ['growth', '+10% TVL in 7 days', 0.1], ['age', 'one more year tracked', 1], ['chains', 'twice the chains', Math.LN2]];
    return E.map(function (e) { var f = function (cf) { return cf[e[0]] === undefined ? '<span class="dim">–</span>' : '×' + Math.exp(cf[e[0]] * e[2]).toFixed(2); };
      return '<tr><td>' + e[1] + '</td><td class="n">' + f(vc) + '</td><td class="n">' + f(oc) + '</td></tr>'; }).join('');
  }
  function renderComps() {
    $('view-comps').innerHTML = '<div class="card"><h2>' + c.comps + ' traded comparables: the yardstick, never the target</h2><p>' + c.traded + ' snapshot protocols record a token; these ' + c.comps + ' also carry a market cap (exchanges left out). Fitted is the value model\'s leave-in prediction for each.</p><div class="scroll"><table class="mini"><tr><th>Protocol</th><th>Token</th><th>Family</th><th class="n">TVL</th><th class="n">Mcap</th><th class="n">Actual ×</th><th class="n">Fitted ×</th></tr>' +
      R.comps.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1); }).map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.symbol || '') + '</td><td>' + x.family + '</td><td class="n">' + usd(x.tvl_usd) + '</td><td class="n">' + usd(x.mcap_usd) + '</td><td class="n">' + x.multiple.toFixed(3) + '</td><td class="n">' + x.fitted.toFixed(3) + '</td></tr>'; }).join('') + '</table></div></div>';
  }
  function renderExcluded() {
    $('view-excluded').innerHTML = '<div class="card"><h2>' + R.excluded.length + ' pre-token records set aside</h2><p>DefiLlama records no token for these, but each is a bridge, liquid-staking, versioned, wrapped or exchange product of something that trades: the house watchlist\'s own rule, applied at every size. A protocol the watchlist names is never set aside.</p><div class="scroll"><table class="mini"><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th>Reason</th></tr>' +
      R.excluded.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1); }).map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.category || '') + '</td><td class="n">' + usd(x.tvl_usd) + '</td><td class="dim">' + esc(x.reason) + '</td></tr>'; }).join('') + '</table></div></div>';
  }
  function renderMethod() {
    var K = M.K;
    $('view-method').innerHTML = '<div class="card"><h2>Method</h2><p class="formula"><b>value if it launches</b> = TVL × exp(fitted ln(mcap/TVL))<br>ln(mcap/TVL) = ridge regression over the ' + c.comps + ' traded comps on the kept terms (family effects penalised ' + K.ridgeFamily + ')<br><b>token odds</b> = logistic regression of "records a token" over ' + c.odds_population + ' non-exchange protocols (slopes penalised ' + K.ridgeOdds + ', ' + K.irls + ' Newton steps)<br><b>expected drop</b> = odds × ' + pc(K.dropShare) + ' of the value × deposit / (TVL + deposit) × weeks / 52<br><b>net</b> = expected drop − gas − protocol fees · <b>Farm</b> if net ≥ $' + K.farmNet + ' and ≥ $' + K.farmHour + '/h, Marginal if net > 0, else Skip</p>' +
      '<p>Terms are tried in a fixed order (size, family, 7-day growth, years tracked, chain count) and kept only when they lower the error both cross-validated and on the newest third of listings fitted from the older two thirds; a placebo built from a hash of each slug must fail. Ranks follow value if it launches, ties to slug. Market cap stands in for FDV because the snapshot has no supply data. "Records no token" is DefiLlama\'s record, not proof. Not priced: smart-contract, depeg and lock-up risk. Yield-bearing deposits earn their own yield, so idle-capital cost is not charged.</p></div>';
  }

  // ---- wiring ----
  function render() {
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === S.tab); });
    ['board', 'evidence', 'comps', 'excluded', 'method'].forEach(function (t) { $('view-' + t).classList.toggle('on', S.tab === t); });
    $('top-board').style.display = S.tab === 'board' ? '' : 'none';
    ({ board: renderBoard, evidence: renderEvidence, comps: renderComps, excluded: renderExcluded, method: renderMethod })[S.tab]();
    if (S.p && bySlug[S.p]) openDetail(S.p); else document.body.classList.remove('open');
  }
  $('tabs').onclick = function (e) { var t = e.target.getAttribute('data-tab'); if (t) { S.tab = t; S.p = ''; writeHash(); render(); } };
  $('fam').onchange = function () { S.fam = this.value; writeHash(); renderBoard(); };
  $('chain').onchange = function () { S.chain = this.value; writeHash(); renderBoard(); };
  $('q').oninput = function () { S.q = this.value; writeHash(); renderBoard(); };
  ['dep', 'share', 'wk'].forEach(function (id) { $(id).oninput = function () { S[id] = this.value; replan(); writeHash(); renderBoard(); }; });
  $('reset').onclick = function () { S.fam = S.chain = S.tier = S.verdict = S.q = S.dep = S.share = S.wk = ''; replan(); writeHash(); renderBoard(); };
  $('board').onclick = function (e) {
    var th = e.target.closest('th');
    if (th) { var k = th.getAttribute('data-k'); S.dir = S.sort === k ? (S.dir === 'asc' ? 'desc' : 'asc') : (k === 'rank' || k === 'name' ? 'asc' : 'desc'); S.sort = k; writeHash(); renderBoard(); return; }
    var tr = e.target.closest('tr[data-s]'); if (tr) { S.p = tr.getAttribute('data-s'); writeHash(); renderBoard(); openDetail(S.p); }
  };
  $('scrim').onclick = closeDetail;
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.p) closeDetail(); });
  if (S.dep || S.share || S.wk) replan();
  ledger(); render();
})();
