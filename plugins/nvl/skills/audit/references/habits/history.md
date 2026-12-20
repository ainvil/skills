# Telling the story of the change in a comment (`history`)

**Known as.** Journal comments and position markers of old code (Martin, *Clean Code*, ch. 4); comments describe what the code does now, and its history belongs in the version control log (Ousterhout, *A Philosophy of Software Design*, ch. 16).

**What the assistant does.** It writes a comment for the reader of the change, not for the reader of the code: what the code was before, what it replaced, why it was changed, or what a review or an issue asked for.
The comment makes sense next to the diff, and stops making sense once the diff is merged and nobody sees the old code.

**What the user wants instead.**

- A comment says what the code does and why it has to, as it stands, to someone who never saw an earlier version.
- What changed and why goes in the commit message or the PR body, where the history lives.
- If the old way is a trap that a reader would walk into again, the comment names the trap as a fact about the code now, not as a story.

**Why it fails.** The reader of the code has no earlier version to compare with, so "now", "instead", "no longer" and "new" point at nothing.
Such comments pile up with each change, and each one has to be read to learn that it says nothing about the code.
They also go stale fastest: the next change makes the "new" way old.

**Examples.**

- "Now uses the cached value instead of fetching it again", above a line that reads the cache.
- "Changed from a list to a set to fix the duplicates", above a set.
- "Moved here from the old helper", or "previously this was done in X".
- "As asked in review", or "per the issue", with no reason that holds without the review.
- A commented-out block of the old code, kept for reference.

**Not this habit.** A comment that names a constraint the code has to meet, even if a bug taught it, as long as it reads as a fact about now: "the API returns items unsorted, so sort before comparing".
A link to an upstream issue that a workaround waits on, with what to remove once it is fixed.
A changelog or a NEWS file, whose subject is the history.

**Verifying a candidate.** The comment works as code, so there is no input that it gets wrong.
The evidence is the comment and the word or the clause that points at an earlier version or at the change itself.
A finding names the comment, the fact about the code that it should state, if any, and where the story goes instead, which is often to delete it.

**The question that decides a candidate:** would this comment make sense to a reader who never saw the code before this change?
