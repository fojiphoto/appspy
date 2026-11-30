#!/usr/bin/env bash
# Commits one data folder and pushes it, for the daily collector workflows.
#
#   bash scripts/commit-data.sh "<path> [<path> ...]" <commit message>
#
# Two collectors run each morning and push to the same branch, so a push can be rejected because
# the other one pushed first; then the commit is rebased and pushed again, a few times.
#
# The two collectors never touch the same files, but a data commit made by hand while a run was
# collecting does: on 2026-11-30 a re-sharding of public/data/steam/details pushed mid-run made the
# rebase stop on a conflict, and the run's whole day of data (with its follower counts) was lost.
# A run's data is always the newest, so on a conflict its version wins (-X theirs: during a rebase
# "theirs" is the commit being replayed, which is this run's).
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
  if ! git pull -q --rebase -X theirs; then
    # A conflict -X theirs cannot settle (a file deleted on one side): stop the rebase and start
    # again from the branch as it is now, re-adding this run's files on top.
    git rebase --abort 2>/dev/null || true
    saved=$(mktemp -d)
    # shellcheck disable=SC2086
    cp -r --parents $path "$saved"/
    git fetch -q origin
    git reset -q --hard "@{u}"
    cp -r "$saved"/. .
    # shellcheck disable=SC2086
    git add -- $path
    git diff --cached --quiet || git commit -q -m "$message"
  fi
done
echo "Could not push after 5 attempts."
exit 1
