#!/bin/sh
# Runs every test (app and server) and stops at the first failure.
# The git pre-commit hook calls it, so a failure blocks the commit.
# Run by hand from anywhere in the repo: sh tools/run-tests.sh

# Uppercase drive letter: started from "c:\..." the tests load themselves twice and find nothing
cd "$(git rev-parse --show-toplevel | sed 's/^\([a-z]\):/\U\1:/')" || exit 1

for part in frontend backend; do
  if ! output=$(cd "$part" && npm test 2>&1); then
    echo "$output"
    echo
    echo "[tests] FAILED in $part/ - nothing was committed."
    echo "[tests] Fix the cause, or check with the owner if the change was intended. See docs/shared/testing/."
    exit 1
  fi
  echo "[tests] $part passed"
done
