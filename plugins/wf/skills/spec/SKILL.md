---
name: spec
description: Use when the user wants to write, resume, revise or close a spec, as in "let's spec this", "write a spec for lazy evaluation", "open the issues for spec 88" or `/spec`. A spec is one design document, posted as a GitHub discussion, whose Work items become issues.
argument-hint: "[topic | spec number or URL]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Spec

The spec to start or resume: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
