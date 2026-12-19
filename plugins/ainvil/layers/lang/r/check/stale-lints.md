# Phantom lints from a stale install

When `object_usage_linter` reports `no visible binding for global variable '<x>'` or `no visible global function definition for '<x>'`, and `<x>` is an internal helper you just added, it is almost never a real lint.
lintr resolved the package against a stale install, for one of two reasons:

- `.libPaths()` lacked the task library, because `Rscript` ran from the worktree instead of the task root.
- The task library was not reinstalled after `<x>` was added.

The sign is that it is selective: older internals resolve, and only your new symbols read as missing, since the stale install has the old ones but not yours.

Before changing any code, reinstall into the task library and run the lint again from the task root; the finding goes away.
