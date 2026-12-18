#!/bin/sh
# Merges a PR of a rewrite's pages, once the user has given the go-ahead:
#   merge-pages.sh <owner/repo> <pr>
# Run it in the background. It waits for the PR's required checks to report,
# queues the PR if its base branch has a merge queue and merges it with a
# squash otherwise, then waits. It prints MERGED once the PR has merged, and
# "OPEN none" when the PR left the queue without merging, so that the caller
# reads the PR once more and the failed run's log.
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
for _ in $(seq 60); do
  gh pr checks "$PR" -R "$REPO" --required >/dev/null 2>&1 && break
  sleep 5
done
if [ -n "$(queued)" ]; then
  gh api graphql -F id="$(gh pr view "$PR" -R "$REPO" --json id --jq .id)" -f query='
    mutation($id:ID!){enqueuePullRequest(input:{pullRequestId:$id}){clientMutationId}}' >/dev/null
else
  gh pr merge "$PR" -R "$REPO" --squash --delete-branch >/dev/null || { state; exit 1; }
fi
until S=$(state) && case $S in MERGED* | "OPEN none") true ;; *) false ;; esac; do
  sleep 20
done
echo "$S"
