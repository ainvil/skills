---
name: writing
description: Use when the user objects to how something is written, as in "I can't parse this", "this is hard to read", "what does X mean", "don't write it like that" or "add this as a writing habit"; when a draft for GitHub (an issue, a PR body or title, a review, a comment, a commit message) should be checked before the user sees it; when a session writes or restructures documentation, such as a vignette, a README or a documentation site; or for `/writing list`, `/writing check <file>`, `/writing docs` and `/writing add`.
argument-hint: "list | check [file] [habit...] | docs | add"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Writing

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
