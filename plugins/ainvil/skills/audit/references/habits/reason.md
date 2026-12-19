# Refusing without saying why (`reason`)

**Known as.** Boolean blindness (Robert Harper): a yes or no that drops what the code knew; error messages that help to diagnose and recover (Nielsen's usability heuristics).

**What the assistant does.** A check that decides whether something may happen answers only yes or no, although the code knows why the answer is no.
The caller then refuses with a general message, such as "the check failed, with these arguments", which names the inputs but not the cause.
The assistant takes that message as enough, since whoever reads it has the inputs and could work out the cause.

**What the user wants instead.**

- A refusal says what is wrong, in a sentence that names the object and the cause, so that whoever reads it understands what happened.
- A check that can fail for several reasons gives each reason a sentence of its own.
- A bare no is fine only if the general message already says the cause, as for a check that a named object exists.

**Why it fails.** Whoever reads a general refusal has to repeat the check to learn the cause.
A caller that acts on the message alone, as a language model does, retries with the same mistake or guesses.
A user sees a refusal that names inputs that look right to them.
A change can also send a path through a more general check, as when a specific operation is replaced by general ones.
The specific message is then lost, and nothing shows that it was.

**Examples.**

- A validation function that returns `false`, when it could say which condition failed.
- A refusal that lists the arguments it was given, but not which of them is wrong or why.
- A change that replaces a specific operation with general ones, so that the specific refusal falls back to the general check's message.

**Not this habit.** A check whose one cause is plain from the general message, such as an object that the board does not hold.
Also not this habit: a refusal that names its cause in a sentence and carries a flag for programs beside it.

**The question that decides a candidate:** does the code that refuses know the cause, and does its message say it?
