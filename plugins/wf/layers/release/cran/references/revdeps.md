# Reverse dependencies (section 3)

**The question is whether this breaks what CRAN currently ships.**
A workflow that installs dependents from their GitHub branches answers a different one, whether you break your siblings' development state, and the two diverge exactly when it matters: a sibling's `main` may already carry the adaptation its CRAN version lacks.

The pre-flight report's `revdeps` line counts the CRAN dependents (`which = "most"`).
None is the normal first-release case, and an answer rather than a gap: say so in the issue and tick the box.

## Where to run it

**If the settings name CI that checks them, read the jobs rather than running anything**: the summaries of the run on the PR head, and the per-package logs from its artifacts.

**Otherwise, `revdepcheck`**, if the task library has it. It checks each dependent against the CRAN version of your package and against the new one and reports only what changed, which is the release question exactly. It installs every dependent's full tree, so run it from the task root in the background:

```r
usethis::with_project("worktrees/<pkg>", usethis::use_revdep())  # once: revdep/ and its ignore entries
revdepcheck::revdep_check("worktrees/<pkg>", num_workers = 4)
```

Read `revdep/README.md` and `revdep/problems.md`; `revdep/cran.md` is written to be pasted into `cran-comments.md`.
Commit those summaries with the prep, as the tidyverse flow does.
The ignore entries keep the bulky parts out.
An untracked summary would stop `/work clean` from removing the worktree.
Skip `revdepcheck::cloud_check()`, which wants Posit infrastructure.

A dependent with too large a tree to check locally is what CI jobs are for; adding them is a change of its own, not part of a release.
The reusable `r-devel/recheck` workflow runs the same comparison inside the `rcheckserver` container, built to carry CRAN's Debian system libraries:

```yaml
jobs:
  revdep_check:
    uses: r-devel/recheck/.github/workflows/recheck.yml@v1
    with:
      which: ${{ inputs.which }}     # strong | most
```

It runs `r-release` on Ubuntu rather than CRAN's `r-devel` on `debian:testing`, so results can differ from CRAN's.

**An archived package has nothing to compare against**: both sides start from the version CRAN serves, and there is none. `recheck`'s old-version leg errors then, and the matrix's default `fail-fast` cancels the new-version leg too; a CI job that lists dependents of the CRAN release fails for the same reason, which is expected rather than red CI to fix.
The dependents have been checked without the package since the archival, so ask whether the new version breaks the code paths its return re-enables: check them against the new tarball directly with base R's `tools::check_packages_in_dir()` given `reverse = list(which = "most")`, and record in the issue what you ran.

## Reading it

**Never make a revdep check required.** As the `recheck` README puts it, a revdep check is "typically too volatile to use as an automatic pass/fail CI test": results turn on the platform, network and unrelated failures in other people's packages.
Treat the output as evidence for `cran-comments.md` and the issue, and tick the box on your reading of it.

If a dependent breaks:

- One you maintain: fix it there first, and say in `cran-comments.md` that a coordinated update is coming. If a sibling's `cran-comments.md` has shipped that note before, copy its wording.
- One you do not: tell its maintainer before you submit, with `/report` on their tracker or a PR, and say in `cran-comments.md` what breaks, why, and that they have been told.
