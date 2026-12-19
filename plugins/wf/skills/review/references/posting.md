# Post a review

These steps are for the review mode only.
A take-over does not post a review.

## Draft the comments

Draft inline line-anchored comments, not one bundled body.
Line comments are easier to address and easier to discuss.

Each comment needs `path`, `line` (in the file at the PR head), `side: "RIGHT"` and `body`.
The `line` must be part of the diff (a changed line or a hunk-context line).
If a point references code outside the diff entirely, fold it into the top-level `body` of the review instead of anchoring it inline.

Walk through the comments **one by one** for the user's approval.
After each, the user may approve, edit or skip; don't move on until they've responded.

## Draft the body and pick the verdict

After all inline comments are settled, draft the **summary body** and pick the **verdict** together: they're a pair.
The body sets the framing the verdict lands in: an `APPROVE` reads very differently with "LGTM, a few thoughts inline" than with a wall of caveats, and a `REQUEST_CHANGES` needs the body to spell out what the author has to do before re-review.

Draft the body, and write it with the inline comments to the payload, `$SCRATCH/pr{N}-review.json`.
Check the payload with the prose check, whose command is in section 5 of the skill.
Rewrite each finding as the habit's entry in the `writing` skill says, then run the check again until it prints `clean`.
The check does not judge `coined-term` and `borrowed-phrasing`, because it does not see the conversation.
Run `/writing check <payload> coined-term borrowed-phrasing` for those two.
If the check cannot run (exit 2), run `/writing check` on the payload instead.
Then propose a verdict, and present the body and the verdict to the user in the same turn.
Fold into the body:

- A one-line overall take that matches the verdict.
- Anything that doesn't anchor to a diff line (out-of-scope adjacencies, cross-cutting observations, follow-up suggestions).
- For `REQUEST_CHANGES`: an explicit list of what needs to change. The API rejects an empty body on this verdict.

The body states what holds in plain words, as in "the table looks and behaves as before".
It leaves out the testing behind such a statement: the browser, the viewport sizes, the data used, a pixel comparison.
In one PR the user cut such details from a draft body as not helpful.

Pick the verdict by whose repo it is.
In a repo someone else maintains, it is `COMMENT` at worst and `APPROVE` at best, never `REQUEST_CHANGES`, and the body and comments keep that register: no "blocking" or "non-blocking", no "must", no merge-gating language.
A measured defect reads just as forcefully under `COMMENT`.
In the user's own repos the full table applies, `REQUEST_CHANGES` included.

| `event` | When |
|---|---|
| `APPROVE` | PR is good to merge; comments are non-blocking suggestions |
| `COMMENT` | Honest "questions/observations, no verdict": comments are recorded but neither approve nor block |
| `REQUEST_CHANGES` | Genuinely blocking issues, in the user's own repos only; requires a non-empty body |
| `PENDING` (omit `event`) | Save as draft; the user submits later in the UI |

You can't `APPROVE` or `REQUEST_CHANGES` your own PR: the API rejects those for the PR's author.

Once the user has settled both the body and the verdict, show the **full final JSON payload** (event, body, comments array) and wait for an explicit go-ahead before submitting.

## Submit

Submit the payload as one atomic review:

```sh
gh api --method POST repos/{OWNER}/{REPO}/pulls/{N}/reviews \
  --input "$SCRATCH/pr{N}-review.json" \
  --jq '{id, state, html_url, submitted_at}'
```

Report the `html_url` back to the user.
