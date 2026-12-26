#!/bin/bash
set -euo pipefail

# Publishes the release tagged $TAG to JSR, which skips a version it already holds.

VERSION=${TAG#v}
: "${VERSION:?the release job passed no tag}"

# The published manifest carries the release version, which this job's checkout alone holds, so the tree is dirty by that one field.
jq --arg version "$VERSION" '.version = $version' jsr.json > jsr.json.next
mv jsr.json.next jsr.json

# crush's zod schemas and drizzle tables carry the types their values infer, which JSR cannot read without a full type check, so it publishes them as they are.
vp exec jsr publish --allow-slow-types --allow-dirty
