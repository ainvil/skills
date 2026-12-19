---
name: triage
description: Use when the user wants to go through a repo's open issues, as in "triage the issues", "which issues are stale or duplicates?", "what should we work on next?" or `/triage`. The skill ends by picking the next issues and offering a `/fix` session for each.
argument-hint: "[how many issues to pick, 5 by default]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Triage

Go through this repo's open issues, then pick the next ones to fix: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
