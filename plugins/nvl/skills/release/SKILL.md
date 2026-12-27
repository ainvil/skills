---
name: release
description: Use when the user asks to release a package or to move a release along, as in "release this package", "release foo as a minor", "tag v1.2.0", "submit it to CRAN", "CRAN accepted it", "CRAN rejected it" or `/release`.
argument-hint: "[package] [major|minor|patch|version]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Release a package

Release $ARGUMENTS to the project's release target.

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
