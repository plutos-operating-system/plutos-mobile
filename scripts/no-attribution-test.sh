#!/usr/bin/env bash
# Tests for no-attribution.sh, run in throwaway repositories.
#   scripts/no-attribution-test.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK="$HERE/no-attribution.sh"
# Words the check looks for are built here so this file does not hold them.
NAME="Cla""ude"
TRAILER="Co-Authored""-By: Someone <x@example.com>"
GEN="Generated"" with a tool"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
fails=0

new_repo() {
  rm -rf "$TMP/r"; mkdir -p "$TMP/r"; cd "$TMP/r" || exit 2
  git init -q -b main . && git config user.email t@example.com && git config user.name T
  git config commit.gpgsign false
  mkdir -p src docs android ios .github
  echo ok > src/a.ts; echo ok > docs/d.md
  git add -A && git commit -q -m "base"
  git checkout -q -b work
}
commit() { git add -A && git commit -q -m "$1"; }
expect() { # name want-exit [args...]
  local name="$1" want="$2"; shift 2
  bash "$CHECK" "$@" >"$TMP/out" 2>&1; local got=$?
  if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name (exit $got, want $want)"; sed 's/^/     /' "$TMP/out"; fails=$((fails+1)); fi
}

new_repo; echo x > src/b.ts; commit "plain change"
expect "clean range passes" 0
expect "explicit range passes" 0 main..HEAD

new_repo; echo x > src/b.ts; commit "change

$TRAILER"
expect "co-author trailer fails" 1

new_repo; echo x > src/b.ts; commit "change ($GEN)"
expect "generated-with line fails" 1

new_repo; echo x > src/b.ts; commit "ask $(echo "$NAME" | tr A-Z a-z) about it"
expect "vendor name in message fails (case-insensitive)" 1

new_repo; echo x > src/b.ts; commit "old"; git commit -q --allow-empty -m "$NAME was here"; echo y > src/c.ts; commit "newer"
expect "bad commit outside the range is ignored" 0 HEAD~1..HEAD
expect "bad commit inside the range fails" 1 HEAD~2..HEAD

new_repo; echo x > "CL""AUDE.md"; commit "add notes"
expect "tracked agent notes file fails" 1

new_repo; echo x > "ios/CL""AUDE.md"; commit "add nested notes"
expect "nested agent notes file fails" 1

new_repo; mkdir .cla"ude"; echo x > .cla"ude"/settings.json; commit "add config"
expect "tracked agent folder fails" 1

new_repo; mkdir .superpowers; echo x > .superpowers/p.md; commit "add plans"
expect "tracked .superpowers fails" 1

for f in src/x.ts android/x.gradle ios/x.swift .github/x.yml README.md; do
  new_repo; echo "made by $NAME" > "$f"; commit "add file"
  expect "vendor name in $f fails" 1
done

new_repo; echo "the review settled it ($NAME)" > docs/rule.md; commit "docs"
expect "docs are not scanned" 0

new_repo; echo x > src/b.ts; commit "plain"
printf '.cla''ude/\nCL''AUDE.md\n' > "$TMP/excl"; cp "$TMP/excl" .git/info/exclude
mkdir .cla"ude"; echo x > .cla"ude"/s.json; echo x > "CL""AUDE.md"
expect "untracked ignored files are fine" 0

[ "$fails" = 0 ] && echo "ALL OK" || { echo "$fails failed"; exit 1; }
