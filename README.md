# skills

The `nvl` plugin is a Claude Code plugin for working on code with an agent.
It holds a git and GitHub workflow, and two catalogues of habits that agents fall into, one for code and one for prose.
What differs by language, release target, harness and frontend sits in layers that config picks.
The plugin also runs in pi.

| Skills | |
|---|---|
| Workflow | `fix`, `debug` (which traces a failure back to its cause), `work` (a task env of worktrees and scratch), `commit`, `check` (the package's tests, formatter, linter and spell check), `pr`, `review`, `merge`, `release`, `report`, `feature` (a feature idea planned with the user, and filed as ordered issues, under a parent issue or with a spec if they share a design), `triage` (which goes through a repo's open issues and offers a `/fix` session for each of the next ones), `catchup` (where a session's work stands, read from its live state, and what waits on the user) |
| Design | `bootstrap` (a new project, or a large addition, taken from an idea to a roadmap of phases and the issues of the next phase), `rewrite` (a change too big for one spec, planned as a tree of pages: a root, parts that each become a spec, and design pages), `glossary` (the project's agreed names for its concepts) |
| Habits | `audit`, which audits a repo, an issue or a PR's change for habits that assistants bring to code; `writing`, which checks prose against habits that make it hard to read |
| These skills | `retro`, which looks back over a session for what went wrong and hands each lesson to the skill that files an issue for it or makes the change; `contribute`, which takes a change to these skills from any project to this repo as a PR |

## Install

```
/plugin marketplace add <url of this repo>
/plugin install nvl@ainvil
```

The plugin was named `wf` before, and its marketplace `nbenn-skills`.
An update does not move such an install to the new names.
Remove the old marketplace, which also uninstalls its plugins, then install as above:

```
/plugin marketplace remove nbenn-skills
```

Skills then appear namespaced, as `nvl:commit`.
They also work linked into a project's `.claude/skills/` by name, where they keep their bare names (`/commit`); the skills refer to each other by bare name for that reason.

### In pi

The repo is also a pi package, whose extension runs the plugin's hooks and skills as Claude Code does:

```
pi install git:<url of this repo>
pi install npm:@tintinweb/pi-subagents
pi install npm:@aliou/pi-processes
```

The two other packages give pi the subagents, the workflow runs and the background commands that the skills use.
Skills load as `/skill:commit`.
When a step wants a smaller or a larger model, it names a tier of [`models.yml`](plugins/nvl/models.yml), and the extension takes the newest model of that family: Anthropic, OpenAI, an OpenAI subscription (`openai-codex`) or Google.
The subagents check the session's work, so the extension picks the model from another provider than the session's.
It takes the first provider of `models.yml` that you signed in to and that has a model for every tier.
A provider that you use with an API key bills each call.
It runs subagents only if you list it in `subagents.providers` of your user config.
That list also sets the order.
Without such a provider, the subagents run on the session's provider.

## Configuring them for a project

A project describes itself in a profile, `.claude/skill-config/project.yml`, the nearest one at or above the working directory:

```yaml
repos:
  owners: [my-org]
  checkout: ~/projects/<repo>
language: r
formatting_gate: lintr
commit:
  scopes:
    - { name: api, covers: "`R/api-*.R`" }
    - { name: misc, covers: cross-cutting }
```

[`profile.schema.yml`](plugins/nvl/profile.schema.yml) lists every key with its type, default and meaning.
The key `language` picks the language layer.
It takes one language for every repo, or a map from a repo's name to its language, such as `{ models: r, api: other }`.
With a map, a skill that you load inside a repo holds the text of that repo's language.
At the workspace root, it holds the text of each language, headed by the names of its repos.
The key `release.target` picks the release target (by default the language's: `cran` for R, `tag` for Go).
When a skill loads, a small renderer (Node, nunjucks) fills the skill's template with these values, so the agent reads one skill written for the project.
A key that is unknown or of the wrong type takes its default, and the skill says so.

For prose that no value captures, every `##` section of a template is a named block, which a project extends or replaces in `.claude/skill-config/<skill>.njk`:

```
{% extends "template.md.njk" %}
{% block checks %}
{{ super() | trim }}
Lint needs no install first: the `.lintr.R` loads the worktree itself.
{% endblock %}
```

Data that a skill reads beyond that sits in `.claude/skill-config/<skill>/`: a project's own habits for `/audit`, and what it counts as not one of the general ones, which `/review` and `/fix` audit against too.
Without settings, each skill uses defaults that detect what they can from the repo.

## Layers

What differs by language, release target, harness or frontend lives in `plugins/nvl/layers/`, as partials that the skills' templates include:

| Layer | Picked by | Holds |
|---|---|---|
| `lang/<language>/` | `language` in the profile | the task env's provisioning (`env.R` for R's task library), the `check` gates, the language's parts of `work`, `fix`, `merge`, `review` and `rewrite`, and its path-scoped rules |
| `release/<target>/` | `release.target` in the profile | the target's body of each `release` phase, its checklist and references |
| `harness/<harness>/` | the harness, `claude` (Claude Code) or `pi`, detected from `$PI_CODING_AGENT` | for pi, how the session sets its title, and the tools that stand in for Claude Code's |
| `frontend/<frontend>/` | the frontend, `claude` (the Claude desktop app), `herdr` or `zed`, detected from `$HC_TERMINAL_SOCKET` for herdr and from `$CLAUDE_CODE_ENTRYPOINT` for claude; a session in neither has no frontend layer | how the session sets its title, links a file, starts a session for the user, offers answers as buttons, and reaches the other sessions |
| `default/` | a spot without a file in the frontend's layer or the harness's layer | the text for Claude Code outside the Claude desktop app |

Put machine-specific settings in `~/.config/claude-skills/user.yml`. See [`user.schema.yml`](plugins/nvl/user.schema.yml) for the available settings. Set `harness` or `frontend` if automatic detection gets it wrong. Under Zed, set `frontend: zed`. Set `models` to choose a model for a tier. Under pi, set `subagents.providers` to choose the providers that the subagents run on. Use `stage_command` to set the session title when you use neither the Claude desktop app nor pi. Set `server_url` if agents run on a remote machine that does not set `$VSCODE_PROXY_URI`, so that they can link to the servers they start.

The skills expect each repo's main checkout in `~/projects`, and `/work` puts its task envs in `~/projects/.tasks`. To use another directory, set `WORK_WORKSPACE` to its absolute path in the environment that Claude Code or pi starts in, such as under `env` in `~/.claude/settings.json`.

## Rules

The `nvl` plugin also carries rules on these topics:

- How to write for people and for GitHub
- How to reason about premises and recommendations
- What proof a claim of done needs
- How to watch CI
- How to title a session by its stage
- How to list, read and message the other sessions, in herdr
- When to re-check for duplicate issues
- What may go into public text
- How to stay inside one's own task env
- How to start, stop and link to a local server

Its SessionStart hook loads the rules that apply to every reply into every session, and again after `/clear` and compaction, so they hold outside the skills too.
They are templates in `plugins/nvl/rules/`, rendered with the project profile; a project turns one off with `rules: {off: [<name>]}`.

A rule with `paths:` in its frontmatter loads only when a tool first reads or edits a matching file, once per session.
A rule with `commands:`, a list of regular expressions, loads when a Bash command first matches one of them.
The plugin refuses that call once and gives the rule as the reason.
The model then reads the rule before the command runs.
The rules on filing issues, watching CI, public text, line breaks, task envs and local servers load this way, on commands such as `gh issue create`, `wait-checks.sh`, `git commit` and `npm run dev`, or on a path under `.tasks/`.
A rule may have both `paths:` and `commands:`.
The rule then loads on whichever matches first.
The language layers' rules work this way: for R, code style, documentation and tests, and roxygen, for `.R`, `.Rd`, `NAMESPACE` and `DESCRIPTION` files.
A project gets only the rules of the languages that its profile names; a project that names none, or only `other`, gets every layer's.

A project's own rules go in `.claude/skill-config/rules/`, as Markdown (`<name>.md`) or as templates that read the profile (`<name>.md.njk`), with `paths:` or `commands:` if they apply to some files or commands only.
The `nvl` plugin loads them the same way, so they also hold in a session started in a repo below the project, where Claude Code would not read the project's `.claude/rules/`.

## Hooks

Besides the rules, the plugin's hooks:

- block commands that hit other sessions' processes (`pkill -f`, `killall`, killing by port) or rewrite pushed history (`git push --force`; `--force-with-lease` asks), and name the safer command;
- refuse edits to `.Rd` files and `NAMESPACE` that roxygen generated, pointing to the roxygen comment in `R/`;
- check text that `gh` is about to post (an issue, a PR, a comment) against the `writing` catalogue, with a second `claude` as the judge, and block it with the habits it breaks (see [the judge's sign-in](#the-judges-sign-in));
- tell compaction what to keep verbatim: the task env, branches, issues and PRs, background processes, open questions and the user's decisions.

### The judge's sign-in

The judge is a `claude -p` that the hook starts, and it needs a sign-in of its own.
A session of the Claude desktop app does not pass its sign-in on, and a token that a terminal sets in `CLAUDE_CODE_OAUTH_TOKEN` does not reach the app either.
Sign the CLI in once with `claude auth login` in a terminal: it keeps that sign-in and renews it as the hook uses it.
Where that is not possible, `GH_PROSE_CLAUDE` names another command to judge with, one that is signed in.
Without a sign-in, the text goes through with only the case check, and the agent sees a note that names this fix.
Under pi, the judge is `pi -p` with pi's own sign-in, and `GH_PROSE_PI` names a command to use in its place.

## The habit catalogues

- The `audit` skill ships a general catalogue in `plugins/nvl/skills/audit/references/`: each habit says what the assistant does, what to do instead, why it fails, examples, what is not the habit, and the concept that the literature knows it as, such as Fowler's Middle Man or Ousterhout's shallow modules.
- The `writing` skill ships a catalogue of prose habits in `plugins/nvl/skills/writing/references/`, each grounded in work on clear writing (Williams, Gopen and Swan, Simplified Technical English, the plain language guidelines), with before and after pairs.

Both grow from corrections, which the skill drafts for the user to accept: a new habit, grounded in a known concept, when no habit covers the correction, and for code also a line on what is not a habit.
The `contribute` skill files an issue in this repo for an accepted habit, and offers a session that adds it.

## Layout

```
.claude-plugin/marketplace.json   catalogue of the plugin below
CONTRIBUTING.md                   how a change is edited, checked and reviewed before its PR
package.json                      the pi package: the extension and the skills below
tests/hooks/                      the prose check's tests, against stand-ins for its judge and for gh
tests/pi/                         the tests of the extension and of the eval runner
tools/pi-eval.mjs                 runs the eval cases below in pi
plugins/nvl/
  .claude-plugin/plugin.json      name, description
  skills/<skill>/SKILL.md         one skill per directory
  skills/<skill>/references/      loaded on demand
  skills/<skill>/scripts/         deterministic helpers, called via ${CLAUDE_SKILL_DIR}
  layers/<kind>/<name>/           partials and files of a language, release target, harness or frontend
  layers/default/                 the partial for each spot that no harness or frontend layer has
  rules/<name>.md.njk             rules, loaded by the plugin's hooks
  hooks/hooks.json                the hooks (rules, guards, compaction, the PATH for gh's stand-in)
  shims/gh                        the prose check's stand-in for gh, first on PATH
  pi/extension.js                 the plugin in pi: runs hooks.json and the skills' injections
  pi/tools.mjs                    Claude Code's name and input for each of pi's built-in tools
  models.yml                      the model tiers and each provider's family
  scripts/                        the renderer, the guards and helpers the rules name
  evals/<skill>/<case>/           eval cases: a prompt and its graders, run in Claude Code and in pi
  profile.schema.yml              the project profile's keys
  user.schema.yml                 the user config's keys
```

## Checks

CI runs these on every PR and every push to main; run them locally before pushing:

```
node tools/check-templates.mjs --out <empty dir>
tools/validate-skills.sh <the same dir>
tools/validate.sh
tools/install-check.sh
node --test tests/hooks/gh-prose-check.test.mjs
node --test tests/pi/extension.test.mjs
node --test tests/pi/session.test.mjs
node tools/check-pi.mjs
```

The script `tools/validate.sh` runs `claude plugin validate` on the marketplace and the plugin and fails on any warning but the missing version, which the plugins leave out on purpose.
The script `tools/validate-skills.sh` runs [skill-validator](https://github.com/skillland-io/skill-validator) on the rendered skills that `--out` writes, and fails on an error or a warning, such as a description that claude.ai would reject.
The script prints the validator's notes too, but they do not make it fail.
Most notes are about Claude-only features, and the skills use those features on purpose.
In the merge queue, the `prose` job in `.github/workflows/check.yml` also checks how the sentences that a PR adds start.
The `judge` job has a model check the same lines against the writing habits.
Its findings do not fail the PR, because they vary between runs on the same text.

## Evals

The checks above show that the skills render and install, but not what an agent does with them.
For that, `plugins/nvl/evals/` holds eval cases that run a real session headless and grade what it did.
Each case is a `prompt.md` and a `graders/` folder in the format of [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals), and both harnesses run the same files.

In Claude Code, from `plugins/nvl`:

```
claude plugin eval . --no-publish
```

In pi, from the repo's root:

```
node tools/pi-eval.mjs
```

The pi runner takes the options of `claude plugin eval` that pi can honour (`--case`, `--tag`, `--runs`, `--model`, `--judge-model`, `--ablation`, `--allow-tools`, `-j`, `--json`); the comment at the top of the script lists them.
Arguments after `--` go to every pi call, such as `-e <path>` for an extension that provides the model's provider.
It supports the grader types `regex`, `tool_used`, `tool_order`, `file_exists` and `llm`.
It does not read a `case.yaml`.
A case that needs more fails with a note.

Both run each case three times with the plugin and three times without it.
They report each case's score, how much the score differs from the runs without the plugin, and what the runs cost.
The pi runner also reports the spread of the scores and each run's time and tokens.
Results go to `plugins/nvl/evals/results/`, which git ignores.

Run the cases of a skill before and after changing it, and compare the two results.
The runs cost real tokens, so CI does not run them.
Both harnesses need the renderer's packages (`npm ci` in `plugins/nvl`).

A skill renders its text with a shell command, and `claude plugin eval` denies that command unless the run grants Bash with `--allow-tools Bash`.
Without the grant, a skill still fires, but Claude does not see the skill's text.
Only the cases that test whether a skill loads then give a valid score.
With the grant, Claude Code refuses to run unless it can start [its sandbox](https://code.claude.com/docs/en/sandboxing).
The pi runner needs neither.

## License

MIT, see [LICENSE](LICENSE).
