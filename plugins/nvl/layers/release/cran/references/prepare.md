# Prepare for release (section 3)

Prep goes through the ordinary flow, `/work`, `/commit`, `/pr`, and stops there.
The PR stays open across the whole CRAN round trip and merges in section 6.

## The env

Key the env to the tracking issue, so the branch carries its number the way `/fix` would:

```sh
N=<tracking issue number>; ID="${N}-release"
```

Run `/work create "$ID"`, then `/work add "$ID" "$PKG" "$ID"`, and set `WT="${WORK_WORKSPACE:-$HOME/projects}/.tasks/$ID/worktrees/$PKG"`.
Run R from the task root and point usethis at the worktree with `usethis::with_project("worktrees/<pkg>", ...)`; the snippets below show the bare calls.

## Version and heading, first

Do it before any other edit, on the clean branch: `use_version()` refuses a dirty tree under `Rscript`.

For a patch release whose number is already right, only the heading changes:

```r
usethis:::use_news_heading(as.character(desc::desc_get_version()))
```

In any other case (a minor or major release, a `.9000` number, a number CRAN already has), bump the version; the same call retitles the development heading and carries its bullets across:

```r
usethis::use_version("minor")   # or "major", or "patch"
```

**None of these calls commit.** `use_version()` ends in `usethis:::git_ask_commit()`, which returns at once when not interactive, without saying it skipped anything.
The change lands with the rest of the prep through `/commit`; check `git status` rather than assuming a call finished the job.

## A CRAN-clean DESCRIPTION

Drop the `Remotes:` entries gate 2 flagged once their dependencies are on CRAN, and raise each floor to the CRAN release in the same edit.
A stale entry points installers at a GitHub source that has diverged from the CRAN build, and CRAN's incoming check flags the field.
A development floor (`foo (>= 1.8.2.9008)`) trips `release_checks()` even once CRAN holds a release above it, `Suggests` included.

## Build ignores for a worktree

In a worktree `.git` is a file holding a `gitdir:` pointer, and `R CMD build` drops only the directory form, so a tarball built in the env ships `.git` and the check reports it under hidden files.
`CRAN-SUBMISSION`, which section 4 writes into the env, needs both ignore files: without a `.gitignore` entry it shows as an untracked change, which `/work continue` reports as edits and `/work clean` refuses to discard.
Add all three lines in the prep commit, so the branch is final before it is submitted:

```sh
RB="$WT/.Rbuildignore"; GI="$WT/.gitignore"
grep -qxF '^\.git$' "$RB" || printf '^\\.git$\n' >> "$RB"
grep -qxF '^CRAN-SUBMISSION$' "$RB" || printf '^CRAN-SUBMISSION$\n' >> "$RB"
grep -qxF 'CRAN-SUBMISSION' "$GI" || printf 'CRAN-SUBMISSION\n' >> "$GI"
```

## Traps of the build environment

- **Match the package's roxygen pin** (`roxygen` line of the pre-flight report), which need not be what the task library holds. Regenerating with another version rewrites `man/` wholesale (8.0.0 over a 7.3.3 package also strips `\docType{data}`); install the pinned version into the task library when they disagree. A repo whose CI regenerates the docs fails the PR on the mismatch too.
- **Know which checks set `NOT_CRAN`.** It decides whether `skip_on_cran()` tests and `spelling::spell_check_test()` run. `r-lib/actions/setup-r` exports `NOT_CRAN=true`, and `testthat::test_local()` and `devtools::check()` set it too, so they behave like CI, not like CRAN; a bare `R CMD check` or `rcmdcheck` leaves it unset and skips them, so a local `SKIP 1` against CI's `SKIP 0` is this, not a regression. To see what CRAN sees, pass `env_vars = c(NOT_CRAN = "false")`.
- **CRAN has no services.** If tests use a database or another server, make one run with it stopped: each test that needs it has to skip cleanly.
- **No TeX** (`tex: no`): only then run `devtools::check()` with `manual = FALSE`. "pdflatex not found! Not building PDF manual." is then harmless, since `R CMD build` only puts a manual in the tarball under `BuildManual: yes`; win-builder is the first build of the manual, so read its result for it.

The settings may name more.

## Commit, PR, label

Polish NEWS, update `cran-comments.md` and run the checks from the task root, then `/commit` and `/pr` as usual; the project's pre-push gate applies unchanged. Keep the PR number:

```sh
PR=$(gh pr view "$ID" --repo "$REPO" --json number --jq .number)
```

**Label the prep PR `release`.** CI release jobs key off it and re-run on every push while it is on, and it makes release PRs findable even if no job reads it.
`gh label create` fails on an existing label, hence the guard:

```sh
gh label create release --repo "$REPO" --color 0E8A16 \
  --description "Release-prep PR: CRAN submission candidate" 2>/dev/null || true
gh pr edit "$PR" --repo "$REPO" --add-label release
```

**Let `/pr` write its `Fixes #<n>` trailer.** The prep PR merges after acceptance, so the merge is the release landing and closing the issue on it is right.
The landing-page check days later outlives the auto-close and does not need the issue open; reopen only if CRAN comes back after acceptance.

**Submit to win-builder once CI on the PR is green**, since CI covers what a local run cannot. Once only; see [checks.md](checks.md#win-builder).

Green CI is not readiness: the maintainer may still want to read the NEWS as a reader would, hold for a downstream fix, or time the submission. Report and stop, as SKILL.md section 3 says.

## The branch during the wait

Leave it alone: once the tarball is uploaded it should stay the tree CRAN holds, and nothing needs `main` merged in early.
If the final merge conflicts, merge `main` in after section 6 has tagged, and re-run the pre-push gate on the merge commit before pushing it: a clean merge is not a tested one.
An accepted release is never trapped behind a merge: the tag and the GitHub release point at the submitted SHA, CRAN holds the tarball, and a tag keeps its commit reachable even if the branch never merges.
