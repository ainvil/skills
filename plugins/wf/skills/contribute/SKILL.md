---
name: contribute
description: Use when a skill, rule, hook or habit catalogue of these plugins should change for every project, as in "fix the commit skill", "the pr skill should also …", "make this a change to the skills" or "send this upstream to the skills repo"; when the `audit` or `writing` skill hands over an addition to its general catalogue; or for `/contribute`.
argument-hint: "[what to change]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/scripts/source.sh" *), Bash(python3 "${CLAUDE_SKILL_DIR}/../../scripts/gh-prose-check.py" --diff *)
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
So check three things before you change anything:

- **The change names the failure it fixes:** what ran, what the skill, rule or hook did, and what was expected instead.
  A failure that a session showed counts.
  An idea that a skill could be better, with no failure behind it, does not.
- **The change removes or replaces text before it adds any.**
  First look for the sentence that led the agent astray, and rewrite or delete it.
  Add a sentence only if no existing one can carry the fix.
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
   Install the renderer's packages there, which the checks of step 4 need: `for p in <worktree>/plugins/*/; do (cd "$p" && npm ci --silent); done`.
4. **Without push access**, push to a fork: if `gh repo view <repo> --json viewerPermission --jq .viewerPermission` reports `READ` or `TRIAGE`, run `gh repo fork <repo> --remote=false` and add the fork to the clone as the remote `fork`.

The session's working directory stays in the project.
Address the worktree by absolute path, with `git -C <worktree>` and `node <worktree>/tools/...`; in the steps below, "the clone" means this worktree.

## 3. Edit the source

Read the clone's `CLAUDE.md` before the edit: it says where each kind of change goes, how a templated skill is built, and the shape a skill keeps.

- Edit the source, never the installed copy (`${CLAUDE_SKILL_DIR}`, anything under `~/.claude/plugins`) and never the rendered text that the session shows.
  A templated skill's text is in its `template.md.njk` and in the layers it includes (`layers/lang/<language>/`, `layers/release/<target>/`, `layers/setup/<frontend>/`), a rule's in `rules/<name>.md.njk` or a language layer's `rules/`, a catalogue entry in the skill's `references/`, and a profile key in `profile.schema.yml`.
- An issue in the source repo gets the branch name `<n>-<descriptor>`; without one, a short descriptive name.
- The repo is public: write examples in general terms, with no name, data or link from the session's project, as the `public-text` rule says.

## 4. Run the checks

From the clone:

- Run `node tools/check-templates.mjs`, with the project's settings directory as an argument when the change touches a template that the project overrides or a key it sets.
  It renders every skill with the defaults, in each front end, and with each language layer.
- Run `tools/validate.sh`, which validates the marketplace and the plugin.
- Run `tools/install-check.sh`, which installs the plugins into a throwaway HOME and runs every skill's injection and every SessionStart hook.
- CI runs these on the PR too, and the prose check of step 5, but run them here first: a fix costs less before the push.
- Check the diff and the commit message against the `public-text` rule.

Fix what fails before going on.

## 5. Review the change by file type

Pick the review by what each changed file is, not by the PR as a whole.

- **Text**, which is most changes here: skill templates and `SKILL.md`, rules, references and catalogue entries.
  Check it against the clone's `CLAUDE.md`, under "What goes where" (no project facts, examples in general terms, a project-only change kept in the project's settings) and "Shape" (`SKILL.md` an index under about 300 lines, no sentence that does not change what the agent does), and against the `public-text` rule.
  Never run the code audit on text: its habits are about code, and its subagents find almost nothing there.
  A snippet or template logic in a text file is checked by running it: the template check renders the logic, and a command is run once from the clone.
- **Code**, such as the renderer, the guard scripts, a skill's `scripts/` and the repo's `tools/`, gets the code audit as any change does: `/audit change <diff> <clone> <repo>`, with the whole diff.
  The audit keeps the code files and their comments, and lists the files it left out, which are the text above.

Every change then passes the prose check, code as well as text.
The agent reads a comment or a deny reason as it reads a skill, so their prose matters as much.
Draft the commit message into a file outside the clone first, then run:

```sh
python3 "${CLAUDE_SKILL_DIR}/../../scripts/gh-prose-check.py" --diff <clone> origin/<default> <message file>
```

It checks every line that the change adds, committed or not, and the commit message.
This check uses the same judge as the plugin's stand-in for `gh`, the check on text bound for GitHub.
The judge flags different sentences on each run of the same text, and the merge queue runs the check again.
So one `clean` is not enough: run the check three times in parallel.
Rewrite every finding that any run reports, as the habit's entry in the `writing` skill says.
Then run all three again, until each of them prints `clean`.
If the check cannot run (exit 2), run `/writing check` on the changed lines and the message instead.
A finding you leave as it is, such as a line that only names a command, goes in the PR body with the reason.

Fix what the review finds before opening the PR, and say in the PR body which review each part got, so that a reviewer of the PR picks the same.

## 6. Open the PR

Commit in the clone with the message that passed the prose check: an imperative subject under 70 characters, and a body that says why.
A change made after the check, such as a review fix, goes through the check again before it is pushed.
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
