/* Token Launch Radar: the page. Recomputes the board from the snapshot with model.js, then renders the board,
 * a detail drawer per protocol, the traded comparables, the set-aside derivatives and the methodology.
 * State lives in the URL hash (#tab=board&fam=DEX&p=slug), so every view is linkable. No network. */
(function () {
  'use strict';
  var M = window.RadarModel, usd = M.usd, $ = function (id) { return document.getElementById(id); };
  if (!window.SNAPSHOT) { $('meta').textContent = 'data.js not found: run main.ts and open out/dashboard/index.html'; return; }
  var R = M.build(window.SNAPSHOT), rows = R.rows, bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pct(x) { return x === null ? '<span class="note">n/a</span>' : '<span class="' + (x >= 0 ? 'up' : 'down') + '">' + (x >= 0 ? '+' : '') + x.toFixed(1) + '%</span>'; }
  function mo(x) { return x === null ? 'n/a' : x < 1 ? '<1 mo' : Math.round(x) + ' mo'; }
  function meter(x) { return '<span class="meter"><i style="width:' + Math.round(x * 100) + '%"></i></span>'; }

  // ---- state <-> hash ----
  var S = { tab: 'board', fam: '', chain: '', watch: '', early: '', q: '', sort: 'rank', dir: 'asc', p: '' };
  function readHash() {
    location.hash.slice(1).split('&').forEach(function (kv) {
      var i = kv.indexOf('='); if (i > 0 && kv.slice(0, i) in S) S[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });
  }
  function writeHash() {
    var parts = []; Object.keys(S).forEach(function (k) { if (S[k] && !(k === 'tab' && S[k] === 'board') && !(k === 'sort' && S[k] === 'rank') && !(k === 'dir' && S[k] === 'asc')) parts.push(k + '=' + encodeURIComponent(S[k])); });
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname);
  }

  // ---- header + KPIs ----
  var c = R.counts, totalImplied = rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
  var covered = rows.filter(function (r) { return r.on_watchlist; }).length;
  $('meta').textContent = 'DefiLlama snapshot ' + R.as_of + ' · ' + c.protocols + ' protocols · ' + c.traded + ' with a traded token · ' + c.board + ' pre-token ranked';
  function hist() { // implied values by decade, a quick read of the board's shape
    var b = {}; rows.forEach(function (r) { var d = Math.floor(Math.log10(r.implied_value_usd)); b[d] = (b[d] || 0) + 1; });
    var ks = Object.keys(b).map(Number).sort(function (x, y) { return x - y; }), mx = Math.max.apply(null, ks.map(function (k) { return b[k]; }));
    var w = 150 / ks.length, s = '<svg width="150" height="26" viewBox="0 0 150 26">';
    ks.forEach(function (k, i) { var h = Math.max(2, 22 * b[k] / mx); s += '<rect x="' + (i * w + 1) + '" y="' + (24 - h) + '" width="' + (w - 2) + '" height="' + h + '" rx="1.5" fill="var(--val)" fill-opacity="' + (0.35 + 0.65 * (i + 1) / ks.length) + '"><title>' + usd(Math.pow(10, k)) + '+: ' + b[k] + '</title></rect>'; });
    return s + '</svg>';
  }
  $('kpis').innerHTML = [
    ['Pre-token ranked', c.board, 'of ' + (c.protocols - c.traded) + ' with no token recorded'],
    ['Watchlist covered', covered + ' / ' + c.watchlist, (c.board - covered) + ' early rows below the $' + (R.floor_usd / 1e6) + 'M floor'],
    ['Combined implied value', usd(totalImplied), 'if every one launched at today\'s record'],
    ['Market mcap / TVL', R.global_multiple.toFixed(3) + '×', 'median of ' + c.comps + ' traded comparables'],
    ['Implied value spread', hist(), 'rows per order of magnitude']
  ].map(function (k) { return '<div class="kpi"><small>' + k[0] + '</small><div>' + k[1] + '</div><p>' + k[2] + '</p></div>'; }).join('');

  // ---- filters ----
  var famCount = {}; rows.forEach(function (r) { famCount[r.family] = (famCount[r.family] || 0) + 1; });
  $('fams').innerHTML = '<button class="chip" data-f="">All<i>' + rows.length + '</i></button>' + M.FAMILIES.filter(function (f) { return famCount[f]; })
    .map(function (f) { return '<button class="chip" data-f="' + f + '">' + f + '<i>' + famCount[f] + '</i></button>'; }).join('');
  var chainCount = {}; rows.forEach(function (r) { r.chains.forEach(function (ch) { chainCount[ch] = (chainCount[ch] || 0) + 1; }); });
  $('chain').innerHTML = '<option value="">All chains</option>' + Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a] || (a < b ? -1 : 1); })
    .map(function (ch) { return '<option value="' + esc(ch) + '">' + esc(ch) + ' (' + chainCount[ch] + ')</option>'; }).join('');

  var COLS = [
    ['rank', '#', 'rk'], ['name', 'Protocol', ''], ['family', 'Family', 'hide-s'], ['chains', 'Chains', 'hide-s'], ['tvl_usd', 'TVL', 'n'],
    ['change_7d', '7d', 'n'], ['months_tokenless', 'Tokenless', 'n hide-s'], ['multiple', 'Multiple', 'n hide-s'],
    ['implied_value_usd', 'Implied value', 'n'], ['priority_score', 'Farm priority', 'n'], ['airdrop_likelihood', 'Airdrop', 'n hide-s'], ['farmability', 'Farm', 'n hide-s']
  ];
  function key(r, k) { return k === 'multiple' ? r.valuation.multiple : k === 'chains' ? r.chains.length : r[k]; }
  function visible() {
    var q = S.q.toLowerCase();
    var list = rows.filter(function (r) {
      if (S.fam && r.family !== S.fam) return false;
      if (S.chain && r.chains.indexOf(S.chain) < 0) return false;
      if (S.watch && !r.on_watchlist) return false;
      if (S.early && r.on_watchlist) return false;
      if (q && (r.name + ' ' + r.category + ' ' + r.chains.join(' ') + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var d = S.dir === 'asc' ? 1 : -1;
    return list.sort(function (a, b) {
      var x = key(a, S.sort), y = key(b, S.sort);
      if (x === null) x = -Infinity; if (y === null) y = -Infinity;
      return (x < y ? -1 : x > y ? 1 : 0) * d || a.rank - b.rank;
    });
  }
  // Bars on the board's own range: log scale for value, linear for priority.
  var lvMax = Math.log10(rows[0].implied_value_usd), lvMin = Math.log10(rows[rows.length - 1].implied_value_usd);
  var pMax = Math.max.apply(null, rows.map(function (r) { return r.priority_score; })), pMin = Math.min.apply(null, rows.map(function (r) { return r.priority_score; }));
  function span(x, lo, hi) { return 4 + Math.round(66 * (x - lo) / (hi - lo || 1)); }
  function renderBoard() {
    $('board').tHead.innerHTML = '<tr>' + COLS.map(function (col) { return '<th data-k="' + col[0] + '" class="' + col[2] + (S.sort === col[0] ? ' sorted' + (S.dir === 'asc' ? ' asc' : '') : '') + '">' + col[1] + '</th>'; }).join('') + '</tr>';
    var list = visible();
    $('count').textContent = list.length + ' of ' + rows.length + ' rows · implied ' + usd(list.reduce(function (a, r) { return a + r.implied_value_usd; }, 0));
    $('board').tBodies[0].innerHTML = list.map(function (r) {
      var vw = span(Math.log10(r.implied_value_usd), lvMin, lvMax);
      return '<tr data-s="' + esc(r.slug) + '"' + (S.p === r.slug ? ' class="sel"' : '') + '><td class="rk">' + r.rank + '</td>' +
        '<td class="nm"><b>' + esc(r.name) + '</b>' + (r.on_watchlist ? '<span class="tag w">watchlist</span>' : '<span class="tag e">early</span>') + '<small>' + esc(r.category || 'uncategorised') + '</small></td>' +
        '<td class="fam hide-s">' + r.family + '</td><td class="chn hide-s">' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
        '<td class="n">' + usd(r.tvl_usd) + '</td><td class="n">' + pct(r.change_7d) + '</td><td class="n hide-s">' + mo(r.months_tokenless) + '</td>' +
        '<td class="n hide-s">' + r.valuation.multiple.toFixed(3) + '×</td>' +
        '<td class="n"><div class="bar"><span style="width:' + vw + 'px"></span><em>' + usd(r.implied_value_usd) + '</em></div></td>' +
        '<td class="n"><div class="bar hot"><span style="width:' + span(r.priority_score, pMin, pMax) + 'px"></span><em>' + r.priority_score.toFixed(1) + '</em></div></td>' +
        '<td class="n hide-s">' + meter(r.airdrop_likelihood) + '</td><td class="n hide-s">' + meter(r.farmability) + '</td></tr>';
    }).join('');
    document.querySelectorAll('.chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-f') === S.fam); });
    $('chain').value = S.chain; $('watch').checked = !!S.watch; $('early').checked = !!S.early; $('q').value = S.q;
  }

  // ---- detail drawer ----
  function waterfall(r) {
    var v = r.valuation, a = r.tvl_usd, b = a * v.multiple, g = b * v.growth_factor, f = r.implied_value_usd;
    var steps = [['TVL', a, ''], ['× ' + v.multiple.toFixed(3) + ' ' + r.family + ' mcap/TVL', b, 'val'], ['× ' + v.growth_factor.toFixed(2) + ' 7-day growth', g, 'val'], ['× ' + v.runway_factor.toFixed(2) + ' tokenless runway', f, 'hot']];
    var mx = Math.max(a, b, g, f), s = '<svg class="wf" width="100%" height="112" viewBox="0 0 560 112">';
    steps.forEach(function (st, i) {
      var y = 2 + i * 27, w = Math.max(3, 280 * st[1] / mx), col = st[2] === 'hot' ? 'var(--hot)' : st[2] === 'val' ? 'var(--val)' : 'var(--line2)';
      s += '<text class="lbl" x="0" y="' + (y + 15) + '">' + esc(st[0]) + '</text><rect x="200" y="' + (y + 3) + '" width="' + w + '" height="16" rx="3" fill="' + col + '" fill-opacity="' + (i === 3 ? 1 : 0.55) + '"/><text x="' + (206 + w) + '" y="' + (y + 15) + '">' + usd(st[1]) + '</text>';
    });
    return s + '</svg>';
  }
  function nearComps(r) {
    var lt = Math.log(r.tvl_usd);
    return R.comps.filter(function (x) { return x.family === r.family; }).sort(function (a, b) { return Math.abs(Math.log(a.tvl_usd) - lt) - Math.abs(Math.log(b.tvl_usd) - lt) || (a.slug < b.slug ? -1 : 1); }).slice(0, 5);
  }
  function openDetail(slug) {
    var r = bySlug[slug]; if (!r) return;
    var v = r.valuation, sc = r.scores, fp = r.farm, nc = nearComps(r);
    $('drawer').innerHTML = '<div class="dh"><div><h2>' + esc(r.name) + '</h2><p>#' + r.rank + ' by implied value · farm priority #' + r.priority_rank + ' · ' + mo(r.months_tokenless) + ' tracked, no token recorded · ' + esc(r.category || 'uncategorised') + ' · ' + esc(r.chains.join(', ')) + '</p></div><button class="x" id="close" aria-label="Close">✕</button></div>' +
      '<div class="big"><div class="v"><small>Implied value</small><b>' + usd(r.implied_value_usd) + '</b></div><div class="h"><small>Farm priority</small><b>' + r.priority_score.toFixed(1) + '</b></div><div><small>TVL</small><b>' + usd(r.tvl_usd) + '</b></div><div><small>TVL 7d</small><b>' + pct(r.change_7d) + '</b></div></div>' +
      '<h3>How the value is built</h3>' + waterfall(r) +
      '<p class="note">' + esc(r.family) + ' multiple ' + v.multiple.toFixed(3) + '× = family median ' + v.family_median.toFixed(3) + '× over ' + v.family_comps + ' traded comps, shrunk toward the market median ' + v.global_median.toFixed(3) + '× (weight ' + R.constants.shrink + '). Market cap stands in for FDV: the snapshot has no supply data.</p>' +
      '<h3>Farm plan · ' + fp.weeks + ' weeks on ' + esc(fp.chain) + '</h3>' +
      '<div class="big"><div><small>Capital</small><b>' + usd(fp.capital_usd) + '</b></div><div><small>Gas + fees</small><b>' + usd(fp.cost_usd) + '</b></div><div><small>Your time</small><b>' + fp.hours + ' h</b></div><div class="v"><small>Est. drop*</small><b>' + usd(fp.est_drop_usd) + '</b></div></div>' +
      '<ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">* If ' + Math.round(R.constants.dropShare * 100) + '% of an implied ' + usd(r.implied_value_usd) + ' launch goes to users pro rata to TVL over a year, ' + usd(fp.capital_usd) + ' held ' + fp.weeks + ' weeks earns about ' + usd(fp.est_drop_usd) + '. A model figure, not a promise: no token is announced.</p>' +
      '<h3>Nearest traded comparables (' + esc(r.family) + ')</h3><table class="mini"><tr><th>Protocol</th><th>Token</th><th class="n">TVL</th><th class="n">Mcap</th><th class="n">Mcap/TVL</th></tr>' +
      (nc.length ? nc.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.symbol || '') + '</td><td class="n">' + usd(x.tvl_usd) + '</td><td class="n">' + usd(x.mcap_usd) + '</td><td class="n">' + x.multiple.toFixed(3) + '×</td></tr>'; }).join('') : '<tr><td colspan="5" class="note">No traded comp in this family: priced on the market median.</td></tr>') + '</table>' +
      '<h3>Scores</h3><div class="sc">' + [['Value (log, 0-1)', sc.value], ['Airdrop likelihood', sc.airdrop], ['· family propensity', sc.propensity], ['· runway fit', sc.runway_fit], ['· 7d momentum', sc.momentum], ['· traction', sc.traction], ['Farmability', sc.farm]]
        .map(function (x) { return '<div>' + x[0] + '</div><span><i style="width:' + Math.round(x[1] * 100) + '%"></i></span><em>' + x[1].toFixed(2) + '</em>'; }).join('') + '</div>' +
      '<h3>Why this rank</h3><p class="note">' + esc(r.reasoning) + '</p>';
    document.body.classList.add('open'); $('drawer').setAttribute('aria-hidden', 'false');
    $('close').onclick = closeDetail;
  }
  function closeDetail() { S.p = ''; document.body.classList.remove('open'); $('drawer').setAttribute('aria-hidden', 'true'); writeHash(); renderBoard(); }

  // ---- other tabs ----
  function renderComps() {
    var fam = M.FAMILIES.map(function (f) { var x = R.families[f]; return '<tr><td>' + f + '</td><td class="n">' + x.n + '</td><td class="n">' + x.median.toFixed(3) + '×</td><td class="n"><b>' + x.multiple.toFixed(3) + '×</b></td><td class="n">' + (famCount[f] || 0) + '</td></tr>'; }).join('');
    var list = R.comps.slice().sort(function (a, b) { return a.family < b.family ? -1 : a.family > b.family ? 1 : b.multiple - a.multiple; });
    $('view-comps').innerHTML = '<div class="cols"><div class="card"><h2>Family multiples</h2><p>Protocols whose token already trades are the yardstick, never the target: ' + c.comps + ' of them carry a market cap. Each family\'s median is shrunk toward the market median ' + R.global_multiple.toFixed(3) + '× with a weight of ' + R.constants.shrink + ' comps.</p><table class="mini"><tr><th>Family</th><th class="n">Comps</th><th class="n">Median</th><th class="n">Used</th><th class="n">Board rows</th></tr>' + fam + '</table></div>' +
      '<div class="card"><h2>Traded comparables</h2><div style="max-height:calc(100vh - 190px);overflow:auto"><table class="mini"><tr><th>Protocol</th><th>Token</th><th>Family</th><th class="n">TVL</th><th class="n">Mcap</th><th class="n">×</th></tr>' +
      list.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.symbol || '') + '</td><td>' + x.family + '</td><td class="n">' + usd(x.tvl_usd) + '</td><td class="n">' + usd(x.mcap_usd) + '</td><td class="n">' + x.multiple.toFixed(3) + '</td></tr>'; }).join('') + '</table></div></div></div>';
  }
  function renderExcluded() {
    $('view-excluded').innerHTML = '<div class="card"><h2>' + R.excluded.length + ' pre-token records set aside</h2><p>DefiLlama records no token for these, but each is a wrapped, staked, bridged, versioned or exchange product of something that already trades, by the house watchlist\'s own rule applied at every size. A protocol the house watchlist names is never set aside.</p><div style="max-height:560px;overflow:auto"><table class="mini"><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th>Reason</th></tr>' +
      R.excluded.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1); }).map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.category || '') + '</td><td class="n">' + usd(x.tvl_usd) + '</td><td class="note">' + esc(x.reason) + '</td></tr>'; }).join('') + '</table></div></div>';
  }
  function renderMethod() {
    var K = R.constants, w = K.weights;
    $('view-method').innerHTML = '<div class="card"><h2>1 · Who is on the board</h2><p>Every protocol in the snapshot whose DefiLlama record carries no token (no gecko_id, no symbol): ' + (c.protocols - c.traded) + ' of ' + c.protocols + '. Wrapped, staked, bridged, versioned and exchange products are set aside (' + c.excluded + ', see Set aside), so ' + c.board + ' are ranked: all ' + c.watchlist + ' on the house watchlist plus ' + (c.board - covered) + ' early ones below its floor. "Records no token" is DefiLlama\'s record, not proof there is none.</p></div>' +
      '<div class="card"><h2>2 · Implied value: what a token would be worth if the record stayed as it is</h2><div class="formula"><b>implied</b> = TVL × <b>family multiple</b> × <i>growth</i> × <i>runway</i><br>' +
      '<b>family multiple</b> = exp( (n·ln median<sub>family</sub> + ' + K.shrink + '·ln median<sub>market</sub>) / (n + ' + K.shrink + ') ), median of mcap/TVL over n traded comps<br>' +
      '<i>growth</i> = clamp(1 + ' + K.growthBeta + ' × change<sub>7d</sub>, ' + K.growthClamp[0] + ', ' + K.growthClamp[1] + ')  ·  <i>runway</i> = ' + K.runwayFloor + ' + ' + (K.runwayCap - K.runwayFloor).toFixed(1) + ' × min(months tracked, ' + K.runwayMonths + ') / ' + K.runwayMonths + ' (unknown: ' + K.runwayUnknown + ')</div>' +
      '<p>Medians, not means, so one outlier comp cannot move a family. Months tracked with no token reward survival without emissions; a single week of TVL change counts at half weight and is clamped. Ranks follow implied value, ties broken by slug, so rank 1 is the board\'s most valuable launch.</p></div>' +
      '<div class="card"><h2>3 · Farm priority (0-100): where to spend the next 12 weeks</h2><div class="formula"><i>priority</i> = 100 × (' + w.value + '·value + ' + w.airdrop + '·airdrop + ' + w.farm + '·farmability)<br>value = log<sub>10</sub>(implied) scaled 0-1 across the board<br>airdrop = 0.35·family propensity + 0.25·runway fit + 0.2·momentum + 0.1·traction + 0.1·multichain<br>farmability = 0.6·action clarity + 0.4·chain access (L1 gas ≥ $1 a transaction: 0.55)</div>' +
      '<p>Runway fit peaks between 6 and 30 months live with no token and decays after; curators and allocators (mostly firms running vaults) carry a low propensity. Priority is a second sort, never the rank.</p></div>' +
      '<div class="card"><h2>4 · Farm plans</h2><p>Each plan is built from the protocol\'s family, its cheapest chain and its TVL: working capital, transaction count, gas at that chain\'s cost, protocol fees, hours over ' + K.horizonWeeks + ' weeks, and an expected drop of ' + Math.round(K.dropShare * 100) + '% of the implied value shared pro rata to TVL across a year of activity. Every figure is a model estimate from the snapshot; verify a points program on the protocol\'s own site first.</p></div>';
  }

  // ---- wiring ----
  function render() {
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === S.tab); });
    ['board', 'comps', 'excluded', 'method'].forEach(function (t) { $('view-' + t).classList.toggle('on', S.tab === t); });
    $('kpis').style.display = S.tab === 'board' ? '' : 'none';
    if (S.tab === 'board') renderBoard(); else if (S.tab === 'comps') renderComps(); else if (S.tab === 'excluded') renderExcluded(); else renderMethod();
    if (S.p && bySlug[S.p]) openDetail(S.p); else document.body.classList.remove('open');
  }
  $('tabs').onclick = function (e) { var t = e.target.getAttribute('data-tab'); if (t) { S.tab = t; S.p = ''; writeHash(); render(); } };
  $('fams').onclick = function (e) { var b = e.target.closest('.chip'); if (b) { S.fam = b.getAttribute('data-f'); writeHash(); renderBoard(); } };
  $('chain').onchange = function () { S.chain = this.value; writeHash(); renderBoard(); };
  $('watch').onchange = function () { S.watch = this.checked ? '1' : ''; if (S.watch) S.early = ''; writeHash(); renderBoard(); };
  $('early').onchange = function () { S.early = this.checked ? '1' : ''; if (S.early) S.watch = ''; writeHash(); renderBoard(); };
  $('q').oninput = function () { S.q = this.value; writeHash(); renderBoard(); };
  $('board').onclick = function (e) {
    var th = e.target.closest('th');
    if (th) { var k = th.getAttribute('data-k'); S.dir = S.sort === k ? (S.dir === 'asc' ? 'desc' : 'asc') : (k === 'rank' || k === 'name' || k === 'family' ? 'asc' : 'desc'); S.sort = k; writeHash(); renderBoard(); return; }
    var tr = e.target.closest('tr[data-s]'); if (tr) { S.p = tr.getAttribute('data-s'); writeHash(); renderBoard(); openDetail(S.p); }
  };
  $('scrim').onclick = closeDetail;
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.p) closeDetail(); });
  readHash(); render();
})();
