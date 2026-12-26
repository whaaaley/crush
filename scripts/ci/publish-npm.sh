#!/bin/bash
set -euo pipefail

# Publishes the release tagged $TAG to npm, unless npm already has it.

NAME=$(jq -r .name package.json)
VERSION=${TAG#v}
: "${VERSION:?the release job passed no tag}"

if npm view "$NAME@$VERSION" version >/dev/null 2>&1; then
  echo "npm already has $NAME@$VERSION"
  exit 0
fi

# npm trusts this workflow only once the package exists, so its first publish reads NPM_TOKEN from a throwaway config this one command uses.
if [ -n "${NPM_TOKEN:-}" ]; then
  CONFIG=$(mktemp)
  trap 'rm -f "$CONFIG"' EXIT
  printf '//registry.npmjs.org/:_authToken=%s\n' "$NPM_TOKEN" > "$CONFIG"
  export NPM_CONFIG_USERCONFIG="$CONFIG"
fi

# The published manifest carries the release version, which this job's checkout alone holds.
npm pkg set version="$VERSION"

# prepack builds dist first, and provenance records which commit and workflow built the package.
# Without --tag, npm refuses a late rerun that would move latest back to an older version.
npm publish --access public --provenance
