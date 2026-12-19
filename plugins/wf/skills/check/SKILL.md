---
name: check
description: Use before committing a change to a package in a `/work` task env, or when the user asks to run a package's tests, lint, formatter or spell check, as in "run the tests", "lint it" or "check this package".
argument-hint: "<package>"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Check a package

Run the local gates of the package `$ARGUMENTS` in the current `/work` task env, as CI would, and report what fails.

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
