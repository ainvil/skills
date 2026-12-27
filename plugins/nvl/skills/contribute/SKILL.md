---
name: contribute
description: Use when a skill, rule, hook or habit catalogue of these plugins should change for every project, as in "fix the commit skill", "the pr skill should also …", "make this a change to the skills" or "send this upstream to the skills repo"; when the `audit` or `writing` skill hands over an addition to its general catalogue; or for `/contribute`.
argument-hint: "[what to change]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/scripts/source.sh" *), Bash("${CLAUDE_SKILL_DIR}/scripts/worktree.sh" *)
---

# Contribute

Change these skills in their source repo, through an issue and a PR: $ARGUMENTS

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
  An open issue that covers the change is the one that step 2 uses.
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

## 2. File the issue

Every change needs an open issue in the source repo before the work on it starts, also when you make the change yourself in step 4.
The script that adds the worktree stops without one.
If the search above found an issue, use it, and post what it lacks as a comment.
Otherwise file one.
Follow the `report` skill for either post.
The issue holds these parts:

- The failure: what ran, what the skill, rule or hook did, and what was expected instead
- What it should do instead, with any wording that the user agreed to, word for word
- The skill, rule, hook or file that the change concerns, as far as you know it

The source repo is public, so describe the failure in general terms, without the project's name, data or links.

## 3. Offer a session if another skill handed over the change

If `/retro`, `/audit` or `/writing` handed over the change, do not make it in this session.
Offer a session for the issue instead, as the `report` skill's section "Offer a session for the fix" describes, and stop.
The `/fix` skill needs a main checkout of the source repo in the workspace, so the session's prompt depends on whether there is one:

- **There is one:** the prompt is `/fix <n>`.
- **There is none:** the prompt is `/contribute Make the change of issue <n> in <repo>`, since this skill makes its own clone.
  Name the `clone:` path in place of the main checkout.

If the user asked for the change directly, or this session was started to make the change of an issue, go on with step 4.

## 4. Hand the change to a subagent

The edit, the checks and the PR fill the context of whoever makes them, so a fresh subagent does that work.
Make the change yourself, by following [references/making-the-change.md](references/making-the-change.md), in two cases only:

- The session already works on the source repo: its working directory is a checkout or a worktree of the repo that the `repo:` line names.
- The session has no tool that starts a subagent.

Otherwise do not read that file.
Write a brief with these parts:

- The number of the issue
- Anything that the subagent needs and the issue does not say
- The `repo:` and `clone:` lines above
- The project's settings directory, if the change touches a template that the project overrides or a profile key that it sets

Start a `general-purpose` subagent with the Agent tool.
Its prompt is the brief, and before it this sentence: "Read `${CLAUDE_SKILL_DIR}/references/making-the-change.md` in full, and follow it to make the change below."
Keep the subagent's ID.

The subagent cannot ask the user, and it does not run the code audit.
It stops and returns to you in either case:

- **It has a question:** ask the user, and continue the subagent with the answer.
- **The change holds code:** run `/audit change <diff> <worktree> <repo> <issue>` with the diff and the worktree that it names, and continue the subagent with the findings, or with the word that there are none.
  If the audit names a question in `failed`, pass that on too.

## 5. Report the PR

The subagent waits for the PR's CI before it returns.
If CI is not green and the subagent does not say why it could not fix that, continue the subagent with the failure, without asking the user.

Tell the user:

- The PR's link
- The outcome of its CI and, if CI is not green, the cause
- The review that each part of the change got
- Each finding that the subagent left, with its reason

Say that the change reaches the project with its next plugin update once the PR is merged.
Until then the session runs the installed copy.

Continue the same subagent for review fixes.
If it cannot be continued, start a new one as above, and add the PR's link and the worktree's path to the brief.

Once the PR is merged, remove the change's task env with `/work clean <n>-<descriptor>`.
