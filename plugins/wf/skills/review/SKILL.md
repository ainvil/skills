---
name: review
description: Use when the user asks to review a pull request, as in "review #123", "review this PR", "take over PR 45" or `/review`, and when `/fix` reaches its review step: an audit against the habit catalogue, ending with a verdict posted to GitHub or with fixes on the PR's own branch.
argument-hint: "[pr-number]"
allowed-tools: Bash("${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" *), Bash(python3 "${CLAUDE_SKILL_DIR}/../../scripts/gh-prose-check.py" --draft *)
---

# Review a pull request

Review pull request $ARGUMENTS end-to-end.

If `$ARGUMENTS` is empty, list the five most recently updated open PRs in the current repo and ask the user which one to review:

```sh
gh pr list -L 5 --json number,title,headRefName,updatedAt,author \
  --jq '.[] | "#\(.number) — \(.title)  (\(.headRefName), updated \(.updatedAt), @\(.author.login))"'
```

Present them as a numbered plain-text list to answer in-line, as the last thing in the message. Do not pick one yourself.

!`"${CLAUDE_SKILL_DIR}/../../scripts/render-skill.sh" "${CLAUDE_SKILL_DIR}"`
