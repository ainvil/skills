---
name: commit
description: Use when the user asks to commit, as in "commit this", "commit the changes" or `/commit`, and the change should land locally without being pushed.
argument-hint: "[optional context]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Commit

Commit the current changes locally: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
