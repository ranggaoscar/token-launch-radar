#!/usr/bin/env bash
# Renders the three dashboard screenshots from out/dashboard with headless Chrome, offline, at 1440x900.
# Each view is a URL hash, so the shots are reproducible: board, one protocol's detail, a filtered board.
#   usage: scripts/shoot.sh [chrome-binary] [detail-slug]
set -euo pipefail
cd "$(dirname "$0")/.."
CHROME="${1:-${CHROME:-google-chrome}}"
SLUG="${2:-extended-perps}"
PAGE="$(pwd)/out/dashboard/index.html"
command -v cygpath >/dev/null && PAGE="$(cygpath -m "$PAGE")"
URL="file:///${PAGE#/}"; URL="${URL// /%20}"
PROFILE="$(mktemp -d)"
shot() { # name hash
  local dest="$(pwd)/screenshots/$1"
  command -v cygpath >/dev/null && dest="$(cygpath -w "$dest")"
  "$CHROME" --headless=new --disable-gpu --no-first-run --user-data-dir="$PROFILE" --hide-scrollbars \
    --force-device-scale-factor=1 --window-size=1440,900 --virtual-time-budget=4000 --screenshot="$dest" "$URL#$2" >/dev/null 2>&1
}
mkdir -p screenshots
shot 1-board.png "tab=board"
shot 2-detail.png "p=$SLUG"
shot 3-filtered.png "fam=Lending&sort=priority_score&dir=desc"
shot 4-comps.png "tab=comps"
rm -rf "$PROFILE"
ls -l screenshots
