#!/usr/bin/env bash
# Copy this worktree to the Linux test host and run a command there.
# The engine runtime, node_modules, git metadata, and app data stay local.
set -euo pipefail

HOST=${LAB_HOST:-acam-lab}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEST=${LAB_DEST:-"~/tmp/$(basename "$ROOT")"}

if [ $# -eq 0 ]; then
  echo "usage: scripts/lab-run.sh <command...>" >&2
  exit 2
fi

rsync -az --delete \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.acde' \
  --exclude '.data' \
  --exclude 'engine/runtime' \
  "$ROOT/" "$HOST:$DEST/"

ssh "$HOST" "cd $DEST && $(printf '%q ' "$@")"
