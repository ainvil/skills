# Reporting a fault as a refusal (`fault`)

**Known as.** The difference between programmer errors and operational errors (Pacheco, "Error Handling in Node.js"), or bugs and recoverable errors (Joe Duffy, "The Error Model"); a lost cause and stack, where exception chaining would keep them.

**What the assistant does.** When code catches what other code throws, such as a hook of a plugin class, a migration or a callback that a package gives, it reports the failure as it reports a refusal: a sentence with the error's message, for whoever made the request.
The error itself goes, with its stack: nothing logs it at error, and the error that reaches the caller does not carry it as its cause.
The assistant takes the sentence for the report, since it already says what went wrong.

**What the user wants instead.**

- A fault, which code that someone has to fix threw, is reported as a fault where it is caught: logged at error, as the cause of an error whose message says what failed, so that its stack reaches the log.
- The line names the object whose code failed in an attribute, beside the message.
- Whoever made the request still gets the refusal, with its sentence.

**Why it fails.** A refusal goes to whoever made the request, who cannot fix the code, and to the log at debug at most, which a deployment may not write.
Its sentence says what went wrong, but not where, since the stack went with the error.
So whoever has to fix the code finds no report of the fault, or one whose stack points at the catch.

**Examples.**

- A `catch` that pushes a sentence with the error's message onto a list of failures, and drops the error.
- A `catch` that throws an error of its own with the caught error's message, without the caught error as its cause.
- A failure of code that a package supplies that reaches the log only as part of a refusal, at debug.

**Not this habit.** A refusal of input that nobody has to fix in code, such as text that fails to parse or a change that a check refuses.
Also not this habit: a catch that hands the error on as the cause of its own, to a caller that logs it with its stack.

**The question that decides a candidate:** is what the code caught a fault of code that someone may have to fix, and is it reported where faults go, at error with its stack?

**How a candidate is verified.** A test makes the caught code throw and captures the log: the finding holds if no line at error carries the thrown error, itself or as a cause.
