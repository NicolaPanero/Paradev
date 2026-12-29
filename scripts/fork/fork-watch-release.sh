#!/usr/bin/env bash
# Runs a failed release again when GitHub never gave it a runner, and tells the owner about any other failure.
# RUN_ID is the finished release run; without it the newest one is checked.
set -euo pipefail

repo="$GITHUB_REPOSITORY"
# GitHub drops a job without a runner after 15 minutes and allows 50 reruns: one try each hour for two days.
max_attempts=48
retry_delay=45m
notice_attempt=3

run_id="${RUN_ID:-}"
if [ -z "$run_id" ]; then
  run_id=$(gh api "repos/$repo/actions/workflows/fork-release.yml/runs?per_page=1" --jq '.workflow_runs[0].id // empty')
fi
[ -n "$run_id" ] || { echo "No release run"; exit 0; }

stop_unless_still_failed() {
  read -r status conclusion attempt sha < <(gh api "repos/$repo/actions/runs/$run_id" \
    --jq '[.status, .conclusion // "none", .run_attempt, .head_sha] | join(" ")')
  if [ "$status" != completed ] || [ "$conclusion" != failure ]; then
    echo "Release run $run_id: $status, $conclusion"
    exit 0
  fi
  if [ "$(gh api "repos/$repo/commits/fork/main" --jq .sha)" != "$sha" ]; then
    echo "Release run $run_id is for an older commit"
    exit 0
  fi
  if [ "$(gh api "repos/$repo/releases?per_page=20" --jq "any(.[]; .target_commitish == \"$sha\" and (.draft | not))")" = true ]; then
    echo "The release of $sha was published by hand"
    exit 0
  fi
}
stop_unless_still_failed

waiting=$(gh api "repos/$repo/actions/runs/$run_id/jobs?per_page=100" --jq \
  '[.jobs[] | select((.conclusion == "cancelled" or .conclusion == "failure") and .runner_id == 0 and (.steps | length) == 0)][0].id // empty')
if [ -n "$waiting" ] && [ "$attempt" -lt "$max_attempts" ]; then
  if [ -n "${RUN_ID:-}" ]; then
    failed_attempt="$attempt"
    echo "Job $waiting never got a runner (attempt $attempt); running it again in $retry_delay"
    sleep "$retry_delay"
    stop_unless_still_failed
    [ "$attempt" = "$failed_attempt" ] || { echo "Attempt $attempt already ran"; exit 0; }
  fi
  gh api --method POST "repos/$repo/actions/jobs/$waiting/rerun"
  [ "$attempt" -eq "$notice_attempt" ] || exit 0
  reason="GitHub did not provide a runner after $attempt attempts. The build tries again every hour, up to $max_attempts times."
elif [ -n "$waiting" ]; then
  reason="GitHub did not provide a runner after $attempt attempts."
else
  reason="A check or a build step failed."
fi
marker="<!-- fork-release-watch $run_id $attempt -->"
pull=$(gh api "repos/$repo/commits/$sha/pulls" --jq '.[0].number // empty')
if [ -z "$pull" ]; then
  echo "::error::Release run $run_id failed. $reason"
  exit 1
fi
comments=$(gh api --paginate "repos/$repo/issues/$pull/comments" --jq '.[].body')
if [[ "$comments" == *"$marker"* ]]; then
  echo "Failure already reported on #$pull"
  exit 0
fi
gh api --method POST "repos/$repo/issues/$pull/comments" -f body="$marker
The release build of this change failed, so no new version is available. $reason
https://github.com/$repo/actions/runs/$run_id"
