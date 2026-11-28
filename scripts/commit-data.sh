#!/usr/bin/env bash
# Commits one data folder and pushes it, for the daily collector workflows.
#
#   bash scripts/commit-data.sh "<path> [<path> ...]" <commit message>
#
# Two collectors run each morning and push to the same branch, so a push can be rejected because
# the other one pushed first. They never touch the same files, so rebasing and pushing again
# always works; it is tried a few times.
set -euo pipefail

path="$1"
message="$2"

# Vercel deploys a commit only when its author belongs to the project's account.
git config user.name "Nawaz Ali"
git config user.email "fojiphoto161@gmail.com"

# Unquoted on purpose: the first argument may list several folders, separated by spaces.
# shellcheck disable=SC2086
git add -- $path
if git diff --cached --quiet; then
  echo "No change in $path."
  exit 0
fi
git commit -q -m "$message"

for attempt in 1 2 3 4 5; do
  if git push -q; then
    echo "Pushed: $message"
    exit 0
  fi
  echo "Push rejected (attempt $attempt). Rebasing on the latest branch and trying again."
  sleep $((attempt * 5))
  git pull -q --rebase
done
echo "Could not push after 5 attempts."
exit 1
