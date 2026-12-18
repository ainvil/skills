---
name: merge
description: Use when the user asks to merge a pull request, as in "merge it", "merge #123", "land this PR", "put it in the queue" or `/merge`.
argument-hint: "[pr-number]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Merge Pull Request

Merge PR $ARGUMENTS with a regular merge commit, then clean up the worktree it lived in.

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
