# Carrying on without what failed (`carry-on`)

**Known as.** The opposite of failing fast (Jim Shore, "Fail Fast", *IEEE Software*, 2004); error hiding, or swallowing an exception.

**What the assistant does.** When something that a part of the code needs fails, it catches the failure, reports it where nobody who uses the result looks, such as a log or the browser console, and carries on without it.
It renders a component without the value, sends a request without the field, or returns what it has.
It takes keeping the rest going for robustness.

**What the user wants instead.**

- A failure shows where its effect shows: in the place of the component that could not get what it needs, in the reply to the request, or as an error that reaches the caller.
- The message names what failed and what needed it.
- The code carries on without a thing only if nothing that it does needs that thing.

**Why it fails.** The part that went without what it needed still runs, so the failure shows up later and elsewhere, as a symptom whose message names something other than its cause.
That may be a component that draws nothing, or an error from code further along that lacks the value.
Whoever looks into the symptom finds no trace of the cause where they look, while the report sits in a log that they have no reason to read.
The further the code carries on, the further the symptom lands from its cause.

**Examples.**

- A `try`/`catch`, or a handler of a rejected promise, that logs or reports the error and goes on, leaving the result without the part that failed.
- A component that renders, or a request that goes out, without a value that it names as one it needs.
- A report to the console or a log as the only trace of a failure that changes what the user sees.
- A comment on an error path that says the code "carries on", goes "without it" or does its "best effort".

**Not this habit.** Leaving out something that the code at hand does not need, as long as the failure is reported, such as one value among many that a request sends in case its receiver reads it.
Also not this habit: a boundary that shows the error in the place of what failed, which is the failure shown where its effect shows.

**The question that decides a candidate:** does the code that carries on need what failed?
