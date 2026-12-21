#!/bin/sh
# Developer use only: re-download the bundled malware and scam lists. Never called by the app.
set -eu
cd "$(dirname "$0")/../../src-tauri/safety"
for n in urlhaus-filter phishing-filter; do
  curl -fsSL "https://malware-filter.gitlab.io/malware-filter/$n-domains.txt" -o "$n-domains.txt"
done
echo "Paste these into src-tauri/safety/LICENSE.md:"
echo "Downloaded: $(date +%Y-%m-%d)"
grep -m1 '^# Updated:' urlhaus-filter-domains.txt | sed 's/^/urlhaus-filter-domains.txt /'
grep -m1 '^# Updated:' phishing-filter-domains.txt | sed 's/^/phishing-filter-domains.txt /'
