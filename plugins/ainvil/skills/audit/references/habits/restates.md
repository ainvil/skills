# Repeating the code in a comment (`restates`)

**Known as.** Redundant comments and noise comments (Martin, *Clean Code*, ch. 4); comments that repeat the code (Ousterhout, *A Philosophy of Software Design*, ch. 13).

**What the assistant does.** It writes a comment that says in words what the code next to it says in code: the name of the function it calls, the loop it runs, the value it returns.
Every block gets such a comment, so that the code reads as a list of steps with a caption each.

**What the user wants instead.**

- A comment says what the code cannot: why it does this, what it relies on, what a caller has to know, or what a name leaves out.
- Where a block needs a caption to be understood, a function or a variable with a good name carries it instead.
- Where the code says it all, no comment.

**Why it fails.** The reader reads everything twice, and learns nothing the second time.
The comments that matter, the ones that say why, are lost among them.
And a comment that repeats the code has to change with it: when it does not, it states something that the code no longer does.

**Examples.**

- "# Loop over the rows" above a loop over the rows.
- "Return the result" above a return.
- "Set the timeout to 30 seconds" above `timeout = 30`, with nothing on why 30.
- A docstring that only repeats the function's name and the names of its arguments.
- A caption above each step of a function whose calls are already named for the steps.

**Not this habit.** A comment that a tool or a format requires, such as the documentation of an exported function that a documentation generator renders, as long as it says what a caller needs.
A summary of a block that is long or dense, where the comment saves the reader from working it out.
A comment that explains a regular expression, a bit operation or a formula, whose code does not read as words.

**Verifying a candidate.** The comment works as code, so there is no input that it gets wrong.
The evidence is the comment and the code it repeats, side by side, and that the comment adds nothing to it.
A finding names the comment and what, if anything, it should say instead, which is often nothing.

**The question that decides a candidate:** what does this comment tell a reader that the code next to it does not?
