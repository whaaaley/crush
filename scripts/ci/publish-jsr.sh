#!/bin/bash
set -euo pipefail

# Publishes this run's release version to JSR, which skips a version it already holds.

VERSION=$(jq -r .version package.json)
JSR_VERSION=$(jq -r .version jsr.json)

# The two manifests describe one release, so a version bumped in only one of them stops here.
if [ "$VERSION" != "$JSR_VERSION" ]; then
  echo "package.json is at $VERSION but jsr.json is at $JSR_VERSION"
  exit 1
fi

# The published manifest carries the release version, which this job's checkout alone holds, so the tree is dirty by that one field.
RELEASE=$(scripts/ci/release-version.sh)
jq --arg version "$RELEASE" '.version = $version' jsr.json > jsr.json.next
mv jsr.json.next jsr.json

# crush's zod schemas and drizzle tables carry the types their values infer, which JSR cannot read without a full type check, so it publishes them as they are.
vp exec jsr publish --allow-slow-types --allow-dirty
