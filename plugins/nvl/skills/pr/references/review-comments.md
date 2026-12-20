# Responding to review comments

Reply to each inline comment **on its own thread**, and **resolve the threads you have fully settled**.
The reply belongs where the comment lives, not in a separate digest the reviewer has to cross-reference.

## Reply inline

Thread the reply to the comment with the REST `in_reply_to`:

```sh
gh api repos/OWNER/REPO/pulls/N/comments \
  -F in_reply_to=<comment_id> \
  -F body=@"${WORK_WORKSPACE:-$HOME/projects}/.tasks/<id>/scratch/reply.md"
```

Draft the reply in the work env's `scratch/`, never in the worktree, where it would show up as an untracked file.
Without a work env, use a scratch directory outside every repo.
The `<comment_id>` is the comment's REST `id`, from `gh api repos/OWNER/REPO/pulls/N/comments`.

## Resolve a settled thread

List the threads to map each comment to its thread node id, then resolve:

```sh
gh api graphql -f query='{ repository(owner:"OWNER", name:"REPO") {
  pullRequest(number:N) { reviewThreads(first:50) { nodes {
    id isResolved comments(first:1){nodes{databaseId path line}} }}}}}'

gh api graphql -f query='mutation { resolveReviewThread(
  input:{threadId:"<thread_id>"}){ thread { isResolved } } }'
```

A thread's first-comment `databaseId` maps it to the inline comment you replied to.

## Rules

- **Resolve only what you actually settled.** For an open design question, or a point you push back on, reply with your reasoning and leave the thread open for the reviewer.
  Never resolve your own side of a discussion.
- A single top-level comment is fine only as an optional high-level summary **in addition to** the inline replies, never as a substitute.
- Comment bodies follow the `github-prose` rule: one line per paragraph, no hard wrapping.
