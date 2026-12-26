#!/bin/bash
# Starts a collecting run unless the ranking on the site is younger than six hours (sync_channel.mjs would leave it as it is) or a run is already going.
# Called three times a day by a scheduled Claude task, because GitHub skips most of its own scheduled runs. Needs `gh`.
set -euo pipefail
repo=repos/Synow1/ttr-replay/actions/workflows/pages.yml
at=$(curl -sf --max-time 60 "https://synow1.github.io/ttr-replay/data/ladder.json?$(date +%s)" | head -c 40 | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' || true)
age=$(( ($(date +%s) - $(date -ud "${at:-1970-01-01T00:00}" +%s)) / 60 ))
busy=$(gh api "$repo/runs?per_page=10" --jq '[.workflow_runs[]|select(.status!="completed")]|length')
if [ "$age" -lt "${MIN_AGE:-360}" ]; then echo "skip: ranking is $age minutes old"; exit 0; fi
if [ "$busy" -gt 0 ]; then echo "skip: a run is already going"; exit 0; fi
gh api -X POST "$repo/dispatches" -f ref=main -F 'inputs[renew]=true'
echo "started: ranking was $age minutes old"
