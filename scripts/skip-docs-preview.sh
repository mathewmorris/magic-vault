#!/usr/bin/env bash
# Vercel runs this before every build (ignoreCommand in vercel.json) to skip
# the preview for a branch that only changes docs: Markdown files anywhere and
# everything in docs/. Exit 0 skips the build, exit 1 builds it.
#
# It looks at the whole branch against main, not only the last commit, and
# builds whenever it can't tell. Production always builds.
set -uo pipefail

build() {
  echo "Building: $1"
  exit 1
}

[ "${VERCEL_ENV:-}" = "preview" ] || build "not a preview"

# Vercel's clone only has the last 10 commits, so get enough history of both
# sides to find where the branch left main.
repo="${PREVIEW_REPO_URL:-https://github.com/${VERCEL_GIT_REPO_OWNER:-}/${VERCEL_GIT_REPO_SLUG:-}.git}"
head=$(git rev-parse HEAD) || build "no git history"
git fetch --quiet --no-tags --depth=200 "$repo" "+refs/heads/main:refs/preview/main" "$head" || build "couldn't fetch main"
changed=$(git diff --name-only --no-renames "refs/preview/main...$head") || build "couldn't compare with main"
[ -n "$changed" ] || build "nothing changed against main"

other=$(grep -vE '^docs/|\.md$' <<<"$changed")
[ -z "$other" ] || build "more than docs changed, like $(head -n 1 <<<"$other")"

echo "Only docs changed, so no preview."
exit 0
