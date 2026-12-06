#!/bin/bash
set -euo pipefail

# Cuts a release once both registries have published, tagged v<version> from release-version.sh, which the publish jobs shipped.
# The tag is never moved or reused, since a module proxy or registry caches each version for good.

PREV_TAG=$(git describe --tags --match 'v*' --abbrev=0 2>/dev/null || true)
RANGE="${PREV_TAG:+$PREV_TAG..HEAD}"
NOTES=$(git log ${RANGE:-HEAD} --oneline)

# A previous tag already at HEAD on a back-to-back deploy leaves an empty range, so the body still carries the head commit.
NOTES=${NOTES:-$(git log -1 HEAD --oneline)}

NAME=$(jq -r .name package.json)
VERSION=$(scripts/ci/release-version.sh)
LINKS=$(printf '%s\n' \
  "npm: https://www.npmjs.com/package/$NAME/v/$VERSION" \
  "JSR: https://jsr.io/$NAME@$VERSION")

# The tag goes on the commit the checks ran on, never on whatever main points to once the release step runs.
FLAGS=()
if [[ "$VERSION" == *-next.* ]]; then
  FLAGS+=(--prerelease)
fi

gh release create "v$VERSION" "${FLAGS[@]}" --target "$GITHUB_SHA" --title "Release v$VERSION" --notes "$(printf '%s\n\n%s\n' "$LINKS" "$NOTES")"
