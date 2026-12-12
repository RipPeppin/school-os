#!/usr/bin/env bash
# Fails when a changed file is on the .github/CODEOWNERS list and the pull request isn't approved.
# Usage: scripts/check-sensitive-paths.sh <approved: true|false> < changed-files.txt
set -euo pipefail

# git reads CODEOWNERS patterns as ignore rules, the syntax CODEOWNERS borrows. An empty repo, so
# this repo's own .gitignore has no say.
rules=$(mktemp -d)
trap 'rm -rf "$rules"' EXIT
git init -q "$rules"
grep -vE '^\s*(#|$)' "$(dirname "$0")/../.github/CODEOWNERS" | awk '{print $1}' > "$rules/.git/info/exclude"

# Exit 1 only means that nothing matched.
touched=$(git -C "$rules" -c core.excludesFile= check-ignore --no-index --stdin) || [ $? -eq 1 ]

if [ -z "$touched" ]; then
  echo "No sensitive files changed."
elif [ "$1" = true ]; then
  printf 'Approved by the owner with the human-approved label:\n%s\n' "$touched"
else
  printf '%s\n' "This pull request changes sensitive files:" "$touched" "" \
    "Owner: review these files, then add the human-approved label. A new push removes it." \
    "Agents: never add this label. Ask the owner to review."
  exit 1
fi
