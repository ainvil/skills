---
name: report
description: Use when the user asks to write up or file an issue or bug report, often upstream or in another repo, as in "file an issue", "report this upstream", "draft a bug report for X" or `/report`.
  Also use it when you discover a follow-up, work outside the task or a change that another repo needs.
argument-hint: "[what to report, and the target repo]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *), Bash(python3 "${CLAUDE_SKILL_DIR}/../../scripts/gh-prose-check.py" --draft *)
---

# Report

Write a bug report or issue about $ARGUMENTS, then file it.
For a repo someone else maintains, the user reviews the draft first.
For one of the user's own repos, file it without asking.

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
