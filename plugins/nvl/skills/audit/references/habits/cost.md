# Leaving the cost of code to the sizes of its tests (`cost`)

**Known as.** Accidentally quadratic code, as in Spolsky's "Schlemiel the Painter"; the algorithmic complexity of code that runs per item of its input.

**What the assistant does.** It writes what reads most directly and checks it at the sizes that a test makes.
It does not ask how the cost grows with the input.
Code that runs once per item of the input then does work that grows with the items before it, or repeats on every call what could be done once.

**What the user wants instead.**

- Whenever the input decides how often code runs, its cost grows no faster than the input: each item is handled in constant time, each lookup goes by a key rather than a search, and work that every call would repeat is done once.
- If the input can be large, the cost is measured at two sizes, n and 4n, before the code counts as done.

**Why it fails.** At the sizes of a test, every implementation is fast, so the tests pass and nothing points at the cost.
Real input can be orders of magnitude larger.
The slowdown then shows up as a slow app, far from its cause, with a profile that points at the runtime rather than at the line doing the work.

**Examples.**

- A collection that grows by copying, such as `x <- c(x, item)` in R or `[...acc, item]` in a JS reducer, in a loop or in a handler that runs once per item.
- A search through one collection inside a loop over another, such as `%in%`, `which()` or `includes()` on every item.
- A helper that wraps a builtin and adds work to every call of it, across a whole package.
- Work repeated on every call for the same value, such as encoding, parsing or compiling it again.

**Verifying a candidate.** Time the code at n and at 4n.
A linear one takes about 4 times as long, and a quadratic one about 16 times.

**Not this habit.** Code whose sizes the code itself fixes and keeps small.
Also not this habit: a constant factor traded for clarity, when the input cannot grow.

**The question that decides a candidate:** can the input decide how often this runs, and what does each run cost then?
