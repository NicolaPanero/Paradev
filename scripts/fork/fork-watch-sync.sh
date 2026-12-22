#!/usr/bin/env bash
# GitHub can drop a schedule without an error. Starts the upstream sync when it has not run for three days.
set -euo pipefail

repo="$GITHUB_REPOSITORY"
workflow=fork-sync-upstream.yml
max_age=$((3 * 24 * 60 * 60))

state=$(gh api "repos/$repo/actions/workflows/$workflow" --jq .state)
if [ "$state" = disabled_manually ]; then
  echo "The owner switched the sync off"
  exit 0
fi
last=$(gh api "repos/$repo/actions/workflows/$workflow/runs?per_page=1" --jq '.workflow_runs[0].created_at // "1970-01-01T00:00:00Z" | fromdateiso8601')
age=$((${NOW:-$(date +%s)} - last))
if [ "$age" -lt "$max_age" ]; then
  echo "Last sync $((age / 3600)) hours ago"
  exit 0
fi
echo "::warning::The upstream sync has not run for $((age / 86400)) days; starting it"
if [ "$state" != active ]; then
  gh api --method PUT "repos/$repo/actions/workflows/$workflow/enable"
fi
gh api --method POST "repos/$repo/actions/workflows/$workflow/dispatches" -f ref=fork/main
