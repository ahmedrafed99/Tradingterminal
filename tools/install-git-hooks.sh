#!/bin/sh
# Makes git run the tests before every commit. Git does not share hooks through the repo,
# so run this once per clone, from anywhere in the repo: sh tools/install-git-hooks.sh

cd "$(git rev-parse --show-toplevel)" || exit 1
hook=".git/hooks/pre-commit"
call='sh tools/run-tests.sh || exit 1'

[ -f "$hook" ] || printf '#!/bin/sh\n' > "$hook"

if grep -qF "$call" "$hook"; then
  echo "Tests already run before every commit."
  exit 0
fi

# Right after the first line, so a failing commit leaves nothing else changed
{ head -n 1 "$hook"; printf '\n# Tests must pass (tools/install-git-hooks.sh)\n%s\n' "$call"; tail -n +2 "$hook"; } > "$hook.new"
mv "$hook.new" "$hook"
chmod +x "$hook"
echo "Done: tests now run before every commit."
