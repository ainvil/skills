---
name: rewrite
description: Use when a change is too big for one spec, such as a rewrite across repos, as in "plan the rewrite of the store", "where does the rewrite stand?", "draft part 1.2", "review page 1.2.3", "implement 1.2", "close 1.2" or `/rewrite`. It plans the change as a tree of pages (a root, parts that each become a spec, design pages) and takes it to issues.
argument-hint: "[status | new <topic> | <page> | review <page> | implement <page> | close <page>]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *)
---

# Rewrite

The rewrite command: $ARGUMENTS

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
