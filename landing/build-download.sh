#!/usr/bin/env bash
# Builds landing/download/kora-learning.zip: a kora-learning/ folder with main.js, manifest.json and styles.css.
# Run from anywhere before committing a new release:  bash landing/build-download.sh
#   default          download the assets of the latest GitHub release (the published build)
#   --from-source    build the plugin from this checkout instead (npm ci && npm run build)
#   --tag X.Y.Z      use a specific GitHub release
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(dirname "$here")"
out="$here/download"
mode=release; tag=""
while [ $# -gt 0 ]; do
  case "$1" in
    --from-source) mode=source ;;
    --tag) tag="$2"; shift ;;
    *) echo "unknown option $1" >&2; exit 1 ;;
  esac
  shift
done
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/kora-learning" "$out"
ver() { python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["version"])' "$1"; }
if [ "$mode" = source ]; then
  (cd "$root" && npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null)
  cp "$root/main.js" "$root/manifest.json" "$root/styles.css" "$tmp/kora-learning/"
  echo "Built from source: version $(ver "$root/manifest.json")"
else
  if [ -n "$tag" ]; then url="https://github.com/ivanrevich/kora-obsidian-plugin/releases/download/$tag"
  else url="https://github.com/ivanrevich/kora-obsidian-plugin/releases/latest/download"; fi
  for f in main.js manifest.json styles.css; do curl -fsSL "$url/$f" -o "$tmp/kora-learning/$f"; done
  echo "Downloaded release ${tag:-latest}: version $(ver "$tmp/kora-learning/manifest.json")"
fi
rm -f "$out/kora-learning.zip"
(cd "$tmp" && zip -q -X -r "$out/kora-learning.zip" kora-learning)
unzip -l "$out/kora-learning.zip"
