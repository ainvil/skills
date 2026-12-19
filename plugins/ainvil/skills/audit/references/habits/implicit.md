# Leaning on a default in place of saying what the code needs (`implicit`)

**Known as.** Code that relies on what a default happens to do falls under Hyrum's law (Winters et al., *Software Engineering at Google*); "explicit is better than implicit" (the Zen of Python); obscurity (Ousterhout, *A Philosophy of Software Design*).

**What the assistant does.** It leaves out what code needs whenever a default supplies it today, such as a component that a function adds by default, an argument whose default happens to match, or a setting that the environment provides.
It reads the explicit form as redundant, and removes it or recommends removing it, to keep the code short.
It treats a convenience meant for interactive use as the way to write code that is meant to last.

**What the user wants instead.**

- Code that is meant to last, such as an app script, an example or a migration note, states what it relies on, even if a default supplies it now.
- A default serves interactive use, where a person sees the result and corrects it.

**Why it fails.** A default can change, and nothing ties it to the code that relied on it.
Once it changes, the code still runs without what it needed, and nothing says so.
An explicit statement either keeps working or fails where it is made, with a message that names what is missing.

**Examples.**

- An app script that leaves out a plugin, a component or a dependency, because the framework adds every one that is available.
- A migration note or a guide that tells readers to drop an explicit declaration, because a default covers it.
- A review or a recommendation that calls an explicit declaration redundant, since the default holds the same value.

**Verifying a candidate.** The code works while the default holds, so there may be no input that it gets wrong.
The evidence is the default that the code relies on, where that default is set, and what the code does once the default no longer supplies what it needs.

**Not this habit.** Leaving a default alone if the code does not depend on its value, such as a formatting option.
Code meant for interactive use, such as a snippet typed at the console.

**The question that decides a candidate:** would the code still do what it is for if the default changed?
