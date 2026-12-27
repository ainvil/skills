#!/usr/bin/env bash
# Print the facts that a release of a Go module depends on, one per line.
# The script fetches from origin, and reads the commit there. It does not
# change the working tree or the local branch.
#
# Usage: preflight.sh CHECKOUT [MODULE-DIR]
#   MODULE-DIR: the module's directory in the repo, such as client. A dot
#               names the root. If the repo has only one module, the
#               argument may be left out.
#
# The facts `repo`, `branch` and `module` name the GitHub repo, its default
# branch and the module's path. The others are:
# - The commit to release, which is the last one of that branch on origin: `commit`
# - The major versions that the module's path allows: `major`
# - The last release up to that major version, or none: `last`
# - What the tag holds before the version, such as client/, or none: `prefix`
# - The number of commits to the module since the last release: `changes`
#
# It exits with 1, and a line that says why, if it cannot print them.

set -uo pipefail
fail() { echo "error: $*"; exit 1; }
[ $# -ge 1 ] && [ $# -le 2 ] || fail "usage: preflight.sh CHECKOUT [MODULE-DIR]"
TOP=$(git -C "$1" rev-parse --show-toplevel) || fail "$1 is not a git checkout"
cd "$TOP" || fail "$TOP cannot be entered"
git fetch --quiet --no-tags origin || fail "the fetch from origin failed"
BRANCH=$(git ls-remote --symref origin HEAD | awk '$1 == "ref:" { sub("^refs/heads/", "", $2); print $2 }')
[ -n "$BRANCH" ] || fail "origin does not name a default branch"
COMMIT=$(git rev-parse --verify --quiet "refs/remotes/origin/$BRANCH") || fail "origin/$BRANCH is not fetched"

# The directories of the modules. A dot stands for the root.
MODULES=$(git ls-tree -r --name-only "$COMMIT" | grep -E '(^|/)go\.mod$' |
  grep -vE '(^|/)(testdata|vendor)/' | sed -E 's#^go\.mod$#./go.mod#; s#/go\.mod$##')
[ -n "$MODULES" ] || fail "origin/$BRANCH does not hold a go.mod"
if [ $# -eq 2 ]; then
  DIR=${2#./} DIR=${DIR%/}
  grep -qxF -- "${DIR:=.}" <<< "$MODULES" || fail "$DIR does not hold a module. These directories do: ${MODULES//$'\n'/, }"
else
  [ "$(wc -l <<< "$MODULES")" -eq 1 ] || fail "the repo has several modules, so name the directory of one: ${MODULES//$'\n'/, }"
  DIR=$MODULES
fi
MODULE=$(git show "$COMMIT:$DIR/go.mod" | awk '$1 == "module" { gsub(/["`]/, "", $2); print $2; exit }')
[ -n "$MODULE" ] || fail "the go.mod in $DIR does not name its module"

# From version 2 on, the path ends in the major version, as /v2. A path on
# gopkg.in always ends in it, as .v1.
MAJOR=$(sed -nE 's#^.*/v([0-9]+)$#\1#p; s#^gopkg\.in/.*\.v([0-9]+)$#\1#p' <<< "$MODULE")
if [ -n "$MAJOR" ]; then ALLOWED="v$MAJOR" MAX=$MAJOR; else ALLOWED="v0 or v1" MAX=1; fi

# The tag's prefix is the module's directory, without a last element that is
# only the major version, as v2 or client/v2.
PREFIX=$DIR/
[ "$DIR" = . ] && PREFIX=""
if [[ -n "$MAJOR" && "$MODULE" = */"v$MAJOR" && "/$PREFIX" = */"v$MAJOR/" ]]; then
  PREFIX=${PREFIX%"v$MAJOR/"}
fi

# The tags come from origin, since a tag that was never pushed is no release.
TAGS=$(git ls-remote --tags --refs origin) || fail "origin did not list its tags"
LAST=$(awk -v p="refs/tags/$PREFIX" 'index($2, p) == 1 { print substr($2, length(p) + 1) }' <<< "$TAGS" |
  grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' |
  awk -F '[v.]' -v max="$MAX" '$2 + 0 <= max + 0' | sort -V | tail -n 1)
RANGE=$COMMIT
if [ -n "$LAST" ]; then
  # Only this tag is fetched, since other tags, such as nightly, may move.
  git fetch --quiet --no-tags origin "refs/tags/$PREFIX$LAST:refs/tags/$PREFIX$LAST" ||
    fail "the tag $PREFIX$LAST on origin cannot be fetched. A local tag of that name may differ"
  RANGE="refs/tags/$PREFIX$LAST..$COMMIT"
fi
# A directory with a go.mod of its own is not a part of the module around it.
PATHS=("$DIR")
while read -r other; do
  if [ "$other" != "$DIR" ] && [[ "$DIR" = . || "$other" = "$DIR"/* ]]; then PATHS+=(":(exclude)$other"); fi
done <<< "$MODULES"
CHANGES=$(git rev-list --count "$RANGE" -- "${PATHS[@]}") || fail "git cannot count the commits since $PREFIX$LAST"

# The last two parts of the URL. The rest may hold a token.
REPO=$(git remote get-url origin | sed -E 's#\.git$##; s#^.*[:/]([^:/]+/[^:/]+)$#\1#')
printf '%-8s %s\n' repo "$REPO" branch "$BRANCH" commit "$COMMIT" module "$MODULE" major "$ALLOWED" \
  last "${LAST:-none}" prefix "${PREFIX:-none}" changes "$CHANGES"
