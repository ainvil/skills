# Claiming more in a comment than the code does (`overclaim`)

**Known as.** Misleading comments and comments that lie (Martin, *Clean Code*, ch. 4).

**What the assistant does.** It writes a comment that states what the code is meant to do, or what the assistant believes it does, rather than what it does: a guarantee, a case that it handles, an order, a reason, or a caller that relies on it.
The code does less, or something else, and the comment is believed because it is there.

**What the user wants instead.**

- A comment states only what the code bears out, and is checked against the code like any other claim.
- Where the code handles only part of what the comment says, either the code handles all of it or the comment says which part.
- A reason that a comment gives is the real one: if the assistant does not know why the code must be as it is, it says nothing, or asks.

**Why it fails.** A reader trusts a comment more than code they would have to read, so a comment that overclaims is where bugs hide: the caller skips a check that the comment says is done.
Reviewers read the comment and believe it too.

**Examples.**

- "Thread-safe" or "idempotent" on a function that is neither.
- "Handles all input types" above a branch for two of them.
- "Always sorted" on a list that one path leaves unsorted.
- "Never returns NULL" above a lookup that returns NULL for a missing key.
- "Needed for X" where X does not call or read it.
- A docstring that lists an argument the function ignores, or an error it never raises.

**Not this habit.** A comment that states an intent and says so, such as a TODO that names what is missing.
A precondition that the comment puts on the caller, which the code may then assume.

**Verifying a candidate.** Construct the input for which the code does not do what the comment says, as for code: the call that is not thread-safe, the input type that is not handled.
Where the claim is a reason, the evidence is the code that the reason names, read with its callers, and that it does not need what the comment says.

**The question that decides a candidate:** if a caller relied on this comment, which input would let them down?
