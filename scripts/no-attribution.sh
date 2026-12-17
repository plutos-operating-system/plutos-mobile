#!/usr/bin/env bash
# Repository hygiene: no tool attribution anywhere (the same rule as plutos-os).
#   scripts/no-attribution.sh [RANGE]      (default RANGE: main..HEAD)
# Exits 1 if
#   - a commit message in RANGE contains a co-author trailer, "generated with"
#     or the assistant's vendor name (any case);
#   - an assistant notes file or folder is tracked (the vendor-named .md file,
#     the vendor-named dot folder, or .superpowers/);
#   - a tracked text file outside docs/ contains the vendor name (any case).
# docs/ is not scanned: the design documents there record who settled what.
# The words are joined from pieces so this file does not hold them.
set -u
RANGE="${1:-main..HEAD}"
cd "$(git rev-parse --show-toplevel)" || exit 2

NAME="cla""ude"
TRAILER="co-authored""-by"
GEN="generated"" with"
fail=0

if ! commits="$(git rev-list "$RANGE" 2>&1)"; then
  echo "no-attribution: cannot read range $RANGE: $commits" >&2
  exit 2
fi
for c in $commits; do
  if git log -1 --format=%B "$c" | grep -qiE "$TRAILER|$GEN|$NAME"; then
    echo "attribution in the message of commit $(git rev-parse --short "$c")"
    fail=1
  fi
done

tracked="$(git ls-files)"
if printf '%s\n' "$tracked" | grep -qiE "(^|/)(${NAME}(\.local)?\.md$|\.${NAME}/|\.superpowers/)"; then
  printf '%s\n' "$tracked" | grep -iE "(^|/)(${NAME}(\.local)?\.md$|\.${NAME}/|\.superpowers/)" | sed 's/^/tracked notes file: /'
  fail=1
fi

while IFS= read -r f; do
  [ -f "$f" ] || continue
  if grep -qiI "$NAME" -- "$f"; then
    echo "vendor name in tracked file: $f"
    fail=1
  fi
done < <(git ls-files -- . ':!docs')

if [ "$fail" = 0 ]; then echo "no-attribution: ok ($RANGE)"; fi
exit "$fail"
