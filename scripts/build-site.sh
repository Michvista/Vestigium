#!/usr/bin/env bash
# Builds the landing page (site/) with a fresh copy of the VS Code extension in it.
# Used by Render as the static site's build command.
set -euo pipefail
cd "$(dirname "$0")/.."
# npm 10 can crash on these lockfiles ("Exit handler never called"); use npm 11.
NPM="npx -y npm@11"
(cd apps/web && $NPM ci --no-audit --no-fund)
(cd apps/vscode && $NPM ci --no-audit --no-fund && npm run package)
cp apps/vscode/vestigium.vsix site/vestigium.vsix
VERSION=$(node -p "require('./apps/vscode/package.json').version")
SIZE=$(node -p "Math.round(require('fs').statSync('site/vestigium.vsix').size / 1e6)")
sed -i "s|<span id=\"ver\">[^<]*</span> · [0-9]* MB|<span id=\"ver\">v${VERSION}</span> · ${SIZE} MB|" site/index.html
echo "site ready: vestigium.vsix v${VERSION}, ${SIZE} MB"
