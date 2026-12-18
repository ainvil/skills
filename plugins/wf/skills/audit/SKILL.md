---
name: audit
description: Use when the user wants a repo audited for the habits that coding assistants bring to code against their wishes, as in "audit this repo for the layer habit", `/audit run carry-on owner/pkg` or "which audit habits are there?"; when `/fix` audits an issue or `/review` a PR's change against the catalogue; and when a session weighs whether what it taught is a new habit for the catalogue, as `/retro` asks, or the user says "add this as an audit habit".
argument-hint: "list | run <id> <repo> [path] | issue <n> <repo> <checkout> | change <diff> <tree> <repo>"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Audit

Audit command: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
