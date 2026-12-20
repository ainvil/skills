# Adding a name without an abstraction (`shallow`)

**Known as.** Shallow modules, whose interface is about as complex as what they do (Ousterhout, *A Philosophy of Software Design*); Lazy Element, a function or class that does not earn its keep (Fowler, *Refactoring*).

**What the assistant does.** It wraps code in a function, a method, a class or a module that adds a name but hides nothing.
The wrapper passes its arguments through, renames a call, or holds one expression that a caller could write as plainly.
It takes the extra name for structure, since each piece now looks small and named.

**What the user wants instead.**

- A function or module earns its place by hiding something: a decision, a sequence of steps, a detail that callers no longer need to know.
- Code that hides nothing stays inline at its use, or the existing function is called directly.
- A helper used once is inlined, unless its name says something that the code it holds cannot say.

**Why it fails.** Each wrapper is one more name that a reader has to look up, only to find the call they would have read anyway.
Its interface is as large as what it does, so it hides no complexity and adds its own: one more place to keep in step, one more name to agree on.
Small named pieces look like design, which hides that the code has not been organised around what it hides.

**Examples.**

- A class, a generic or a method per kind whose only job is to return a constant.

**Not this habit.** A wrapper that converts, checks or guesses values on their way through, which is `layer`.
A function that the code base calls from several places, whose name states the decision those places share.
A seam that a test needs for a dependency, which production calls the same way.

**The question that decides a candidate:** what would a caller have to know or do if this wrapper were inlined?
If the answer is "nothing more", the wrapper hides nothing.

**How a candidate is verified.** The code works, so there is no input that it gets wrong.
The evidence is the wrapper's body set against its callers: a finding shows one call with the wrapper and the same call inlined, and names what, if anything, the wrapper hides.
