# Moving an issue to the repo its fix lands in

**Transfer the issue first**, then do everything in the target repo:

```sh
gh issue transfer "$N" <owner>/<target-repo>   # prints the new URL
```

The transfer renumbers the issue in the target repo, and the old number becomes a redirect.
Re-resolve the repo and `N` to the target and its **new** number before continuing, so that the branch, the PR and the `Fixes #N` trailer are all in one repo and named alike.
Do **not** instead open the PR against the original issue with a cross-repo `Fixes owner/repo#N` trailer: GitHub does not reliably close a redirected issue from another repo.
If you only find the wrong repo **mid-implementation**, stop, transfer, and set up the work env again in the target repo under the new number.

A transfer only works between repos you can write to, and in practice within one owner.
For a root cause in a repo you don't maintain, such as an upstream dependency, don't transfer: file it there with `/report`, and keep this issue for whatever workaround belongs in this repo.
