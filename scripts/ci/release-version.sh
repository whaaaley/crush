#!/bin/bash
set -euo pipefail

# Prints the version a release run ships: package.json's major and minor, with the workflow's run number as the patch.
# GitHub keeps a run's number and commit on a rerun, so a version always names one commit, and the tag and both registries share it.

if [ -z "${GITHUB_RUN_NUMBER:-}" ]; then
  echo "GITHUB_RUN_NUMBER is not set" >&2
  exit 1
fi

MINOR=$(jq -r '.version | split(".")[0:2] | join(".")' package.json)
echo "$MINOR.$GITHUB_RUN_NUMBER"
