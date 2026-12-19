---
name: glossary
description: Use when a session needs a name for a concept, proposes a new term or renames one, or the user asks what a term means or says "add this to the glossary", "we call that X" or `/glossary`; and when a spec, a rewrite page, an issue or code is written against the project's agreed names.
argument-hint: "[term | add <term> | rename <old> <new>]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Glossary

The term or command: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
