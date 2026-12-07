#!/usr/bin/env bash
# Usage: scripts/release-mac.sh <version> <notes-file>
# Builds the mac app, signs the updater bundle, writes dist-release/. Does not publish.
set -euo pipefail
set +x

VERSION="${1:?usage: release-mac.sh <version> <notes-file>}"
NOTES_FILE="${2:?usage: release-mac.sh <version> <notes-file>}"
cd "$(dirname "$0")/.."

for pair in \
  "package.json:$(node -p "require('./package.json').version")" \
  "src-tauri/tauri.conf.json:$(node -p "require('./src-tauri/tauri.conf.json').version")" \
  "src-tauri/Cargo.toml:$(sed -n 's/^version = "\(.*\)"$/\1/p' src-tauri/Cargo.toml | head -1)"; do
  if [ "${pair#*:}" != "$VERSION" ]; then
    echo "${pair%%:*} version ${pair#*:} != $VERSION" >&2
    exit 1
  fi
done

export RUSTFLAGS="--remap-path-prefix=$HOME=~ -C link-arg=$(xcrun clang --print-resource-dir)/lib/darwin/libclang_rt.osx.a"
export CFLAGS="-ffile-prefix-map=$HOME=~" CXXFLAGS="-ffile-prefix-map=$HOME=~" OBJCFLAGS="-ffile-prefix-map=$HOME=~"
export APPLE_SIGNING_IDENTITY=-
TAURI_SIGNING_PRIVATE_KEY="$(security find-generic-password -a local-desk -s local-desk-updater-key -w)"
export TAURI_SIGNING_PRIVATE_KEY
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""

pnpm tauri build --bundles app --config '{"bundle":{"createUpdaterArtifacts":true}}'

BUNDLE="${CARGO_TARGET_DIR:-src-tauri/target}/release/bundle/macos"
APP="$BUNDLE/big-app.app"

if [ "$(strings "$APP"/Contents/MacOS/* | grep -ci -- "$USER")" -gt 0 ]; then
  echo "leak check failed: binary contains \$USER" >&2
  exit 1
fi

OUT=dist-release
rm -rf "$OUT"; mkdir -p "$OUT"
cp "$BUNDLE/big-app.app.tar.gz" "$BUNDLE/big-app.app.tar.gz.sig" "$OUT/"

STAGE="$(mktemp -d)"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "local-desk" -srcfolder "$STAGE" -format UDZO "$OUT/local-desk-mac-arm64.dmg"
rm -rf "$STAGE"

node -e '
const fs = require("fs");
const [v, notesFile, sigFile, out] = process.argv.slice(1);
fs.writeFileSync(out, JSON.stringify({
  version: v,
  notes: fs.readFileSync(notesFile, "utf8"),
  pub_date: new Date().toISOString(),
  platforms: { "darwin-aarch64": {
    signature: fs.readFileSync(sigFile, "utf8").trim(),
    url: `https://github.com/AndrewJ1234/local-desk/releases/download/v${v}/big-app.app.tar.gz`,
  } },
}, null, 2) + "\n");
' "$VERSION" "$NOTES_FILE" "$OUT/big-app.app.tar.gz.sig" "$OUT/latest.json"

echo "Done. Publish with:"
echo "gh release create v$VERSION $OUT/* --repo AndrewJ1234/local-desk --title v$VERSION --notes-file $NOTES_FILE"
