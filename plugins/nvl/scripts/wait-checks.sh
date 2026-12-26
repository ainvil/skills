#!/usr/bin/env bash
# Wait for the checks of a pull request, then print one line with the outcome.
#
# Usage: wait-checks.sh OWNER/REPO PR SHA [--required]
#   SHA: the full commit that the checks must belong to, such as the one just pushed.
#   --required: a failed check counts only if the base branch requires it.
#               If the branch requires none, every check counts. The script
#               also waits for each required check that is not reported yet.
#
# The script exits with a code for each outcome:
#   0  green: every check that GitHub reports has finished, and none that
#      counts has failed. Without --required, the script does not look for a
#      required check that never started, so green does not mean that the PR
#      can merge.
#   1  red: a check that counts has failed or was cancelled
#   2  the arguments are wrong
#   3  no checks: GitHub reported no check for five minutes
#   4  conflict: the branch conflicts with its base, so GitHub does
#      not start a pull_request workflow
#   5  wrong head: the PR's head is not SHA, or not any more
#   6  API error: every call failed for five minutes
#   7  missing, only with --required: the other checks have finished, but
#      GitHub did not report a required check for five minutes
# A run that did not print a line was killed, and its exit code is not an outcome.

set -u
if [ $# -lt 3 ] || [ $# -gt 4 ] || [ "${4:---required}" != --required ] || [ ${#3} -ne 40 ]; then
  echo "usage: wait-checks.sh OWNER/REPO PR FULL-SHA [--required]"
  exit 2
fi
REPO=$1 PR=$2 SHA=$3 REQUIRED=${4:-}

# Prints a line "bucket<TAB>name<TAB>link" per check, or gh's error.
checks() {
  local out
  if ! out=$(gh pr checks "$PR" --repo "$REPO" "$@" --json bucket,name,link \
    --jq '.[] | [.bucket, .name, .link] | @tsv' 2>&1); then
    case $out in
      "no checks reported"* | "no required checks reported"*) return 0 ;;
    esac
    echo "$out"
    return 1
  fi
  echo "$out"
}

# Prints the name of each check that the branch $1 requires, one per line, or
# gh's error. A ruleset and classic branch protection can each require checks.
# The rulesets come from GraphQL, because REST replies with a 403 on a private
# repo whose plan has none. GraphQL shows classic protection only to admins.
required_names() {
  local ruleset classic
  ruleset=$(gh api graphql --paginate -f o="${REPO%/*}" -f r="${REPO#*/}" -f b="refs/heads/$1" \
    -f query='query($o:String!,$r:String!,$b:String!,$endCursor:String){repository(owner:$o,name:$r){
      ref(qualifiedName:$b){rules(first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{
        parameters{... on RequiredStatusChecksParameters{requiredStatusChecks{context}}}}}}}}' \
    --jq '.data.repository.ref.rules.nodes[]
      | .parameters.requiredStatusChecks[]? | [.context] | @tsv' 2>&1) ||
    { echo "$ruleset"; return 1; }
  classic=$(gh api "repos/$REPO/branches/$1" \
    --jq '.protection.required_status_checks.contexts[]? | [.] | @tsv' 2>&1) ||
    { echo "$classic"; return 1; }
  sed '/^$/d' <<< "$ruleset"$'\n'"$classic"
}

# Sets OUTCOME and CODE if this poll shows one. Fails if a call failed.
poll() {
  local head mergeable base all counted failed names missing="" note=""
  OUTCOME=""
  OUT=$(gh pr view "$PR" --repo "$REPO" --json headRefOid,mergeable,baseRefName \
    --jq '"\(.headRefOid) \(.mergeable) \(.baseRefName)"' 2>&1) || return 1
  read -r head mergeable base <<< "$OUT"
  if [ "$head" != "$SHA" ]; then
    # GitHub reports the previous head for a moment after a push.
    BEHIND=$((BEHIND + 1))
    if [ "$SEEN" = 1 ] || [ "$BEHIND" -ge 10 ]; then
      OUTCOME="wrong head: the PR's head is $head, not $SHA" CODE=5
    fi
    return 0
  fi
  SEEN=1

  OUT=$(checks) || return 1
  all=$OUT counted=$OUT
  if [ -n "$REQUIRED" ]; then
    OUT=$(required_names "$base") || return 1
    names=$OUT
    OUT=$(checks --required) || return 1
    if [ -n "$names$OUT" ]; then counted=$OUT; else note=", none of them required"; fi
    missing=$(grep -vxFf <(cut -f 2 <<< "$OUT") <<< "$names" | sort -u)
  fi

  failed=$(awk -F '\t' '$1 == "fail" || $1 == "cancel" { printf "%s%s (%s) %s", sep, $2, $1, $3; sep = ", " }' <<< "$counted")
  if grep -q '^pending' <<< "$all"; then
    MISSING=0
    # A check that needs others, such as one that sums them up, is reported
    # only once they have finished. So while any check runs, the required ones
    # may be missing, and only a failure among those reported is final.
    if [ -n "$failed" ] && [ -z "$note" ]; then OUTCOME="red: $failed" CODE=1; fi
  elif [ -n "$failed" ]; then
    OUTCOME="red: $failed" CODE=1
  elif [ "$mergeable" = CONFLICTING ]; then
    OUTCOME="conflict: the branch conflicts with its base, so GitHub does not start a pull_request workflow" CODE=4
  elif [ -n "$all" ] && [ -n "$missing" ]; then
    MISSING=$((MISSING + 1))
    if [ "$MISSING" -ge 10 ]; then
      OUTCOME="missing: GitHub does not report these required checks on $SHA: ${missing//$'\n'/, }" CODE=7
    fi
  elif [ -n "$all" ]; then
    OUTCOME="green: $(awk 'END { print NR }' <<< "$all") checks finished on $SHA$note" CODE=0
  else
    NONE=$((NONE + 1))
    if [ "$NONE" -ge 10 ]; then OUTCOME="no checks: GitHub reports none on $SHA" CODE=3; fi
  fi
  return 0
}

SEEN=0 BEHIND=0 NONE=0 MISSING=0 ERRORS=0 LAST=""
while true; do
  if poll; then
    ERRORS=0
    # An outcome counts once two polls in a row show it: for a moment after a
    # push, a re-run or a finished job, the next check is not reported yet.
    if [ -n "$OUTCOME" ] && [ "$OUTCOME" = "$LAST" ]; then
      echo "$OUTCOME"
      exit "$CODE"
    fi
    LAST=$OUTCOME
  else
    ERRORS=$((ERRORS + 1))
    if [ "$ERRORS" -ge 10 ]; then
      echo "API error: ${OUT%%$'\n'*}"
      exit 6
    fi
  fi
  sleep 30
done
