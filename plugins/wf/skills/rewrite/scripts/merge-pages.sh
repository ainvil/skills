#!/bin/sh
# Merges a PR of a rewrite's pages, once the user has given the go-ahead:
#   merge-pages.sh <owner/repo> <pr>
# Run it in the background. It runs these steps:
# 1. It waits for the PR's required checks to report.
# 2. If the PR's base branch has a merge queue, it queues the PR. Otherwise
#    it merges the PR with a squash.
# 3. It waits for the merge, for two hours at most. It prints MERGED once
# the PR has merged, CLOSED when someone closed it, and "OPEN none" when the
# PR left the queue without merging, so that the caller reads the PR once more
# and the failed run's log. It exits with status 1 on anything but MERGED.
set -u
REPO=$1
PR=$2
state() {
  gh api graphql -F o="${REPO%/*}" -F r="${REPO#*/}" -F n="$PR" \
    -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){
      pullRequest(number:$n){state mergeQueueEntry{state}}}}' \
    --jq '.data.repository.pullRequest | "\(.state) \(.mergeQueueEntry.state // "none")"'
}
queued() {
  gh api graphql -F o="${REPO%/*}" -F r="${REPO#*/}" -F n="$PR" \
    -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){
      pullRequest(number:$n){baseRefName} }}' --jq '.data.repository.pullRequest.baseRefName' |
    xargs -I{} gh api graphql -F o="${REPO%/*}" -F r="${REPO#*/}" -F b={} \
      -f query='query($o:String!,$r:String!,$b:String!){repository(owner:$o,name:$r){
        mergeQueue(branch:$b){id}}}' --jq '.data.repository.mergeQueue.id // empty'
}
# While a check is pending, gh pr checks exits with 8. Any other status means
# that the checks have reported, or that the repo requires none.
for _ in $(seq 60); do
  gh pr checks "$PR" -R "$REPO" --required >/dev/null 2>&1
  [ $? -eq 8 ] || break
  sleep 5
done
if [ -n "$(queued)" ]; then
  gh api graphql -F id="$(gh pr view "$PR" -R "$REPO" --json id --jq .id)" -f query='
    mutation($id:ID!){enqueuePullRequest(input:{pullRequestId:$id}){clientMutationId}}' >/dev/null
else
  gh pr merge "$PR" -R "$REPO" --squash --delete-branch >/dev/null || { state; exit 1; }
fi
for _ in $(seq 360); do
  S=$(state) && case $S in
    MERGED*) echo MERGED; exit 0 ;;
    CLOSED*) echo CLOSED; exit 1 ;;
    "OPEN none") echo "$S"; exit 1 ;;
  esac
  sleep 20
done
echo "still waiting after two hours: $S"
exit 1
