# Keeping and building on what nothing needs (`unneeded`)

**Known as.** YAGNI (Extreme Programming); Speculative Generality and Dead Code (Fowler, *Refactoring*); a second copy kept in step breaks a single source of truth, the DRY principle (Hunt and Thomas, *The Pragmatic Programmer*).

**What the assistant does.** It leaves code in place that no use needs, or builds on top of it: a requirement from an issue or a page, a mechanism in the code, a format or a convention.
When that thing causes a problem, the assistant adds to it: a lookup to find what is missing, or a second copy with code to keep the two in step.
How it reasons about such a premise in a session, rather than what the code shows, is the `premises` rule's subject.

**What the user wants instead.**

- Before building on something, find the use that needs it: the code that reads it, and what that code would do without it.
- If nothing needs it, or each use could do without it, remove it rather than serve it.
- If a use needs it, keep it with that use, so that nothing has to find it, fetch it or keep a copy of it in step.

**Why it fails.** What is built on an unneeded thing makes that thing harder to remove, since the new code needs it too.
The next workaround then needs the first one.
Complexity grows where nothing needs it, and it takes the attention that the hard parts of the problem need.
The workarounds also fail in their own ways: a lookup by name collides, two copies drift apart, and every layer that passes a value down has to keep passing it.
Asking whether the thing is needed often removes the problem and its workaround together.

**Examples.**

- A lookup that builds a name from an id, such as the name of a file, a class, a method or a key, and searches for it, taking the first match.
- A list of what exists, built by scanning names, such as those of methods, files or exports.
- One fact kept in two places, such as on both sides of a boundary, with code that sends one copy to the other or checks that they agree.
- Two stores of one value, such as the values that someone set and the defaults beside them, with a read that takes the one or else the other, kept only so that the code can tell where a value came from, which no use reads.
- A value sent across a boundary that the receiving side could hold itself.
- Code that writes a full stored format, versions included, when it only hands values to the code that stores them.
- An optimisation that no use needs, such as a small cut in the size of a download, built because an issue asked for it.
  When the tool that the issue proposes does not work, the assistant writes code of its own in its place, which depends on how another package lays out its files.
- Detail in an error message that the reader can work out from what the message already names, such as the owner of an id that only one owner can hold, with state kept only to fill it in.
- A comment that justifies code by other code or by a format, as in "since X carries no Y, this searches", rather than by a use.
- A workaround for a constraint that the same code base chose and could drop.
- A case put on a shared mechanism because another case needs the mechanism, when that other case is known to be moving off it, as a planned change says.
  Once it has moved, the mechanism serves only a case that never needed it.
- An alias, a deprecated wrapper, an old argument name or an old shape kept beside the new one so that code written against the old interface keeps working, when that code could change instead, with migration notes that say how.
- Code in a package of a rewrite that reads the shape of the old stack's files, such as a migration from that shape, when a conversion outside the package owns those files.
- An order computed from metadata, such as a sort of packages by their dependencies, when the order in which the values already arrive meets every use.
- A filter or a check that nothing reaching it fails, kept because a page or an issue defines the set by it.
- A check of a value that the code reading the value makes again, with an error of its own.
- A second place to declare what an owner already declares, as when an issue asks that each implementation of a contract may add to the contract's list.
  What the list holds then depends on which implementation runs, and an implementation that needs an entry of the owner's has to declare it again.
- Code carried over from the pieces that a change merges into one, such as several commands that become one.
  The assistant keeps a piece's checks as a helper that only the merged piece calls, and copies each field of an input into a new object, when a schema already limits the input to the fields that the output takes.
  It also declares a type that lists the fields of a type the code base already has.
  The change then adds about as many lines as it removes, although the merged piece needs less code than the pieces did.
- An extension point that no package fills, such as one that lets an app replace the UI of a setting that another package defines, reshaped because an issue reports a flaw in it, with a change to a protocol and a new check for its misuse, when removing the extension point removes the flaw and the check with it.
- A package's own preset, such as its default theme, carried into a rewrite under a new name because an issue lists it, when each of its values either repeats a default that another package owns or overrides that default, which the owner should settle instead.
- A library that two programs share, such as functions that two scripts both load, when each program gathers the same inputs for the functions.
  One program could run the other and read what it writes, which leaves the work and its inputs in one place, with one set of tests.

**Verifying a candidate.** The code often works, so there may be no input that it gets wrong.
The evidence is instead every reader of the thing, each with what it would do without it.
A finding names the thing, its readers and the design that serves them without it, which is often to delete it.

**Not this habit.** A need that a use in the code or the user plainly has.
A constraint from outside the code base, such as a protocol, a third-party API or a format that others write.
Complexity that the hard part of the problem needs.

**The question that decides a candidate:** which use needs this, and what would that use do without it?
