---
name: catch-up
description: Use when the user comes back to a session and wants to know where its work stands, as in "catch me up", "where were we?", "what's the state of this?", "what are you waiting on me for?" or `/catch-up`.
argument-hint: "[what to focus on]"
---

# Catch up

Tell the user where this session's work stands now, and what waits on them: $ARGUMENTS

The conversation says what was true when each turn ran.
Since then a PR may have merged, a reviewer may have commented, or another change may have fixed the problem.
So take the goal, the decisions and the open questions from the conversation, and read every state again.

Only read: do not commit, push, rebase, comment or close anything.

## 1. Collect what the session works on

From the conversation, or from its summary after a compaction, list:

- The issue, the PR, the branch and the task env.
- Each background process that the session started, by its PID or task ID.
- Each decision that the user made, and what they ruled out.
- Each question to the user that has no answer yet.

Leave out what the session does not have.
A session without a PR or an issue gets a report on the rest.

## 2. Read the live state

Run this for each PR, from the worktree that holds its branch, or from the main checkout if that worktree is gone:

```sh
PR=<number>
git fetch origin
gh pr view "$PR" --json title,url,body,state,isDraft,mergedAt,mergedBy,baseRefName,headRefOid,mergeable,reviewDecision,comments,reviews
gh pr checks "$PR"
gh api graphql -F owner='{owner}' -F repo='{repo}' -F pr="$PR" -f query='
  query($owner: String!, $repo: String!, $pr: Int!) {
    repository(owner: $owner, name: $repo) { pullRequest(number: $pr) {
      reviewThreads(first: 100) { nodes { isResolved path line
        comments(last: 1) { nodes { author { login } createdAt body } } } } } } }' \
  --jq '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not)'
```

Then check the rest:

- **The issue:** its state and its newer comments, with `gh issue view <n> --json title,url,state,comments`.
- **The worktree:** uncommitted changes and unpushed commits.
- **The background processes:** whether each one still runs, and what it printed.
- **Whether the work is still needed:** skip this once the PR has merged.
  Search for another PR that names the issue, with `gh pr list --search "<issue number> in:body" --state all`.
  Read what the base branch gained in the files that the branch changes, with `git log -p HEAD..origin/<base> -- <files>`.
  Then say whether the problem still exists there, and whether the fix still fits.

If a command fails, report that state as unknown.
An error from `gh` does not mean that there is no PR.
If the live state contradicts the conversation, report the live state and say what changed.

## 3. Report

The user has forgotten the details, so write for someone who reads only this message.
Keep it short enough to read in 15 seconds, and leave out a part that has nothing to say:

- **What this is:** the problem and why it matters, in one sentence.
- **Where it stands:** what is built, with a link to the PR and the issue, the state of CI and of the review, and what changed since the user's last message.
- **What is left:** the work that remains, in at most three points.
- **What waits on you:** each open question or approval, with what the user needs to answer it and your recommendation.
  Leave out a question that the live state has settled.

End with the one next step.
If it is the user's, ask for it as the last line.
If it is yours, such as a fix for red CI, name it and ask whether to go on.
If the work has landed, say so first, and name only the cleanup that remains, such as a task env.
If the work is no longer needed, say so first, with the evidence, and recommend closing the PR or the issue.
Do not list the commits or retell how the work went.
