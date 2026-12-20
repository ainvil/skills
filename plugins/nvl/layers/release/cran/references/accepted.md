# After acceptance (section 6)

CRAN's verdict goes to the maintainer's mailbox, so the user reports it. When they say the package is out and ask you to check, confirm it at the source:

```sh
Rscript -e 'cat(available.packages(repos = "https://cloud.r-project.org")["'"$PKG"'", "Version"])'
```

Then run the steps in order, stopping only when the merge is next.

## Tag before merging

The order is load-bearing. From the task root, while `CRAN-SUBMISSION` is still in the env:

```sh
cd "${WORK_WORKSPACE:-$HOME/projects}/.tasks/$ID"
Rscript -e 'usethis::with_project("worktrees/'"$PKG"'", usethis::use_github_release())'
```

One call creates the `v<version>` tag on the submitted SHA and publishes a release whose body is that version's `NEWS.md` section; it pushes the branch first if anything is unpushed, and then deletes `CRAN-SUBMISSION`.

Merging first breaks it twice, both in `usethis:::get_release_data()`.
The cleanup after `/merge` removes the worktree, and the file with it.
The function then falls back to `gert::git_info()$commit`, which is the merge commit rather than the accepted one.
It also calls `challenge_non_default_branch()`, a prompt that aborts under `Rscript`.
Tagging first also makes the merge unable to lose anything.

**Verify both landed**, before the merge while the worktree still holds the release's `NEWS.md`; a repo may carry bare tags without releases, so do not trust the call:

```sh
git -C "$PKG_DIR" fetch --tags origin
git -C "$PKG_DIR" tag --list "v$NEW_VERSION"
gh release view "v$NEW_VERSION" --repo "$REPO" --json tagName,isDraft,publishedAt
```

`isDraft: true` means it was created with `publish = FALSE`: publish it.

**Put each paragraph of the body on one line.** The body is the NEWS section as wrapped, and GitHub shows every line break. `$SCRIPTS/join-lines.py` joins them (`SCRIPTS` is the plugin's scripts directory, which the release skill names):

```sh
NOTES="${WORK_WORKSPACE:-$HOME/projects}/.tasks/$ID/scratch/news-$PKG-$NEW_VERSION.md"; mkdir -p "$(dirname "$NOTES")"
gh release view "v$NEW_VERSION" --repo "$REPO" --json body --jq .body |
  python3 "$SCRIPTS/join-lines.py" - > "$NOTES"
gh release edit "v$NEW_VERSION" --repo "$REPO" --notes-file "$NOTES"
```

**Should the release fail after the tag exists, do not retag**: create the release against the tag, with the body from the matching NEWS section (joined the same way):

```sh
Rscript -e 'cat(usethis:::news_latest(readLines("'"$WT"'/NEWS.md")))' |
  python3 "$SCRIPTS/join-lines.py" - > "$NOTES"
gh release create "v$NEW_VERSION" --repo "$REPO" --verify-tag --title "$PKG $NEW_VERSION" --notes-file "$NOTES"
```

## A release-triggered site deploy may fail

A workflow on `release: published` (pre-flight `on-release` line; the standard `pkgdown.yaml` is one) runs on `refs/tags/v<version>`, and a `github-pages` environment restricted to `main`, the default when Pages builds from Actions, rejects it: build green, `deploy` red, with
`Tag "v0.1.0" is not allowed to deploy to github-pages due to environment protection rules`.
Nothing is lost, since the merge pushes `main`, whose deploy publishes the same content. Read the annotations to be sure that is the cause:

```sh
SHA=$(git -C "$PKG_DIR" rev-list -n1 "v$NEW_VERSION")
gh api "repos/$REPO/commits/$SHA/check-runs" --jq '.check_runs[]|select(.name=="deploy")|.id' |
  xargs -I{} gh api "repos/$REPO/check-runs/{}/annotations" --jq '.[].message'
```

The fixes are repo configuration, not part of the release: drop `release: published` from the workflow, or allow a `v*` tag pattern on the environment.

## The next patch, on the prep PR

With the tag verified the branch has done its job as the submitted tree. Move it to the next patch and open a development section, so `main` lands there when the PR merges. Use `desc`, not `use_version()`, which would title the new section by number:

```r
usethis::with_project("worktrees/<pkg>", {
  desc::desc_bump_version("patch")                      # 0.1.0 -> 0.1.1
  usethis:::use_news_heading("(development version)")
})
```

The number is where the next release starts from, not a promise: section 3 ships it as a patch or bumps past it.
The heading stays unnumbered because `(development version)` is the only form `use_news_heading()` renames; under a numbered one a later `use_version("minor")` stacks an empty `# <pkg> 0.2.0` and strands every bullet under a version that never ships.

**Not `.9000`**, though upstream's checklist ends with `use_dev_version()`. Every commit between releases would share the `.9000` number as they share the next patch, so neither pins a build (`RemoteSha`, which pak and remotes record, does), and the unreleased flag lives on the NEWS heading, where a reader looks.
The one tool that reads the suffix is pkgdown under `development: mode: auto` (pre-flight `pkgdown-dev` line), which splits the site into release and dev copies on it. A package that turns that mode on keeps `.9000`, with `usethis::use_dev_version()` in place of the two calls above; one that does not has no reason to.

**The bump goes on the prep PR**, not a PR of its own: the tag has freed the branch and keeps the accepted commit marked. `/commit` it in the prep worktree, push, and add a line for it to the PR summary. Never `push = TRUE` from the main checkout, which pushes at a protected `main`.
`desc_bump_version()` and `use_news_heading()` only write files; check `git status`.

## Merge, when asked

Once CI is green on the bump, report that the tag exists and the bump is in.
Only the user decides whether to merge, so end the report with one question, "Merge #<PR>?", and stop.
Once CRAN accepts the package, the PR may merge, but only the user can ask for the merge.
If the user answers yes, or asks in words to merge, run `/merge <PR>`.
That `/merge` is one of this release's steps, so it ends without cleaning the env: the env is cleaned below.

The issue closes on the merge through the `Fixes #<n>` trailer, so the boxes after it are ticked in a closed issue, which is correct. Add the CRAN URL and the released version as a comment rather than reopening it.

## Clean the env

The `/merge` skill does not touch the env, so its worktree and branch are still there.
Once the merge has landed, run `/work clean "$ID"`.
It is the last step of the sequence, and both `/release` and the acceptance authorise it.
Let its own check stop you if the worktree still holds uncommitted or unpushed work.
Naming the command as a next step, or asking about it, does not finish the job; running it does.

## The landing page, a few days later

**Read "Additional issues", not only the flavour table.** CRAN's sanitizer, valgrind and compiler-sweep runs report underneath it, finish a day or so after publication, and are what CRAN writes to the maintainer about; a package can show OK on every row while one of them holds a finding.

```sh
curl -sL "https://cran.r-project.org/web/checks/check_results_$PKG.html" |
  sed -n '/Additional issues/,$p' | grep -oE 'href="https?://[^"]*"'
```

Empty output means none. Scope it to that section as above: matching flavour words such as `clang` catches every regular row too.
Follow each link to its `00check.log` and read the status line: a sanitizer that only fails to *install* (a new compiler's warning, with tests, examples and vignettes passing under instrumentation) is a different problem from a runtime memory error. The fix is a patch release either way.
