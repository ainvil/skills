# Folding a sequence of steps into a sentence (`folded-steps`)

**Known as.** One instruction per sentence, procedures as numbered steps (ASD-STE100).

**What the writer does.** It describes what happens in order, step by step, inside one or two sentences.

**What the user wants instead.** A numbered list, one step per line, each naming who acts.

**Why it fails.** The reader has to rebuild the order and the actors from the clauses, and a step that depends on another is easy to misplace.

**Examples.**

- Before: "The one-time evaluation resolves at once for a block that reads ready. The request it serves gets missing from R, which then has the block evaluated again."
  After:
  1. The scheduler sees that `b` reads `ready` and tells the export at once.
  2. The export sends its request.
  3. R holds no result for `b`, so it replies `missing`.
  4. The scheduler has `b` evaluated again, then sends the request again.
  (the writing rule, from a blockr session)

**Not this habit.** Two steps that read naturally as one sentence.

**How to recognise it.** Three or more events in order inside one paragraph, with "then", "which then", "after", "once".
