#!/bin/sh
# Developer use only: re-download the bundled ad lists. Never called by the app.
set -eu
cd "$(dirname "$0")/../../src-tauri/adblock"
for n in easylist easyprivacy; do
  curl -fsSL -A "Mozilla/5.0" "https://easylist.to/easylist/$n.txt" -o "$n.txt"
done
echo "Paste these into src-tauri/adblock/LICENSE.md:"
echo "Downloaded: $(date +%Y-%m-%d)"
grep -m1 '^! Version:' easylist.txt | sed 's/^/easylist.txt /'
grep -m1 '^! Version:' easyprivacy.txt | sed 's/^/easyprivacy.txt /'
