# Letting what accumulates grow without a bound (`bound`)

**Known as.** Steady State (Nygard, *Release It!*): every mechanism that accumulates a resource needs another that recycles it.
Unintentional object retention, the memory leak of a garbage-collected language (Bloch, *Effective Java*, "Eliminate obsolete object references").
Bloch names caches and listeners among the common sources of such leaks.
Unlike a leak, the collection here is kept on purpose; what it lacks is a bound.

**What the assistant does.** It keeps a collection in memory, such as a history, a cache or a log.
It adds an entry to the collection for every edit, call or event that the app handles.
The collection lives as long as the app or the process.
The code never removes old entries, so the collection grows for as long as the app runs.
A test adds a few entries, so nothing points at the growth.

**What the user wants instead.**

- Whatever accumulates has a bound: a cap on its entries, or a rule that drops old or unused ones.
- The bound comes from what a use can need, such as how far back a user will undo.
- If a caller asks for an entry that the code has dropped to stay within the bound, the code says what the caller gets.
- If a use needs every entry, the code keeps the entries in storage that is meant to grow, such as a file or a database.

**Why it fails.** The memory grows with the time that the app runs, not with the work in front of it.
An app open for a long session, or a server that runs for weeks, then slows down or runs out of memory.
Nothing points at the line that adds the entries.
Code built on the collection later comes to rely on every entry being there.
A bound is then harder to add.

**Examples.**

- An undo history that keeps every edit for as long as the app runs.
- A cache or a memo table that never evicts an entry.
- A handler that appends each event to a list, when every read needs only the last few events.
- A registry of listeners that keeps each listener after the listener's owner has gone.

**Verifying a candidate.** Find the code that adds entries and the code that removes them.
If there is no code that removes them, run the code that adds them 10 and 1,000 times as often as a test does.
Measure the memory after each run.

**Not this habit.** A collection that lives only until the function that builds it returns.
A collection that shrinks when the app's content shrinks, such as one entry for each item that the app shows.
Storage that is meant to grow, such as a database table.

**The question that decides a candidate:** what removes entries from this collection, and how large is it after the app has run for a week?
