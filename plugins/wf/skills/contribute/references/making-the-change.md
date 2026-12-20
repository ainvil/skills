# Making the change

Make a change to these skills in a worktree of their source repo, and open its PR.
The `<repo>` and the `<clone>` are those that the `contribute` skill's `repo:` and `clone:` lines name, and `<default>` is the repo's default branch.

## 1. Prepare the clone and a worktree

If the brief names a worktree, an earlier subagent made the change there: go on in that worktree, and skip this step.

1. **If the clone is absent**, make it once: `gh repo clone <repo> <clone>`. It is kept for every later change.
2. **Fetch**: `git -C <clone> fetch origin`.
3. **Add a worktree for the change**, from the remote's default branch, and work only there:
   `git -C <clone> worktree add <clone>.worktrees/<branch> -b <branch> origin/<default>`.
   The clone's own checkout is never touched, so a change runs alongside others and alongside a user who edits the folder.
4. **Without push access**, push to a fork: if `gh repo view <repo> --json viewerPermission --jq .viewerPermission` reports `READ` or `TRIAGE`, run `gh repo fork <repo> --remote=false` and add the fork to the clone as the remote `fork`.

Your working directory stays where it is.
Address the worktree by absolute path, with `git -C <worktree>` and `(cd <worktree> && <command>)`.

## 2. Edit the source

Before the edit, read two files of the worktree in full:

- The `CLAUDE.md` says where each kind of change goes, how a templated skill is built, and the shape a skill keeps.
- The `CONTRIBUTING.md` says how to edit, check and review a change.

Then edit:

- Edit the source, never the installed copy (anything under `~/.claude/plugins`) and never the rendered text of a skill.
  A templated skill's text is in its `template.md.njk` and in the layers that the template includes: `layers/lang/<language>/`, `layers/release/<target>/`, `layers/harness/<harness>/`, `layers/frontend/<frontend>/` and `layers/default/`.
  A rule's text is in `rules/<name>.md.njk` or in a language layer's `rules/`.
  A catalogue entry is in the skill's `references/`, and a profile key in `profile.schema.yml`.
- An issue in the source repo gets the branch name `<n>-<descriptor>`; without one, a short descriptive name.
- The repo is public: write examples in general terms, with no name, data or link from the project that the change comes from, as the `public-text` rule says.
  If you have that project's `CLAUDE.md` in your context, take nothing from it into the change, the commit message or the PR.

## 3. Check and review the change

Follow the worktree's `CONTRIBUTING.md` from its checks to its prose check.

If the change holds code, the code audit comes between the two.
Run it yourself if you are the session that the user talks to.
A subagent lacks the workflow tool that the audit needs, so it hands the audit back:

1. Stage the change, and write its diff to a file outside the worktree: `git -C <worktree> diff --cached --merge-base origin/<default> > <file>`.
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

The body is a short `## Summary` of two to five bullets, and `Fixes #<n>` when an issue stands behind it.
Say what prompted the change in general terms, such as "a correction in a project's review", never by the project's name or its issues.
Open the PR yourself rather than through `/pr`, which reads the profile of the project around the working directory, not the source repo's.
Never merge it.

Then return these to the session that started you, or tell the user if none did, and leave out the edit itself:

- The PR's link
- The worktree's path and its branch, since review fixes go there
- The review that each part of the change got
- Each finding that you left, with the reason
