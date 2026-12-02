#!/bin/sh
# Production gate (spec FR-12): a Claude Code PreToolUse hook for Bash.
# The rules live in production-gate.mjs; this wrapper only makes sure Node is there.
# Exit 2 blocks the command; exit 0 lets it run. stdin (the hook JSON) passes through.

if ! command -v node >/dev/null 2>&1; then
  echo "Blocked by the production gate: Node.js is not on PATH, so the gate can't check this command. This needs Sankar's explicit OK at that moment. Ask him; he runs it himself in Terminal." >&2
  exit 2
fi

exec node "$(dirname "$0")/production-gate.mjs"
