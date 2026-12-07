#!/usr/bin/env bash
# Fetch the Linux engine runtime: a pinned Node.js plus the Joplin CLI packages.
# The result is build output for acdev and must never be committed.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
NODE_VERSION=${NODE_VERSION:-22.23.4}
JOPLIN_VERSION=${JOPLIN_VERSION:-3.7.1}
RUNTIME="$ROOT/engine/runtime"
DIST="https://nodejs.org/dist/v$NODE_VERSION"

if [ "$(uname -s)" != "Linux" ] || [ "$(uname -m)" != "x86_64" ]; then
  echo "fetch-runtime: run on Linux x86_64 (the Dopame target), not $(uname -s) $(uname -m)" >&2
  exit 1
fi

mkdir -p "$RUNTIME"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

current_node=
if [ -x "$RUNTIME/node/bin/node" ]; then
  current_node=$("$RUNTIME/node/bin/node" --version 2>/dev/null || true)
fi

if [ "$current_node" != "v$NODE_VERSION" ]; then
  echo "fetch-runtime: downloading Node $NODE_VERSION"
  curl -fsSL --retry 3 -o "$tmp/node-v$NODE_VERSION-linux-x64.tar.xz" "$DIST/node-v$NODE_VERSION-linux-x64.tar.xz"
  curl -fsSL --retry 3 -o "$tmp/SHASUMS256.txt" "$DIST/SHASUMS256.txt"
  (cd "$tmp" && grep " node-v$NODE_VERSION-linux-x64.tar.xz\$" SHASUMS256.txt | sha256sum -c -)
  rm -rf "$RUNTIME/node"
  tar -xJf "$tmp/node-v$NODE_VERSION-linux-x64.tar.xz" -C "$RUNTIME"
  mv "$RUNTIME/node-v$NODE_VERSION-linux-x64" "$RUNTIME/node"
else
  echo "fetch-runtime: Node $NODE_VERSION already present"
fi

mkdir -p "$RUNTIME/app"
cp "$ROOT/scripts/runtime-package.json" "$RUNTIME/app/package.json"

if [ -f "$ROOT/scripts/runtime-package-lock.json" ]; then
  cp "$ROOT/scripts/runtime-package-lock.json" "$RUNTIME/app/package-lock.json"
  (cd "$RUNTIME/app" && PATH="$RUNTIME/node/bin:$PATH" npm ci --omit=dev --no-audit --no-fund --loglevel=error)
else
  (cd "$RUNTIME/app" && PATH="$RUNTIME/node/bin:$PATH" npm install --omit=dev --no-audit --no-fund --loglevel=error)
fi

# Documentation, source maps, and test fixtures are not used at runtime.
find "$RUNTIME/app/node_modules" -type f \
  \( -name '*.md' -o -name '*.markdown' -o -name '*.map' -o -name '*.ts' \) -delete 2>/dev/null || true
find "$RUNTIME/app/node_modules" -type d \
  \( -name test -o -name tests -o -name __tests__ -o -name .github \) -prune -exec rm -rf {} + 2>/dev/null || true

echo "fetch-runtime: node $("$RUNTIME/node/bin/node" --version), joplin $JOPLIN_VERSION"
du -sh "$RUNTIME"
