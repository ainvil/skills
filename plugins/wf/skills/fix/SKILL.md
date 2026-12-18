---
name: fix
description: Use when the user asks to fix a GitHub issue end-to-end, as in "fix #42", "fix issue 123", "work on this bug" or `/fix`, from reading the issue to a reviewed PR, marked ready once its departures are settled.
argument-hint: "[issue-number]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Fix an issue

Fix GitHub issue $ARGUMENTS end-to-end.

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
