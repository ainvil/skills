#!/usr/bin/env bash
# Poll a pull request until the merge queue resolves it, and print one line
# for every terminal state: merged, ejected, left without a reason, never queued.
#
# Usage: watch-queue.sh OWNER/REPO PR SINCE
#   SINCE: UTC time (%Y-%m-%dT%H:%M:%SZ) half a minute before the enqueue;
#          only removals from the queue at or after it count as this enqueue's.

set -u
REPO=$1 PR=$2 SINCE=$3
OWNER=${REPO%/*} NAME=${REPO#*/}

SEEN=0; WAIT=0; GONE=0
while true; do
  OUT=$(gh api graphql -f query='
    query($owner:String!,$repo:String!,$pr:Int!){
      repository(owner:$owner,name:$repo){
        pullRequest(number:$pr){ state mergeQueueEntry{ state } }
      }
    }' -F owner="$OWNER" -F repo="$NAME" -F pr="$PR" \
    --jq '"\(.data.repository.pullRequest.state) \(.data.repository.pullRequest.mergeQueueEntry.state // "none")"' \
    2>/dev/null || echo "api-error -")
  case "$OUT" in
    "MERGED"*) echo "merged: $OUT"; break ;;
    "OPEN none")
      # The newest queue event, as "removed <createdAt> <reason>" or "added".
      EV=$(gh api graphql -f query='
        query($owner:String!,$repo:String!,$pr:Int!){
          repository(owner:$owner,name:$repo){ pullRequest(number:$pr){
            timelineItems(last:1, itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]){
              nodes{ __typename ... on RemovedFromMergeQueueEvent { createdAt reason } } } } }
        }' -F owner="$OWNER" -F repo="$NAME" -F pr="$PR" \
        --jq '.data.repository.pullRequest.timelineItems.nodes[0] |
          if .__typename == "RemovedFromMergeQueueEvent" then "removed \(.createdAt) \(.reason // "")" else "added" end' \
        2>/dev/null)
      read -r KIND AT WHY <<< "$EV"
      if [ "${KIND:-}" = removed ] && [ "${AT//[!0-9]/}" -ge "${SINCE//[!0-9]/}" ]; then
        case "${WHY:-}" in      # removed since the enqueue, whether a poll saw it queued or not
          merged) ;;            # merging: the next poll reads MERGED
          "") GONE=$((GONE + 1))    # the reason is not readable yet
              if [ "$GONE" -ge 4 ]; then echo "left the queue, no reason: $OUT"; break; fi ;;
          *) echo "ejected: $OUT ($WHY)"; break ;;
        esac
      elif [ "$SEEN" = 1 ]; then    # out of the queue, its removal not readable yet
        GONE=$((GONE + 1))
        if [ "$GONE" -ge 4 ]; then echo "left the queue, no reason: $OUT"; break; fi
      else
        WAIT=$((WAIT + 1))
        if [ "$WAIT" -ge 10 ]; then echo "never queued: $OUT"; break; fi
      fi ;;
    "OPEN"*) SEEN=1; GONE=0 ;;  # QUEUED, AWAITING_CHECKS, …: still in the queue
  esac
  sleep 30
done
