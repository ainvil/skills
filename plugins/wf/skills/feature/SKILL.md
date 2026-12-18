---
name: feature
description: Use when the user wants to plan a feature before any issue exists and end with its issues filed in order, as in "plan this feature", "break this into issues", "grill me on this idea" or `/feature`.
argument-hint: "[the feature idea, and the target repo]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Feature

Plan this feature with the user, then file it as ordered issues: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
