---
name: triage
description: Use when the user wants a repo's open issues gone through, as in "triage the issues", "which issues are stale or duplicates?", "what should we work on next?" or `/triage`, ending with the next issues picked and a `/fix` session offered for each.
argument-hint: "[how many issues to pick, 5 by default]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Triage

Go through this repo's open issues, then pick the next ones to fix: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
