# Making the change

Make a change to these skills in a worktree of their source repo, and open its PR.
The `<repo>` and the `<clone>` are those that the `contribute` skill's `repo:` and `clone:` lines name, `<default>` is the repo's default branch, and `<n>` is the number of the issue that the change is for.

## 1. Prepare the clone and a task env

First read the issue in full: `gh issue view <n> --repo <repo> --comments`.

If the brief names a worktree, an earlier subagent made the change there: go on in that worktree, and skip the rest of this step.

1. **Make a task env for the change**, and work only in its worktree:
   `<skill>/scripts/worktree.sh <repo> <clone> <n> <descriptor>`.
   Here `<skill>` is the parent of the directory that holds this file, and `<descriptor>` is a few words joined by hyphens.
   The script makes the clone if it is absent and fetches.
   Then it creates the task env `<n>-<descriptor>` of the `work` skill, with a worktree of the clone on the branch `<n>-<descriptor>`.
   It prints the env, the worktree, the env's scratch directory, the branch and its base, `origin/<default>`.
   The clone's own checkout is never touched, so a change runs alongside others and alongside a user who edits the folder.
   If the script stops, do not make the env or the worktree by hand.
   Return its message to the session that started you, or solve it with the user if none did.
   An env or a branch that the message names may belong to another session, so do not touch either one without the user's word.
   The env that the script creates belongs to the session that started you, and you work in it as part of that session.
2. **Without push access**, push to a fork: if `gh repo view <repo> --json viewerPermission --jq .viewerPermission` reports `READ` or `TRIAGE`, run `gh repo fork <repo> --remote=false` and add the fork to the clone as the remote `fork`.

Your working directory stays where it is.
Address the worktree by absolute path, with `git -C <worktree>` and `(cd <worktree> && <command>)`.
Write every other file, such as a diff, a draft or a log, to the env's scratch directory, never to `/tmp`.

## 2. Edit the source

Before the edit, read two files of the worktree in full:

- The `CLAUDE.md` says where each kind of change goes, how a templated skill is built, and the shape a skill keeps.
- The `CONTRIBUTING.md` says how to edit, check and review a change.

Then edit:

- Edit the source, never the installed copy (anything under `~/.claude/plugins`) and never the rendered text of a skill.
  A templated skill's text is in its `template.md.njk` and in the layers that the template includes: `layers/lang/<language>/`, `layers/release/<target>/`, `layers/harness/<harness>/`, `layers/frontend/<frontend>/` and `layers/default/`.
  A rule's text is in `rules/<name>.md.njk` or in a language layer's `rules/`.
  A catalogue entry is in the skill's `references/`, and a profile key in `profile.schema.yml`.
- The repo is public: write examples in general terms, with no name, data or link from the project that the change comes from, as the `public-text` rule says.
  If you have that project's `CLAUDE.md` in your context, take nothing from it into the change, the commit message or the PR.

## 3. Check and review the change

Follow the worktree's `CONTRIBUTING.md` from its checks to its prose check.

If the change holds code, the code audit comes between the two.
Run it yourself if you are the session that the user talks to.
A subagent lacks the workflow tool that the audit needs, so it hands the audit back:

1. Stage the change, and write its diff to a file in the scratch directory: `git -C <worktree> diff --cached --merge-base origin/<default> > <file>`.
2. Stop before the prose check and the commit.
   Return the paths of the diff and the worktree, and say that the change needs the audit.
   The session that started you continues you with the findings.
3. Check each finding in the code, and fix those that hold.
   Then go on with the prose check.

If a subagent needs a decision from the user, it stops in the same way, and returns the question.

## 4. Open the PR

Commit in the worktree with the message that passed the prose check: an imperative subject under 70 characters, and a body that says why.
Push the branch to `origin`, or to `fork` without push access, and open the PR against the default branch:

```sh
gh pr create --repo <repo> --base <default> [--head <me>:<branch>] --title "<subject>" --body "<body>"
```

The body is a short `## Summary` of two to five bullets, and ends with `Fixes #<n>`.
Say what prompted the change in general terms, such as "a correction in a project's review", never by the project's name or its issues.
Open the PR yourself rather than through `/pr`, which reads the profile of the project around the working directory, not the source repo's.
Never merge it.

## 5. Wait for CI

Wait for the PR's CI without asking, after you open the PR and after each later push:

```sh
<skill>/../../scripts/wait-checks.sh <repo> <pr> "$(git -C <worktree> rev-parse HEAD)"
```

If a session started you, run the script in the foreground, with the longest timeout that the tool allows.
That session takes the end of your turn as your result.
If the script did not print a line, start it again.

The `monitor_ci` block of the worktree's `plugins/nvl/skills/pr/template.md.njk` says what each outcome means and what to do about it.
Read the block, and follow it until CI is green, also for a conflict or for checks that never start.
Stop before that only if a change on the branch cannot turn CI green, or if the fix would go beyond the issue.

## 6. Return the result

Return these to the session that started you, or tell the user if none did, and leave out the edit itself:

- The PR's link
- The line that `wait-checks.sh` printed for the last commit that you pushed and, if it is not `green`, the cause and why you could not fix it
- The env, the worktree's path and its branch, since review fixes go there
- The review that each part of the change got
- Each finding that you left, with the reason
