#!/usr/bin/env bash
# Prints "skip=true" when <sha> must not be deployed any more: main has a newer commit that CI passed (it
# has its own deploy run) or that someone deployed by hand. CI runs can finish out of order.
# Usage: scripts/check-newer-deploy.sh <sha> <deploy workflow file>   (needs gh and the full history)
set -euo pipefail

sha=$1
workflow=$2
succeeded() {
  gh api "repos/{owner}/{repo}/actions/workflows/$1/runs?branch=main&event=$2&status=success&per_page=100" \
    --jq '.workflow_runs[].head_sha'
}

git merge-base --is-ancestor "$sha" origin/main
newer=$(git rev-list "$sha..origin/main")
passed=$(succeeded ci.yml push)
manual=$(succeeded "$workflow" workflow_dispatch)
if found=$(grep -Fx -m 1 -f <(printf '%s\n' "$passed" "$manual") <<< "$newer") && [ -n "$found" ]; then
  echo "Skipping $sha: $found is newer and has its own deploy." >&2
  echo "skip=true"
fi
