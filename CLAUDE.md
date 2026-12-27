# CLAUDE.md

Shared skills, consumed by several projects. See README.md for the layout.

**Before the first edit, read [CONTRIBUTING.md](CONTRIBUTING.md) in full.**
It says how to edit, check and review a change, and what runs before the commit.

- Skills are written for Claude Code, in Anthropic's plugin format, and
  run in pi too. Claude-only features (`` !`cmd` `` injection,
  `$ARGUMENTS`, `${CLAUDE_SKILL_DIR}`, `argument-hint`,
  `disable-model-invocation`) are fine to use: pi gets them from the
  plugin's extension (below), not from copies. Should another harness ever
  be needed, emulate Claude Code there the same way, or generate copies
  from this source, rather than restricting the source to a portable
  subset.

## What goes where

- No project facts in a skill: repo or package names, issue numbers,
  reviewers, project-only branches or tools. A skill detects what it can
  from the repo it runs in (e.g. `air.toml` vs `.lintr`) and reads the rest
  from the project's profile (below).
- **blockr's workflow is the reference.** A template's text is blockr's,
  with its project facts turned into profile values; where projects
  differ, blockr's way wins unless the difference is a value.
- Examples are fine and often the best part of a skill, but say what they
  show in general terms; a project's package names as the only
  illustration are not. Examples carry no links to the PRs or issues
  they came from, and rules no "Taught by" lines: the sentence holds the
  lesson.
- Project-only skills (one project's release target, its dev servers),
  its rules, guidance and settings live with the project, not here.
- **This repo is meant to be public.** Nothing goes in that a private repo
  holds, no link into one, and no detail of a client's data, deployment or
  infrastructure. Check against the `public-text` rule before committing.

## Project settings: profile first, blocks second

A skill that varies by project is a Nunjucks template, `template.md.njk`
(Jinja's syntax). A project varies it in two ways, in this order:

1. **Values, from the project profile** `.claude/skill-config/project.yml`,
   which the template reads as `project.*`: strings, lists, enums and
   switches, such as the repos' owners, the formatting gate or whether
   issues build on design pages. The schema, `plugins/nvl/profile.schema.yml`,
   defines every key with its type, default and description; defaults describe a
   single-repo project. A
   difference between projects becomes a key when it is a value; a new key
   is cheaper than a project carrying a section of its own.
2. **Blocks, for prose no value captures.** Every `##` section is a named
   block, which a project extends (`{{ super() | trim }}` plus its text) or
   replaces; a few inner blocks sit where prose varies mid-section (release
   CI, build traps, audit's reading notes). This is the escape hatch, not
   the way to configure a skill: an override that only restates a value
   belongs in the profile.

- **`SKILL.md`** holds only the frontmatter, with an `allowed-tools` entry
  that approves the render script; the heading and every line that uses
  `$ARGUMENTS` or `$0` (injected output is not scanned again, so they stay
  here); and one injection that runs `../../scripts/render-skill.sh`.
  `commit` is the smallest example.
- **The template** holds the rest, each `##` section wrapped in
  `{% block <name> %}` with a short, stable name; renaming one breaks the
  overrides that use it. `{{ path | home }}` turns a leading `~` into
  `$HOME` for shell code. Use
  `{{ skill_dir }}` for the skill's own files, `skill_file("rel")` to read
  one, `{{ settings_dir }}` and `read("rel")` for data next to the
  project's settings, such as the audit's habits. Literal `{{` or
  `{%` in the text go inside `{% raw %}…{% endraw %}`.
- **A project's settings** are the nearest `.claude/skill-config` at or
  above the working directory: `project.yml`, overrides in `<skill>.njk`
  (starting with `{% extends "template.md.njk" %}`), and data in
  `<skill>/`, such as the project's audit habits.
- **The renderer** (`scripts/render.mjs`, Node and nunjucks) never fails:
  an unknown block or a broken override gives the defaults with a note to
  tell the user, a profile key that is unknown or of the wrong type takes
  its default with a note, a missing renderer gives the template unrendered, and a
  skill of 20,000 characters or more (its SKILL.md and its rendered text
  together) starts with an error and is written to a file to read in full.
  The packages nunjucks and yaml are in the plugin's `package.json` with a lockfile,
  which Claude Code installs with the plugin.
- **The user config**, `~/.config/claude-skills/user.yml`
  (`user.schema.yml`), holds facts about the machine rather than the
  project, which templates read as `user.*`, such as a command that sets
  the session's title. The renderer also gives templates `harness`,
  `frontend`, `server_url`, `layer_file(rel)`, `layer_has(rel)`, `titles` and `models`.
  The harness is claude or pi, from `$PI_CODING_AGENT`. The frontend is
  claude, herdr or zed, from `$HC_TERMINAL_SOCKET` or
  `$CLAUDE_CODE_ENTRYPOINT`, and null when neither matches. The user
  config can name either one.
  The renderer also gives templates the directories `workspace` and `task_envs`,
  which follow `$WORK_WORKSPACE`.

- **Check before committing:** `node tools/check-templates.mjs
  [<skill-config dir>...]` renders every templated skill with the defaults
  in each harness and frontend, with a profile for each language layer,
  with a language per repo, and with each
  project's settings, and fails on a profile problem, an
  override that is not applied, an unknown block, a leftover tag, or a
  skill at or above the limit. It prints each skill's size in characters
  and its margin below the limit, and renders each skill's references the
  same way. It renders the rules as the hooks do, too, and
  fails on a part at the cap or a part without a hook entry.
  The test `tests/render/pairs.test.mjs` renders every skill and rule
  for each pair of harness and frontend, and fails on a tool or a command
  that the pair does not have.
- **Evals:** `plugins/nvl/evals/<skill>/<case>/` holds cases in the format
  of `claude plugin eval`: a `prompt.md` and `graders/*.md`. Claude Code
  runs them with `claude plugin eval .` from `plugins/nvl`, and pi with
  `node tools/pi-eval.mjs`, which reads the same files. A change to a
  skill that has cases is run before and after, and the PR says how the
  scores, time and tokens moved. Write a case so that both harnesses can
  run it: use only the grader types and targets that `tools/pi-eval.mjs`
  supports, and do not use a `case.yaml`. CI does not run the cases, since each run
  costs tokens.
- **CI** (`.github/workflows/check.yml`) runs these checks on every PR and
  push to main, with `tools/validate.sh` (`claude plugin validate`, failing
  on any warning but the missing version), `tools/validate-skills.sh`
  (skill-validator on the skills that the template check renders, failing
  on an error or a warning), and `tools/install-check.sh`:
  it installs each plugin from the checkout into a throwaway HOME and runs
  every skill's `!` injection and every SessionStart hook on the installed
  copy, failing on one that errs or reports a problem.
- **The prose check in CI** runs in the merge queue only, on the lines that a
  queued PR adds to `main`. It has two jobs in `check.yml`:
  - The `prose` job runs `gh-prose-check.py --diff-mechanical`, which checks
    only how each sentence starts (`case-audit.py`). The job is a required
    check, so a finding removes the PR from the queue.
  - The `judge` job runs `gh-prose-check.py --diff` and writes the findings to
    the run's summary. A finding does not fail the job. The judge's verdicts
    on the same text vary between runs, so never make this job a required
    check.

  Neither job checks commit messages. The author checks the message before
  the commit, as `CONTRIBUTING.md` says. The `judge` job signs in to Claude
  by workload identity federation. A PR's code, including a fork's, gets a token only
  after someone who may merge has queued the PR. Read a PR before you queue
  it. On a PR both jobs are skipped, and a required check counts a skipped job
  as passed. The repo
  variables `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`,
  `ANTHROPIC_SERVICE_ACCOUNT_ID` and `ANTHROPIC_WORKSPACE_ID` name the
  rule; no secret is stored.
- When most of a skill would be overrides, it is a project skill, not a
  shared one.

## Layers: language, release target, harness, frontend

A layer in `plugins/nvl/layers/` holds what differs by the project's
language, its release target, or the harness and the frontend of the session,
and config picks the layer. A layer is neither a plugin of its own nor a
project override. A plugin is a unit of installation, and every layer is
written here; what varies between installs is which layer applies.

- The profile's `project.language` picks `lang/<language>/`. It is one
  language, or a map from a repo's name to its language. The profile's
  `project.release.target` picks `release/<target>/` (`auto` takes the
  language's default). If a map names languages with different default targets,
  the `release` skill outside a repo only says how to render the steps for one repo. The renderer takes the layer `harness/<harness>/`
  for the harness, and `frontend/<frontend>/` for the frontend. A template includes such a partial with
  `layer_file("<spot>.njk")`. The function looks for the file in the
  frontend's layer, then in the harness's, then in `default/`. The frontend comes first.
  The frontend's tools reach every session that the person sees there,
  whichever harness runs the session. Every spot has a file in `default/`, so `default/` lists the
  spots; `layer_has(rel)` says whether a layer other than the default has
  one.
- A skill's template keeps every `##` block, so project overrides work as
  before, and includes the layer's partial for a spot:
  a loop over `lang_parts("check/gates.njk")` that includes each `part.file`
  after its `part.heading`. If the profile has a map, the loop includes the
  partial of the language of the repo that holds the working directory.
  Outside a repo, it includes the partial of each language.
  The loader searches the skill's directory, then `layers/`, then the
  project's settings. A layer without a file for a spot adds nothing, so
  a phase that a target skips needs no file; `lang/other/` holds the text
  for a project without a language where one is needed.
- A language layer may also carry `env.*`, the hook that `work` runs to
  provision a task env (`setup`, `describe`, `clean`), and `rules/`, its
  path-scoped rules. A layer's references are linked as
  `{{ plugin_root }}/layers/...`.
- Text that holds whatever the layer stays in the skill; only what one
  language, target, harness or frontend needs goes in its layer. A one-phrase
  conditional on a value (`"an R package" if ...`) may stay inline.
- The forge is not a layer: the workflow is written for GitHub and `gh`
  (`project.forge`). Neither are the habit catalogues or a project's
  process, which has the profile, overrides and project rules.

## Pi

Pi runs the same plugin through one extension, `plugins/nvl/pi/extension.js`.
The repo's root `package.json` declares it, with the skills, as a pi
package. Nothing exists twice:

- **Hooks:** the extension reads `hooks/hooks.json` and runs its commands on
  pi's events, with the JSON that Claude Code would pass them.
  - SessionStart runs on `session_start` and `session_compact`, and its
    text goes into the system prompt. Its commands get a
    `CLAUDE_ENV_FILE`. When the PreToolUse hooks let a bash call through,
    the call runs the lines of that file before its command.
  - PreToolUse runs on `tool_call`, where a deny blocks the call.
  - PostToolUse runs on `tool_result`.
  - PreCompact runs on `session_before_compact`, and its text joins the
    summary's instructions.

  A new hook works in pi without a change, as long as its matcher is
  `Bash`, `Read`, `Edit` or `Write`.
  - Under pi-claude-bridge's provider, `claude-bridge`, the bridge's
    Claude Code process injects the rules with the plugin's own
    SessionStart hooks. The extension still runs those hooks, but leaves
    their text out of the system prompt while the run's model is the
    bridge's. The bridge's process gets pi's tools under `mcp__` names,
    so the tool hooks in that process never fire. Pi compacts by itself. The
    process renders without `NVL_MODELS`, so a rule never uses `models`.
- **Skills:** when the user types `/skill:<name>` or the model reads a
  SKILL.md, the extension does what Claude Code does with a skill. It
  strips the frontmatter, substitutes `${CLAUDE_SKILL_DIR}` and the
  arguments, and runs the `` !`cmd` `` injections.
- **Harness:** every command that the extension runs gets
  `PI_CODING_AGENT=true`, so the renderer picks `harness` pi. A text that
  names a Claude Code tool (Workflow, Monitor, `run_in_background`,
  TaskStop) needs a version for pi. Put it in a partial in both
  `layers/default/` and `layers/harness/pi/`, a phrase as well as a longer
  text, and include it with `layer_file("<spot>.njk")`. A partial that
  sits inside a line ends without a newline. The prose check reads
  the first word of each file as the start of a sentence. So a phrase that
  starts with a lower-case word or with code goes in a `{% set %}` of
  `background/phrases.njk`, and the template imports that file. Subagents, workflows and background
  commands come from the pi packages `@tintinweb/pi-subagents` and
  `@aliou/pi-processes`.
- **Models:** a step can name a tier of `models.yml` (light, standard,
  strong) when it wants a smaller or a larger model than the session's. A
  template reads the tier as `models.<tier>`. Under Claude Code the tier
  is Claude Code's alias. Under pi, the extension resolves it to the
  newest model of the family (`scripts/models.mjs`). The subagents check
  the session's work, so the tiers resolve in another provider than the
  session's. That provider must have a model for every tier. It is the
  first provider that the user config's `subagents.providers` lists. If
  the list is empty, it is the first provider that the user signed in to.
  A skill never names a model ID.
- **Checks:** `node --test tests/pi/extension.test.mjs` drives the
  extension through a stand-in for pi's API; `node --test
  tests/pi/session.test.mjs` installs the package and its companion pi
  packages into a throwaway HOME and drives a real pi session with a
  scripted model; `node tools/check-pi.mjs <pi-ai dir>` checks the root
  package and the tier patterns against pi's registry. CI runs all three,
  with pi and the companion packages pinned in `check.yml`.

## Rules

- A Claude Code plugin cannot ship `.claude/rules/` files, so the
  `nvl` plugin's rules load through its SessionStart hook
  (`hooks/hooks.json`, matcher `startup|clear|compact`: not `resume`, where
  the earlier copy is still in the conversation). The hook runs
  `render.mjs --rules <n>`, which renders `rules/*.md.njk` with the profile
  and packs them into parts under the hook's cap of 10,000 characters;
  hooks.json has one entry per part, and the check tool fails when the
  rules need more parts than it has entries.
- A rule with `paths:` (globs, as in `.claude/rules`) is left out of the
  SessionStart parts. A PostToolUse hook on `Read|Edit|Write|MultiEdit`
  runs `render.mjs --path-rules <n>`, which injects the rules matching the
  tool's file once per session (a marker per rule in
  `$TMPDIR/claude-path-rules/<session>/`, one per agent, since a
  subagent's calls carry the parent's session and its own `agent_id`; the
  tests are `tests/hooks/rule-markers.test.mjs`); a SessionStart hook on
  `clear|compact` runs `--path-rules-reset`, so they load again after the
  context lost them. The language layers' rules (`layers/lang/<language>/rules/`)
  load this way; a project gets only the rules of its `language`, or of the
  languages that its map names, which may be none. A project that names no
  language but `other` gets all of them.
- A rule with `commands:` (regular expressions) is left out of the
  SessionStart parts too. A PreToolUse hook on `Bash` runs
  `render.mjs --command-rules`. The script refuses the first call whose
  command matches a rule and gives the matching rules as the reason. It
  marks those rules with the same markers as the path-scoped rules. The
  model reads a refusal before the command runs, but it would read added
  context only with the command's result. A rule may have both `paths:` and `commands:`, and loads once. The check
  tool runs each command in its `commandProbes` and fails when a command
  rule matches none of them.
- The same modes with `--project` take the project's own rules from
  `rules/` in its settings directory (`*.md` verbatim, `*.md.njk`
  rendered), labelled "Project rule"; the `nvl` plugin's hooks run
  them, with markers of their own. Claude Code reads `.claude/rules` only
  where a session starts, and the settings directory is found from below.
- A rule belongs here when it must hold outside any skill (a skill counts
  only while it is loaded) and is about the workflow, not one person's
  editor or machine. A rule that applies to some files or to some commands
  gets `paths:` or `commands:`; only a rule that applies to every reply
  loads at SessionStart.

## Guards and other hooks

- A rule that names a command never to run is better as a PreToolUse
  hook that denies it: the model can overlook a rule, not a deny. The deny
  reason names what to do instead, since the model reads it and acts on
  it. The scripts `bash-guard.py` and `rd-guard.py`
  are the examples; both strip quoted text and heredocs first, so
  a command that only mentions the pattern passes, and fail open.
- The script `scripts/gh-prose-check.py` checks text for `gh` against the
  `writing` skill's catalogue in the same plugin. It does not parse shell. A
  SessionStart hook runs it with `--path`. The script then adds a line to
  `$CLAUDE_ENV_FILE`. That line puts `shims/` first on `PATH`. Claude Code
  runs that file before every Bash command, and so does pi's extension.
  The stand-in `shims/gh` runs the script with `--gh` and `gh`'s arguments,
  after the shell has expanded them. The script reads the title and the
  body from `gh`'s flags and the files and stdin they name, then runs the
  mechanical checks (`case-audit.py` and hard wraps) without a model. Only
  text that passes them goes to the judge, `$GH_PROSE_CLAUDE` (default
  `claude`). The judge does not get those two habits. With
  `--diff <repo> <base> [<message file>]` it checks the lines that a change
  adds and its commit message instead, and skips the judge when the case
  check finds something. Otherwise the judge runs three times there, and
  a finding counts only if two runs report it, since its verdicts on the
  same text vary between runs. With `--diff-mechanical <repo> <base>` only
  the case check runs. Every change to this repo passes the `--diff` check
  before the commit, as `CONTRIBUTING.md` says.
  With `--draft <gh args>` it runs the stand-in's check on the text that
  `gh` would post, without running `gh`. The `pr`, `report` and `review`
  skills check a draft this way before they post it.
  The `commit` skill checks a commit message this way.
  The script sets the judge's effort, or the judge would run at the effort
  that the user set for their sessions. The judge reads only some parts of
  each entry (`ENTRY_PARTS`), and it does not get the habits that the text
  alone cannot show (`UNSEEN`). Its tests run `gh` through the stand-in,
  with stand-ins for the real `gh` and the judge:
  `node --test tests/hooks/gh-prose-check.test.mjs`.
- `hooks/compact.md` is printed by the PreCompact hook and becomes part of
  the compaction instructions: what the summary must keep verbatim.
- Skills name a rule as "the `<name>` rule"; each part labels its rules so.

## Skills calling skills

- Refer to another skill by its bare name (`/work`, "the `check` skill"),
  never by `plugin:skill` and never by a path into another skill's
  directory: installs differ (symlinks into `.claude/skills/` keep bare names, a
  marketplace install namespaces them).
- A skill's own scripts are called as `${CLAUDE_SKILL_DIR}/scripts/...`.
  Another skill's scripts are reached by invoking that skill, or through a
  command that skill documents for callers.
- A companion skill that may be absent (project-only) is optional: "if the
  project has a `<name>` skill, …". Its absence never blocks.
- `disable-model-invocation: true` makes a skill user-only: its
  description stays out of context and only `/name` loads it. Use it for
  skills the user starts deliberately (releases, CI dispatches, phases),
  never for one that another skill invokes, or that the user asks for in
  prose: the model cannot invoke a user-only skill, not even from a skill.
  Reading another skill's file by path still works.

## Shape

- A skill stays under 20,000 characters, its SKILL.md and its rendered
  text together, with each project's settings. Every run carries the whole
  skill in context, and older versions of Claude Code cut a skill at
  20,000 characters when they attached it again after a compaction.
  Procedures that only some runs need go to `references/`, deterministic
  steps to `scripts/`. Link references from the step that needs them.
- When a reference needs the profile or a layer, make it a template,
  `references/<name>.md.njk`. The step that needs the reference renders
  it with `render-skill.sh <skill-dir> references/<name>.md.njk`, as the
  Run section of `audit` does. A project override does not apply to a
  reference. So a block that a project may override stays in the skill.
- Keep a sentence only if deleting it would change what the agent does.
  Incident narratives shrink to the rule plus, at most, a one-line example.
- `description` says when to use the skill, with phrasings a user would type;
  it does not summarize the steps.

## Changes

- The plugins carry no `version`: Claude Code then takes the commit as the
  version, so every pushed commit is an update for every install. Do not
  add one; a fixed version holds installs back until it changes.
- Run `claude plugin validate` on the marketplace and the changed plugin
  before committing. Its only warning should be the missing version.
- Before the repo goes public, its history is squashed into one root
  commit, since earlier commits name private hosts and paths. The
  force-push is the user's; installs then need `/plugin marketplace update`.
