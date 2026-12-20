# Putting what tests need in the code that production runs (`test-only`)

**Known as.** Test Logic in Production, with its variants Test Hook and For Tests Only (Meszaros, *xUnit Test Patterns*).

**What the assistant does.** When a test needs to reach or observe a part of the code, it adds what the test needs to the code that production runs: an option that turns the test's part on, a branch on whether the code runs under test, or a helper that only tests call, shipped with the rest.
It takes a default that leaves the test's part off as enough to keep production as it was.

**What the user wants instead.**

- What only tests need lives where only tests load it, such as a module of its own, a helper file of the test suite or the test harness.
- It reaches the code from outside, through what production uses too, so that production runs the same code with or without a test, and carries none of what tests need.
- If a test mode has to add to what production serves, it adds beside that code, such as one more file that it loads, rather than a branch inside it.

**Why it fails.** Production then carries code that it never runs, which every reader has to understand and every change has to keep working.
An option becomes part of the signature of a function that production calls, and code other than the tests can set it, or read what it exposes rather than go through the interface meant for that.
And each branch on test mode is a place where the code under test differs from the code that production runs, so the tests that turn it on exercise a path that production never takes.

**Examples.**

- An option, an argument or a field that only tests set, often named for testing, on a function that production calls.
- A branch on whether the code runs under test, such as on an environment variable, a framework's setting for its test mode or a flag, inside code that production runs.
- A helper that only tests call, in a bundle, a module or a namespace that production loads.
- A global, or an export of a package, that exists only so that tests can read internal state.

**Verifying a candidate.** Production runs such code correctly, so there may be no input that it gets wrong.
The evidence is every caller of the option or the helper, each of them a test, and a place outside the code that production runs from which the tests could load what they need.
A finding names the option or the helper, its callers and that place.

**Not this habit.** A dependency that a function takes, with a default that production uses, and which tests replace with a stub, since the code runs the same with either.
Also not this habit: a framework's own mechanism for tests that does nothing outside its test mode, such as Shiny's `exportTestValues()`, whose expressions run only when a test asks for them.

**The question that decides a candidate:** would production run, ship or expose this if nothing tested the code?
