---
name: work
description: |
  Use to create, extend, list, inspect, resume, finish or remove an isolated
  task env (git worktrees per repo, a scratch directory, and what the
  project's language needs, such as an R task library), as in
  "work create 123-fix-x", "work add", "work list", "work info",
  "work continue", "work clean" or "work finish".
argument-hint: "<create|add|list|info|continue|clean|finish> [args...]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Work

Parse `$ARGUMENTS` for the subcommand and run it as the table under "Subcommand dispatch" shows.
If `$ARGUMENTS` is empty or unrecognized, show that table.

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
