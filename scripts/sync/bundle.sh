#!/bin/sh
set -eu
cd "$(dirname "$0")"
target=../../additions/browser/components/cloakfox
npm ci --ignore-scripts --no-audit
bundle() {
  node_modules/.bin/esbuild "$1" --bundle --format=esm --platform=browser --minify --outfile="$target/$2"
}
bundle entry.mjs SyncJOSE.sys.mjs
bundle qr-reader.mjs content/sync-qr-reader.mjs
cp node_modules/qrcode-generator/dist/qrcode.mjs "$target/content/sync-qr.mjs"
