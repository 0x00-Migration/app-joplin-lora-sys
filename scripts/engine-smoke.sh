#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
exec "$ROOT/engine/runtime/node/bin/node" "$ROOT/scripts/engine-smoke.mjs"
