#!/usr/bin/env bash
# Wait for CI on a commit, or for the workflows that a pushed tag starts,
# then print one line with the outcome.
#
# Usage: wait-runs.sh OWNER/REPO SHA [TAG]
#   SHA: the full commit.
#   TAG: count only the workflow runs of this tag. Without it, every check
#        and status on the commit counts.
#
# The script exits with a code for each outcome:
#   0  green: every run has finished, and none has failed
#   1  red: every run has finished, and one has failed or was cancelled
#   2  the arguments are wrong
#   3  none: GitHub reported no run for two minutes
#   4  approval: each run that is left waits for a person to approve it
#   6  API error: every call failed for five minutes
# A run that did not print a line was killed, and its exit code is not an outcome.

set -u
if [ $# -lt 2 ] || [ $# -gt 3 ] || [ ${#2} -ne 40 ]; then
  echo "usage: wait-runs.sh OWNER/REPO FULL-SHA [TAG]"
  exit 2
fi
REPO=$1 SHA=$2 TAG=${3:-}

# Prints a line "state<TAB>name<TAB>link" per run, or gh's error. A state is
# the conclusion of a finished run, and otherwise its status.
runs() {
  local checks statuses
  if [ -n "$TAG" ]; then
    gh run list --repo "$REPO" --commit "$SHA" --branch "$TAG" --limit 100 --json status,conclusion,workflowName,url \
      --jq '.[] | [if .status == "completed" then .conclusion else .status end, .workflowName, .url] | @tsv' 2>&1
    return
  fi
  checks=$(gh api --paginate "repos/$REPO/commits/$SHA/check-runs?per_page=100" \
    --jq '.check_runs[] | [if .status == "completed" then .conclusion else .status end, .name, .html_url] | @tsv' 2>&1) ||
    { echo "$checks"; return 1; }
  statuses=$(gh api "repos/$REPO/commits/$SHA/status?per_page=100" \
    --jq '.statuses[] | [.state, .context, .target_url] | @tsv' 2>&1) ||
    { echo "$statuses"; return 1; }
  sed '/^$/d' <<< "$checks"$'\n'"$statuses"
}

named() { awk -F '\t' -v s="$1" '$1 == s { printf "%s%s", sep, $2; sep = ", " }' <<< "$2"; }

# Sets OUTCOME and CODE if this poll shows one. Fails if a call failed.
poll() {
  local list
  OUTCOME=""
  OUT=$(runs) || return 1
  # Each run is ok, failed, waits for an approval, or still runs.
  list=$(awk -F '\t' 'NF {
    s = "running"
    if ($1 ~ /^(success|neutral|skipped)$/) s = "ok"
    else if ($1 ~ /^(failure|error|cancelled|timed_out|action_required|startup_failure|stale)$/) s = "failed"
    else if ($1 == "waiting") s = "approval"
    print s "\t" $2 " (" $1 ") " $3
  }' <<< "$OUT")
  if [ -z "$list" ]; then
    NONE=$((NONE + 1))
    if [ "$NONE" -ge 4 ]; then OUTCOME="none: GitHub reports no run on ${TAG:-$SHA}" CODE=3; fi
  elif grep -q '^running' <<< "$list"; then
    return 0
  elif grep -q '^approval' <<< "$list"; then
    OUTCOME="approval: $(named approval "$list")" CODE=4
  elif grep -q '^failed' <<< "$list"; then
    OUTCOME="red: $(named failed "$list")" CODE=1
  else
    OUTCOME="green: $(awk 'END { print NR }' <<< "$list") finished on ${TAG:-$SHA}" CODE=0
  fi
  return 0
}

NONE=0 ERRORS=0 LAST=""
while true; do
  if poll; then
    ERRORS=0
    # An outcome counts once two polls in a row show it: when one workflow
    # finishes, the next one is not reported yet.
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
