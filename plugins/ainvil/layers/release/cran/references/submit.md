# Submit (section 4)

**Submit from the work env** section 3 prepared, on the release branch. No new checkout: the env already holds the branch, and git allows a branch in one working tree only, so checking it out in the main checkout fails.
Nothing needs moving anyway: the env is not cleaned before the merge, so `CRAN-SUBMISSION` lives exactly as long as it is needed.

## Why the PR stays open

Upstream's checklist has no PR at all and commits the bump straight to `main`, an assumption from a repo with one committer.

- **Each resubmission would need its own PR** under branch protection, while the issue, the CRAN thread and the `## Resubmission` history all belong to one round trip. Holding the branch keeps it to one issue and one PR, and each resubmission push re-runs CI in place.
- **The submitted tree is the checked tree.** CI ran on the branch; merging first would submit a merge commit nothing had checked, however cleanly it merged.
- Nothing in the tooling objects: with `CRAN-SUBMISSION` present, `use_github_release()` reads the SHA from it and skips its non-default-branch challenge. Merge with a merge commit (never squash or rebase) so the submitted commit stays reachable from `main` and the tag stays valid.

**Check the NEWS merge if work lands on `main` during the wait.** Entries there go under `main`'s `(development version)` heading, which section 3 renamed on the branch, and git can fold them into the release section, where they claim a release they never reached. Read that section after the merge, and move anything that did not ship under the development heading the post-release bump opens.

## Upload

**Build only a committed, pushed tree.** The tarball comes from the worktree's files and the SHA section 6 tags is `HEAD`; a late uncommitted edit puts them apart. Both must print `0`:

```sh
git -C "$WT" status --porcelain | wc -l
git -C "$WT" rev-list --count '@{u}..HEAD'
```

**Call the upload directly, never `devtools::submit_cran()`.** Its two `yesno()` prompts abort under `Rscript` ("Called from non-interactive context."), and faked interactivity is worse: `utils::menu()` returns 0, which the wrapper reads as "no" and returns silently, so the run looks clean and nothing was submitted.
From the task root:

```r
pkg <- devtools::as.package("worktrees/<pkg>")
built <- pkgbuild::build(pkg$path, tempdir(), manual = TRUE)
devtools:::upload_cran(pkg, built)
```

`upload_cran()` posts the tarball with `cran-comments.md` as the comment and confirms the policy check, aborting if CRAN does not answer with a submission.
What the prompts guarded is the maintainer address (gate 1) and a last look (the user saying to submit), so nothing is skipped.
Both functions are internal; should either move, read `devtools::submit_cran` and take what it calls between its prompts rather than restoring the wrapper.

## `CRAN-SUBMISSION`

**Write it yourself.** The wrapper's `flag_release()` guards on `devtools:::uses_git()`, a test for a `.git` *directory*, where a worktree has a `.git` *file*; it returns early and writes nothing. Left alone this surfaces days later as a tag on the wrong commit. Write what it would have:

```r
sha <- system2("git", c("-C", pkg$path, "rev-parse", "HEAD"), stdout = TRUE)
write.dcf(list(Version = pkg$version,
               Date = format(Sys.time(), tz = "UTC", usetz = TRUE),
               SHA = sha),
          file = file.path(pkg$path, "CRAN-SUBMISSION"))
usethis::with_project(pkg$path, usethis:::get_release_data())$SHA   # what section 6 reads
```

The ignore entries from section 3 keep it out of the tarball and the branch; `git status` in the env should not list it.

**Record the SHA in the tracking issue as soon as the upload returns.** The file exists only in the env that submitted, and without it `use_github_release()` falls back to whatever `HEAD` is *then* and silently tags a later commit than CRAN accepted. A `git clean` or an early `/work clean` is all it takes; the issue is the durable copy.

```sh
cat "$WT/CRAN-SUBMISSION"   # paste into the issue
```

**Do not `/work clean` before section 6 has tagged**, for the same reason.

## Mark the PR ready

Leave the prep PR a draft until the upload, then mark it ready: the flag tracks whether the content is still moving, and the upload ends that.

```sh
gh pr ready "$PR" --repo "$REPO"
```

Acceptance is not the signal, since nothing about the PR changes then; it unblocks the merge. A rejection puts the content back in motion, so re-draft it while the fix lands.
Nothing gates on draft status mechanically; what holds the branch is the rule that the merge waits for CRAN. `/merge` calls `gh pr ready` itself, which does nothing to a PR already marked.

## Resubmitting

On rejection, fix the problems on the still-open branch, bump the *patch* version, add a `## Resubmission` section at the top of `cran-comments.md` describing what changed, and resubmit.

**Bump by renaming the heading, not with `use_version()`.** The top heading is numbered by now and `use_news_heading()` only renames a `(development version)` one, so `use_version("patch")` would stack an empty `# <pkg> <next>` above it, which `use_github_release()` then publishes as the release body. From the task root:

```r
usethis::with_project("worktrees/<pkg>", {
  pkg <- desc::desc_get_field("Package")
  old <- as.character(desc::desc_get_version())
  desc::desc_bump_version("patch")
  new <- as.character(desc::desc_get_version())
  news <- readLines("NEWS.md")
  news[match(paste("#", pkg, old), news)] <- paste("#", pkg, new)
  writeLines(news, "NEWS.md")
})
```

Set `$NEW_VERSION` to the new number and retitle the issue, so a later session reads the right one:

```sh
gh issue edit "$N" --repo "$REPO" --title "Release $PKG $NEW_VERSION"
```

Record each round trip in the issue, and re-read this file before resubmitting: the branch has moved, so `CRAN-SUBMISSION` is rewritten with a new SHA that needs recording too.
