# Contributing

This file lists the steps that every change to this repo goes through between the first edit and the PR, whether the session came through `/fix`, through `/contribute` or without a skill.
The `CLAUDE.md` says where each kind of change goes and the shape that a skill keeps.
Run the commands below from the root of the worktree that holds the change.

## Edit

**A change removes or replaces text before it adds any.**
First look for the sentence that led the agent astray, and rewrite or delete it.
Add a sentence only if no existing one can carry the fix.

## Run the checks

- Install the renderer's packages once per worktree: `for p in plugins/*/; do (cd "$p" && npm ci --silent); done`.
- Run `node tools/check-templates.mjs`, with the project's settings directory as an argument when the change touches a template that the project overrides or a key it sets.
  It renders every skill with the defaults, in each harness and frontend, and with each language layer.
- Run `tools/validate-skills.sh <dir>` on the rendered skills, which `node tools/check-templates.mjs --out <dir>` writes.
- Run `tools/validate.sh`, which validates the marketplace and the plugin.
- Run `tools/install-check.sh`, which installs the plugins into a throwaway HOME and runs every skill's injection and every SessionStart hook.
- CI runs these on the PR too, but run them here first: a fix costs less before the push.
- Check the diff and the commit message against the `public-text` rule.

Fix what fails before going on.

## Review the change by file type

Pick the review by what each changed file is, not by the PR as a whole.

- **Text**, which is most changes here: skill templates and `SKILL.md`, rules, references and catalogue entries.
  Check it against `CLAUDE.md`, under "What goes where" (no project facts, examples in general terms, a project-only change kept in the project's settings) and "Shape" (`SKILL.md` an index under about 300 lines, no sentence that does not change what the agent does), and against the `public-text` rule.
  Never run the code audit on text: its habits are about code, and its subagents find almost nothing there.
  A snippet or template logic in a text file is checked by running it: the template check renders the logic, and a command is run once from the worktree.
- **Code**, such as the renderer, the guard scripts, a skill's `scripts/` and the repo's `tools/`, gets the code audit as any change does: `/audit change <diff> <worktree> <owner>/<repo>`, with the whole diff.
  The audit keeps the code files and their comments, and lists the files it left out, which are the text above.
  A change is audited once: `/fix` runs the audit before it opens the PR, so do not run it here as well.

## Run the prose check before the commit

Every change passes the prose check, code as well as text.
The agent reads a comment or a deny reason as it reads a skill, so their prose matters as much.
Draft the commit message into a file outside the worktree first, then run:

```sh
python3 plugins/nvl/scripts/gh-prose-check.py --diff . origin/main <message file>
```

It checks every line that the change adds, committed or not, and the commit message.
This check uses the same judge as the plugin's stand-in for `gh`, the check on text bound for GitHub.
The judge flags different sentences on each run of the same text.
So one `clean` is not enough: run the check three times in parallel.
Rewrite every finding that any run reports, as the habit's entry in the `writing` skill says.
Then run all three again, until each of them prints `clean`.
If the check cannot run (exit 2), run `/writing check` on the changed lines and the message instead.
A finding you leave as it is, such as a line that only names a command, goes in the PR body with the reason.
A change made after the check, such as a review fix, goes through the check again before it is pushed.

Fix what the review finds before opening the PR, and say in the PR body which review each part got, so that a reviewer of the PR picks the same.
