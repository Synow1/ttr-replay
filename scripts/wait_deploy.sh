#!/bin/bash
# Waits until GitHub has finished deploying the commit that is checked out here. Needs `gh`. Run it in the background.
sha=$(git -C "$(dirname "$0")" rev-parse HEAD)
while :; do
  s=$(gh api "repos/Synow1/ttr-replay/commits/$sha/check-runs" --jq '[.check_runs[]|select(.name=="deploy" and .conclusion!="skipped" and .conclusion!="cancelled")][0]|"\(.status) \(.conclusion)"')
  case "$s" in "completed success") echo "deployed ${sha:0:7}"; sleep 8; exit 0 ;; completed*) echo "failed: $s"; exit 1 ;; esac
  sleep 10
done
