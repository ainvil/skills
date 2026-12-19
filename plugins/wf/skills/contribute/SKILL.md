---
name: contribute
description: Use when a skill, rule, hook or habit catalogue of these plugins should change for every project, as in "fix the commit skill", "the pr skill should also …", "make this a change to the skills" or "send this upstream to the skills repo"; when the `audit` or `writing` skill hands over an addition to its general catalogue; or for `/contribute`.
argument-hint: "[what to change]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/scripts/source.sh" *)
---

# Contribute

Change these skills in their source repo, through a PR: $ARGUMENTS

An installed plugin is a read-only copy: the cache is replaced on its next update, so a change made there is lost.
Every change to a skill, a rule, a hook or a catalogue goes to the source repo as a PR, and reaches the projects with their next plugin update once it is merged.

## The source

!`"${CLAUDE_SKILL_DIR}/scripts/source.sh" "${CLAUDE_SKILL_DIR}"`

The `repo:` line names the repo that these plugins were installed from, and the `clone:` line the clone that this skill works in, and whether it exists yet.
For a marketplace install that clone is the one that the profile's `contribute.clone` names, by default `~/.cache/claude-skills/<repo>`: made on first use, then kept and fetched.
If the plugins were linked in from a clone, or the marketplace was added from a folder, it is that folder.
Pass each `note:` line to the user: the profile has a problem, and its default is used.
If the repo is `unknown`, ask the user for it.

## Is the change worth making

A change here reaches every project, and every sentence it adds is one more that each session reads.
So check two things before you change anything:

- **The change names the failure it fixes:** what ran, what the skill, rule or hook did, and what was expected instead.
  A failure that a session showed counts.
  So does a step that cost far more time or tokens than its result was worth.
  An idea that a skill could be better, with no failure behind it, does not.
- **Nobody has proposed the idea before.**
  Search the source repo's open and closed issues and PRs for it, with `gh search issues --repo <repo> "<keywords>"` and `gh search prs --repo <repo> "<keywords>"`.
  An issue closed as "not planned" holds an idea that was turned down, and its comments give the reason.
  Do not propose that idea again unless the failure is new, and then say what changed.

If the change does not name a failure, tell the user so, and stop.
When the user turns a change down, close the issue that holds it as "not planned", with the reason as the comment: `gh issue close <n> --repo <repo> --reason "not planned" --comment "<reason>"`.
If no issue holds it, file one that states the idea, and close it the same way, so that a later search finds it.

## 1. Here or in the project

Decide this first.
A change that only the session's project needs stays in the project's settings, the nearest `.claude/skill-config/` at or above the working directory: a value in `project.yml`, a block override in `<skill>.njk`, a project rule in `rules/`, or a habit in `audit/`.
Make that change there, in the repo that holds the settings, and stop.

The test is the "What goes where" section of the source repo's `CLAUDE.md`: no project facts in a skill, and blockr's workflow is the reference.
A difference between projects that is a value but has no profile key yet is a change here: the new key, with its default, goes to the source repo, and the project's value to its profile.
If the change could go either way, ask the user.

## 2. Prepare the clone and a worktree

1. **If the clone is absent**, make it once: `gh repo clone <repo> <clone>`. It is kept for every later change.
2. **Fetch**: `git -C <clone> fetch origin`.
3. **Add a worktree for the change**, from the remote's default branch, and work only there:
   `git -C <clone> worktree add <clone>.worktrees/<branch> -b <branch> origin/<default>`.
   The clone's own checkout is never touched, so a change runs alongside others and alongside a user who edits the folder.
4. **Without push access**, push to a fork: if `gh repo view <repo> --json viewerPermission --jq .viewerPermission` reports `READ` or `TRIAGE`, run `gh repo fork <repo> --remote=false` and add the fork to the clone as the remote `fork`.

The session's working directory stays in the project.
Address the worktree by absolute path, with `git -C <worktree>` and `(cd <worktree> && <command>)`; in the steps below, "the clone" means this worktree.

## 3. Edit the source

Before the edit, read two files of the clone in full:

- The `CLAUDE.md` says where each kind of change goes, how a templated skill is built, and the shape a skill keeps.
- The `CONTRIBUTING.md` says how to edit, check and review a change.

Then edit:

- Edit the source, never the installed copy (`${CLAUDE_SKILL_DIR}`, anything under `~/.claude/plugins`) and never the rendered text that the session shows.
  A templated skill's text is in its `template.md.njk` and in the layers it includes (`layers/lang/<language>/`, `layers/release/<target>/`, `layers/setup/<frontend>/`), a rule's in `rules/<name>.md.njk` or a language layer's `rules/`, a catalogue entry in the skill's `references/`, and a profile key in `profile.schema.yml`.
- An issue in the source repo gets the branch name `<n>-<descriptor>`; without one, a short descriptive name.
- The repo is public: write examples in general terms, with no name, data or link from the session's project, as the `public-text` rule says.

## 4. Check and review the change

Follow the clone's `CONTRIBUTING.md` from its checks to its prose check.

## 5. Open the PR

Commit in the clone with the message that passed the prose check: an imperative subject under 70 characters, and a body that says why.
Push the branch to `origin`, or to `fork` without push access, and open the PR against the default branch:

```sh
gh pr create --repo <repo> --base <default> [--head <me>:<branch>] --title "<subject>" --body "<body>"
```

The body is a short `## Summary` of two to five bullets, and `Fixes #<n>` when an issue stands behind it.
Say what prompted the change in general terms, such as "a correction in a project's review", never by the project's name or its issues.
Open the PR yourself rather than through `/pr`, which reads the session's project's profile, not the source repo's.
Never merge it.

Then tell the user the PR's link, and that the change reaches the project with its next plugin update once the PR is merged.
Until then the session runs the installed copy.
Name the worktree that holds the branch: review fixes go there.
Once the PR is merged, remove it with `git -C <clone> worktree remove <worktree>`.
