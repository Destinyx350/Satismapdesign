#!/usr/bin/env bash
# Rebuild js/vendor/anthropic-sdk.mjs: the official Anthropic SDK bundled for browsers.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
cd "$TMP"
npm init -y >/dev/null
npm install --silent @anthropic-ai/sdk esbuild
echo 'export { default } from "@anthropic-ai/sdk";' > entry.mjs
npx esbuild entry.mjs --bundle --format=esm --platform=browser --minify --legal-comments=eof --outfile="$ROOT/js/vendor/anthropic-sdk.mjs"
cp node_modules/@anthropic-ai/sdk/LICENSE "$ROOT/js/vendor/ANTHROPIC-SDK-LICENSE"
echo "Bundled @anthropic-ai/sdk $(node -p "require('@anthropic-ai/sdk/package.json').version")"
rm -rf "$TMP"
