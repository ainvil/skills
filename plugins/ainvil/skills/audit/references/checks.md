# Checks that replace audit habits

Some habits are caught more reliably by a check that runs on every change than by an audit.
A habit moves here once a check can enforce it; the check is set up once per repo, after which there is nothing to audit.
Until a repo has its check, a review of a change in that repo still looks for the habit by hand.

## Letting a test pass while it prints errors or warnings (was `noise`)

Known as broken windows (Hunt and Thomas, *The Pragmatic Programmer*), and treating warnings as errors.
A message that a passing test prints goes unseen, so what it reports stays in: a bug, an update that the test does not wait for, or a stand-in that the test left out.

**The check.** A setup that the whole suite shares fails a test on any error or warning that it prints: in Vitest, a `console.error` and `console.warn` spy in the setup file that fails the test; in testthat, warnings as errors in the check (`options(warn = 2)` for the test run, or testthat's own setting).
A test that sets off a message on purpose names it and asserts it.
An exception that waits for an upstream fix names the issue and matches that one message alone.

What it catches: act warnings, errors that a stub logs, errors of React's development build, a spy that swallows every `console.error`, a warning that a test's setup failed, and `suppressWarnings()` around a test's code.

## Giving each element a size of its own (was `scale`)

Known as Magic Number (Fowler, *Refactoring*), and a spacing and type scale defined once as design tokens.
A size of its own does not follow the theme, so a frontend that changes a step or the unit restyles the rest while the element falls out of step.

**The check.** stylelint forbids raw lengths for sizes of text, paddings, margins, gaps and heights outside the theme's variables, as with `declaration-property-value-allowed-list` or a plugin that requires design tokens.
Each size then takes a step of the theme's scale, a multiple of the theme's unit, or a factor of a step.
A size that the content fixes, such as that of an icon or a thumbnail, is allowed by name.

What it catches: sizes of text a pixel apart beside a theme with a few steps, paddings and gaps in pixels beside a theme's unit, and a move onto a theme that replaces the colours but keeps the sizes.
