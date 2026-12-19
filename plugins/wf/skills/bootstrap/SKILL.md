---
name: bootstrap
description: Use when the user wants to start a new project, or a large addition to an existing one that takes several phases and replaces nothing, as in "I have an idea for an app", "plan this project from scratch", "write a roadmap", "split this into phases" or `/bootstrap`; and when they come back to a roadmap, as in "phase 1 is done", "plan the next phase" or "update the roadmap".
argument-hint: "[the project idea | roadmap number or URL]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Bootstrap

The project to plan, or the roadmap to resume: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
