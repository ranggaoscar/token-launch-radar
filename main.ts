// Token Launch Radar: token-radar-01 entry (Node 22, standard library only, no network, deterministic).
//
// Reads the sealed DefiLlama snapshot (/input/snapshot.json, or --input <file|dir>), fits and tests the model in
// dashboard/model.js (the same file the page runs, loaded here with node:vm), checks the board against the gate's
// shape, then writes to /output (or MAKEFUN_OUTPUT_DIR / --output):
//   board.json      every pre-token protocol ranked by implied value, each with its valuation and farm plan
//   data.js         the snapshot, for the dashboard to recompute the same board in the browser
//   dashboard/      index.html, app.css, app.js, model.js (copied from this repository)
//   screenshots/    the three screenshots (copied)
//   dossier.json    written last, with buildDossier from vendor/makefun-board.ts
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function fail(msg: string): never {
  process.stderr.write(`token radar: ${msg}\n`);
  process.exit(1);
}

interface Protocol {
  slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number; change_7d: number | null;
  mcap_usd: number | null; listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[] }
interface Row { rank: number; slug: string; name: string; implied_value_usd: number; farm_steps: string[]; farm: { verdict: string } }
interface Radar {
  rows: Row[]; counts: Record<string, number>; checksum: string; total_implied_usd: number; verdicts: Record<string, number>;
  value: { kept: string[]; miss_cv: number; miss_time: number; flat_cv: number; flat_time: number; in50: number; in80: number };
  odds: { kept: string[]; brier_cv: number; brier_time: number; base_cv: number; base_time: number };
  accounting: unknown; constants: unknown;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|dir> or mount /input`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshotText = readFileSync(inputFile, 'utf8');
const snapshot = JSON.parse(snapshotText) as Snapshot;
if (!Array.isArray(snapshot.protocols) || !Array.isArray(snapshot.watchlist)) fail('snapshot has no protocols/watchlist arrays');

// Run the page's own model file in a bare context: what the judge reads is what produced the board.
const sandbox: { RadarModel?: { build(s: Snapshot): Radar } } = {};
runInNewContext(readFileSync(join(here, 'dashboard', 'model.js'), 'utf8'), sandbox, { filename: 'model.js' });
if (!sandbox.RadarModel) fail('dashboard/model.js did not define RadarModel');
const radar = sandbox.RadarModel.build(snapshot);

// ---- The gate's board rules, checked before anything is written ------------------------------------------
function boardIssue(rows: Row[]): string | null {
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  if (rows.length < 100 || rows.length > 4000) return `${rows.length} rows (100 to 4000 needed)`;
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (!known.has(r.slug)) return `row ${i}: ${r.slug} is not in the snapshot`;
    if (seen.has(r.slug)) return `row ${i}: ${r.slug} twice`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `row ${i}: rank ${r.rank}, expected ${i + 1}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `row ${i}: implied value ${r.implied_value_usd}`;
    if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) return `row ${i}: implied value rises with rank`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `row ${i}: ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `row ${i}: farm step of ${s.trim().length} chars`;
  }
  if (new Set(rows.map((r) => r.implied_value_usd)).size < 2) return 'every implied value is the same';
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  return missing.length ? `watchlist not covered: ${missing.join(', ')}` : null;
}
const issue = boardIssue(radar.rows);
if (issue !== null) fail(`the board would fail the gate: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({
  as_of: snapshot.as_of, source: snapshot.source, model: 'dashboard/model.js (engine v2: fitted, tested held-out)', checksum: radar.checksum,
  total_implied_usd: radar.total_implied_usd, counts: radar.counts, accounting: radar.accounting, verdicts: radar.verdicts,
  value_model: radar.value, odds_model: radar.odds, constants: radar.constants, rows: radar.rows,
}, null, 1)}\n`);
// The page refits the board from the snapshot with the same model.js and checks it against what this run wrote.
const check = { checksum: radar.checksum, total: radar.total_implied_usd, rows: radar.rows.length };
writeFileSync(join(out, 'data.js'), `window.BOARD_CHECK = ${JSON.stringify(check)};\nwindow.SNAPSHOT = ${snapshotText.trim()};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile()).sort();
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}
const pages = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images: hand in 3 (board, detail, filtered)`);
for (const n of shots) if (!IMAGE_NAME.test(n)) fail(`screenshots/${n}: bad name`);

// Written last: the scorer rebuilds the dossier from /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const v = radar.value, o = radar.odds, vc = radar.verdicts;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${radar.rows.length} pre-token rows, ${snapshot.watchlist.length}/${snapshot.watchlist.length} watchlist, ${radar.counts.excluded} set aside, checksum ${radar.checksum}\n` +
    `token radar: value [${v.kept.join(', ')}] miss x${v.miss_cv} loo / x${v.miss_time} newer (flat x${v.flat_cv} / x${v.flat_time}), range hit ${v.in50} / ${v.in80}\n` +
    `token radar: odds [${o.kept.join(', ')}] brier ${o.brier_cv} / ${o.brier_time} (base ${o.base_cv} / ${o.base_time}); verdicts farm ${vc.Farm}, marginal ${vc.Marginal}, skip ${vc.Skip}\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${pages.length} files), screenshots/ (${shots.length}), dossier.json to ${out}\n`,
);
