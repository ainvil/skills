---
name: feature
description: Use when the user wants to plan a change before its issues exist, with or without a spec, and end with the issues filed in order, as in "plan this feature", "break this into issues", "grill me on this idea", "let's spec this", "write a spec for lazy evaluation" or `/feature`; and when they want to resume, revise or close a spec or open its issues, as in "open the issues for spec 88". A spec is one design document, posted on the GitHub wiki or as a discussion, whose Work items become issues.
argument-hint: "[the feature idea, and the target repo | spec number or URL]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Feature

The feature to plan, or the spec to resume: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
