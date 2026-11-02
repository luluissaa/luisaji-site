#!/bin/sh
# scripts/sync.sh — `npm run sync`
#
# Pulls every entry from the catalogue (the only source of content) into
# data/, then validates and builds. Never commits or pushes. See CLAUDE.md.

set -e
cd "$(dirname "$0")/.."
CATALOGUE="${CATALOGUE_DIR:-../../personal website catalogue}"
[ -f "$CATALOGUE/_tools/entry.py" ] || { echo "Catalogue not found at \"$CATALOGUE\" (set CATALOGUE_DIR)."; exit 1; }

# Every sync starts from a recorded catalogue version, so a page on the site
# can always be traced back to a catalogue commit.
if [ -d "$CATALOGUE/.git" ] && [ -n "$(git -C "$CATALOGUE" status --porcelain)" ]; then
  echo "The catalogue has uncommitted changes. Commit them there first:"
  git -C "$CATALOGUE" status --short
  exit 1
fi

# entry.py needs PyYAML. Use the system python3 if it has it; otherwise a
# private .venv here, since Homebrew's Python refuses `pip install --user`.
PY=python3
if ! python3 -c 'import yaml' 2>/dev/null; then
  if ! .venv/bin/python -c 'import yaml' 2>/dev/null; then
    echo "Setting up .venv with PyYAML (first run only)..."
    python3 -m venv .venv
    .venv/bin/pip install -q pyyaml
  fi
  PY=.venv/bin/python
fi

"$PY" -I "$CATALOGUE/_tools/entry.py" sync-all
node scripts/validate.js
out=$(node scripts/build.js) || { echo "$out"; exit 1; }
echo "$out" | grep -v '^  wrote' || true

echo
echo "Data changes (review before committing):"
git status --short -- data
git diff --stat -- data
