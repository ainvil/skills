# Reviewing a change of your own

Follow this once for each change that you or the user wrote: `/fix` does so before the PR opens, and `/pr`, `/merge` and `/review` do so for an open PR that nobody has reviewed.
Work in the worktree that holds the branch.
If there is none, set one up with `/work`.

1. **Audit the change**, once, against the branch that the PR merges into:

   ```sh
   git fetch origin
   git diff "origin/<base>...HEAD" > "$SCRATCH/change.diff"
   ```

   ```
   /audit change $SCRATCH/change.diff <worktree> <owner>/<repo> <the issue it closes>
   ```

   Its subagents do not run anything, so check each finding yourself.
   Run `/writing check` on each prose file that the audit lists as left out, and on the comments that the diff adds.
2. **Read the diff for what the catalogue does not hold:**
   - Edge cases, such as the inverse of what the code does in one direction.
   - Code paths that no test covers, and new tests that would pass without the change.
   - Changes that together allow something that none of them allows alone.
   - Code outside the diff that no longer fits the change.
   - A change to the package's version: take it out unless the issue asks for it, since the user sets versions.
3. **Fix what you agree with**, and `/commit`.
   A fix corrects or takes out what the change holds, and adds only what the issue needs.
   If the fixes would make the diff grow beyond that, ask the user first.
   Before you remove code as dead, find everything that still uses it.
   If you leave a finding, give it in the PR body with the reason, or ask the user if you cannot weigh it.
4. **Show the user a change to the UI**, as [ui.md](../../review/references/ui.md) describes.

If the PR is open already, push the fixes and wait for CI again, as `/pr` describes.
