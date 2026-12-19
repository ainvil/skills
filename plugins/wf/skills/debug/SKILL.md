---
name: debug
description: Use when something fails and its cause is not known yet, as in "why does this test fail?", "debug this", "it worked yesterday" or "find the root cause", when `/fix` takes up a bug whose cause the issue does not show, or when CI fails for a reason that its log does not show.
argument-hint: "[what fails]"
---

# Debug a failure

Find the cause of this failure: $ARGUMENTS

Until step 3 is done, change code only to test an explanation.
A change that makes the failure go away without explaining it can hide the cause.

## 1. Reproduce the failure

Find a command that shows the failure, and run it.

- Check that it shows the failure that was reported, with the same error or the same wrong result, and not another one nearby.
- Cut the input and the steps down until the failure needs everything that is left.
- **If it fails only sometimes,** run the command in a loop and note how often it fails.
  After the fix, run it often enough that the old rate would have shown a failure.
- **If it fails only in CI,** the failing run on the PR's head commit is the repro.
  Compare that run with a local one: versions, operating system, locale, environment variables, test order.
  If the log does not show enough, push a commit that prints the missing values, and remove it once you have them.
- **If you cannot reproduce it,** say so, list what you tried, and ask the user for what is missing, such as a log or the input.
  Do not offer a guess as a fix.

## 2. Trace it back to its cause

The cause is the first place where the code does something wrong, or does not handle a state that it should handle.
The error often shows up much later.

1. Start at the place that fails, and print the actual values there.
2. Find the code that produced the wrong value, and look at its inputs in the same way.
3. Go on until the inputs are right and the output is wrong.

If an earlier version worked, `git bisect run <command>` finds the commit that broke it.

When you have an explanation, say what you would see if it were true, then check that.
Test one explanation at a time, and undo its change before you test the next.
After three wrong explanations, tell the user what you ruled out, and question what the three had in common.

## 3. Confirm the cause

You have the cause when both of these hold:

- It explains everything that you saw, including why other cases work.
- Changing only that place makes the failure go away, and undoing the change brings it back.

If the user asked only why something fails, report the cause and stop here.

## 4. Fix it at the cause

- **Ask whether the state that triggers the failure is a valid one.**
  If it is, handle it at the place that you found.
  If it should never occur, fix the code that produces it.
  Do not add a guard, a retry, a caught error, a longer timeout or a looser test at the place that fails.
  Each of these only hides the cause.
- **If the cause is in another repo,** do not change that repo.
  In a fix, follow what `/fix` says about a root cause in another repo.
  Otherwise report the cause to the user, and offer to file it with `/report`.
- **If the cause is not the one that the issue names,** go back to step 2 of `/fix`, and treat it as a departure or a concern.

Then remove the debugging output and the trial changes, and run the command from step 1 again.

## Report

Give the cause in a sentence, with its file and line and the output that shows it.
Name what you could not confirm.
