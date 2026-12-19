# The queue path

Every PR into a branch with a merge queue goes through the queue, the user's own included.
The queue runs CI fresh on a `merge_group` ref, so you do not gate on the PR branch's checks before enqueueing.

## Enqueue

```sh
gh pr ready "$PR"

# The watcher counts the queue's removals of the PR from this time on:
# half a minute before the enqueue, since the queue's clock may run behind ours.
SINCE=$(date -u -d '30 seconds ago' +%Y-%m-%dT%H:%M:%SZ)

if [ "$(gh api "repos/$REPO/pulls/$PR" --jq '.stack != null')" = true ]; then
  gh api -X PUT "repos/$REPO/pulls/$PR/merge-async" \
    -H "X-GitHub-Api-Version: 2026-03-10" \
    -f sha="$(gh pr view "$PR" --json headRefOid --jq .headRefOid)" \
    -f merge_action=merge_queue
else
  PR_NODE_ID=$(gh pr view "$PR" --json id --jq .id)
  gh api graphql -f query='
  mutation($id: ID!) {
    enqueuePullRequest(input: {pullRequestId: $id}) {
      mergeQueueEntry { id position enqueuedAt }
    }
  }' -F id="$PR_NODE_ID"
fi
```

**Why GraphQL and not `gh pr merge`:** if the required checks have not passed on the PR ref (typical for a queue, whose expensive checks run only on the `merge_group` ref), `gh pr merge` turns on auto-merge instead of enqueueing, and auto-merge then waits forever for checks that never run on the PR ref.

**A PR in a native GitHub stack takes the REST call.** Such a PR's timeline shows `added_to_stack`, and `gh api repos/$REPO/pulls/$PR` carries a non-null `stack`.
GitHub refuses `enqueuePullRequest` for every PR in a stack and wants `PUT …/merge-async` with `merge_action=merge_queue` and the head `sha`.
It answers 202 and enqueues in the background.
It rejects `merge_method`, `commit_title` and `commit_message` with a 422, because the queue's ruleset sets the method.
It merges every PR in the stack up to and including this one, so enqueue the bottom PR.
A PR that is only based on another PR's branch is not a stack: its `stack` is null and it takes the GraphQL call.

## Refusals

An enqueue can be refused, and the reason tells you what to do.
Read the error rather than retrying:

- *"Pull request has merge conflicts and Pull request not in mergeable state"*: the base moved.
  Merge it in, re-run the local gate, push, and enqueue again.
- *"N of M required status checks are in progress"*: this repo's queue wants the PR's own checks green first, not only the `merge_group` ones.
  Wait for them as `/pr` waits for CI, with the head-SHA check, then enqueue.
- *"At least 1 approving review is required"*: the PR lacks an approval the queue wants.
  For someone else's PR, a push after the approval may have dismissed it, so approve again and enqueue again.
  For the user's own PR, stop and tell the user.
  The queue has taken the user's own PR unapproved under a ruleset that requires an approval, but that is not to be relied on, and `--admin` is never the way around it.
- *"This pull request is part of a stack and must be enqueued using the asynchronous merge REST API"*: the PR belongs to a native stack; the block above takes the REST route for it.

For any other refusal, stop and tell the user.

**A clean merge is not a passing merge.** Git resolves text, not meaning: two branches can change the same counter to the same value for different reasons and merge without a conflict while the correct value is now different.
After merging the base into the branch, always re-run the full local gate before pushing; the merge commit is new code that nothing has tested yet.

## Watch the outcome on the PR, not on a workflow run

A repo can run several workflows on `merge_group` (a check matrix and a deploy, say), each a separate run on the same `gh-readonly-queue/<branch>/pr-<PR>-<sha>` ref, and the queue ejects the PR if any of them fails.
Watching "the run for the ref" silently picks whichever sorts first, reports its green and misses the other one ejecting the PR.
The PR's own state aggregates every run; it is the single source of truth.
(`gh run watch` is unreliable on these refs anyway: its per-job call 404s and it exits 0 early.)

This is the one wait with no `gh` verb, so a poll loop is warranted here.
Run the skill's `scripts/watch-queue.sh` as step 2a of SKILL.md gives the command and the tool.
It prints one line on every terminal state, since a watcher that echoes only the merge leaves silence and ejection looking alike:

- `merged`, once the PR reads `MERGED`.
- `ejected (<reason>)`, for a removal at or after `SINCE` with a reason other than `merged`, such as `failed_checks` or `merge_conflict`.
  This holds whether or not a poll saw the PR in the queue: the queue has ejected a PR for a conflict 16 seconds after the enqueue, before the first poll.
  A removal of an earlier enqueue lies before `SINCE`, so it does not count.
- `left the queue, no reason`, when the PR stays out of the queue for two minutes without a readable reason.
  The queue drops its entry a moment before the PR turns `MERGED`, and for a moment after a removal the timeline may not show it; a removal without a reason has been taken for an ejection a second before that PR merged.
- `never queued`, when the PR shows up neither in the queue nor in a removal within five minutes.
  The REST route enqueues in the background, so the first poll can come before the entry exists.

An `exit code 144` with an empty output file is the watcher killed by a signal, not a queue verdict.
Check first whether a `pkill -f` of your own matched its own shell (see `/pr`).

### The monitor will die mid-wait: plan for it

A monitor lives and dies with the session that armed it, and a queue wait routinely outlives one.
Expect the monitor to expire or to come back `stopped`, without a verdict.
Either one means that nothing watches the queue any more.
It does not mean that the PR is still queued.

Recover in this order, ahead of anything else in the turn:

1. **Re-read the outcome** with `gh pr view "$PR" --json state,mergedAt`: the API, never the dead task's output file.
2. **Re-arm unless that read gave a terminal verdict, and re-arm before you report.** A still-queued state is not a verdict, and neither is a failed API call.
   Reporting starts a conversation, and if you leave the re-arm until after it, the next question can push it out.
3. **If it merged while unobserved, say so and how long ago**, then go straight to the steps after the merge: a merge is not finished until they have run.

**Do not wait for the death notice.** It reaches you only when the session next wakes, which can be long after the queue resolved; a PR has sat merged and unreported for 28 minutes that way.
While a queue wait is outstanding, open every turn with the re-read in step 1 and close it having armed a watcher.

**Never tell the user a monitor "is armed and will report".** You cannot observe whether it is still alive.
Report what the last re-read said and that you armed a watcher this turn.

**One wait, one watcher.** Nothing armed inside a session survives its teardown, and a second watcher for redundancy is no fix: redundant pollers are what buried a death notice before (the `ci-monitoring` rule).
To replace a watcher you cannot confirm is alive, stop it first, as the `ci-monitoring` rule says.

## Confirm, or diagnose the ejection

```sh
gh pr view "$PR" --json state,mergedAt

# on ejection: every workflow that failed on the queue's ref
gh run list --repo "$REPO" --event merge_group --limit 20 \
  --json databaseId,headBranch,workflowName,conclusion \
  --jq "[.[] | select((.headBranch | contains(\"pr-$PR-\")) and .conclusion==\"failure\")][] | \"\(.workflowName)  \(.databaseId)\""
```

State must be `MERGED`.
If it is `OPEN`, the queue ejected the PR: name every failed run, pull its logs (`gh api repos/$REPO/actions/jobs/<id>/logs` is more reliable than `gh run view --log` on these refs), diagnose, fix on the branch and enqueue again.
Do not go on to the steps after the merge.
An ejection you judge to be a flake still earns a diagnosis first, and whether it earns an issue is decided as the `pr` skill's flaky-failure rule says: not by recurrence, but by whether we could have prevented it.
Re-enqueue without a code fix only for a failure that diagnosis showed to be infrastructure (a runner crash, a network timeout), never for a failing test.

To take a PR that is still queued out of the queue for a fix:

```sh
gh api graphql -f query='mutation($id: ID!) {
  dequeuePullRequest(input: {id: $id}) { mergeQueueEntry { id } } }' \
  -F id="$(gh pr view "$PR" --json id --jq .id)"
```
