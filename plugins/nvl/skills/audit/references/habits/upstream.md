# Asserting on what another package supplies (`upstream`)

**Known as.** Fragile Test through data sensitivity, and the shared fixture it depends on (Meszaros, *xUnit Test Patterns*).

**What the assistant does.** A test that runs on another package's fixtures or registries checks everything that they hold, as an exact list, a count or a position.
It does not limit itself to what the code under test adds.
So it counts every entry in a group, lists every group, or takes the first field that it finds.
Those include entries that the other package supplies for reasons of its own, which the code under test does not use.

**What the user wants instead.**

- A test relies on the other package only for its interface, such as its commands, its API, or a value that the code requires.
  It does not rely on what the other package's fixtures happen to hold.
  A test that needs entries to work on, such as blocks, classes, options or plugins, gives its own, even if it only edits or reads them.
- It checks only what the code under test adds or reads: its own entries, and entries that the test defines itself, in a group that nothing else fills.
- It finds an element by the entry that it belongs to, not by its position among other entries.
- When it checks order or presence, it leaves out the entries that it does not own.

**Why it fails.** The other package changes what it supplies for its own reasons.
It adds an entry, retires one, or moves one to another group.
Each change fails tests downstream, though the code under test does nothing wrong.
If the other package's merge queue runs the downstream's checks, the queue ejects its PRs on those failures.

**Examples.**

- An exact list of the groups that a page shows, which includes a group that only the other package's entries fill.
- A count of the entries in a group that the other package fills too.
- The first field or button of a group, taken by its position.
- An expectation that a fixture holds the other package's default for a value that the code under test never reads.
- A test that runs on the other package's fixture and names entries that it holds, though the test only edits or reads them.
  Examples are an edit of an entry that the fixture holds, an expectation of every entry that an edit reaches through the fixture's links, an entry of a kind that only the fixture registers, and a notification from a plugin that only the fixture's app runs.

**Not this habit.** A test that uses the tools of the other package that the code under test uses, and reads what that package holds through its interface rather than by naming it.
Also not this habit: a check on a value of the other package that the code under test requires and reads, and a test of the other package's own contract, in that package.

**The question that decides a candidate:** would the check fail if the other package added, removed or moved one of its own entries, while the code under test stayed right?

**How a candidate is verified.** In a copy of the worktree in the scratch directory, add an entry of the other package's kind to the test's setup, in the group or at the position at issue, and run the test there.
A candidate fails, though the code under test is unchanged.
