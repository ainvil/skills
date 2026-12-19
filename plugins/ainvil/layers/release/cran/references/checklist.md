# Tracking issue body

Keep a conditional block only when its condition holds, as `use_release_issue()` does, and replace `<pkg>` and `<version>`.
The case audit reads the items too, so each opens on a capitalised word.

```markdown
## Prepare for release

First release only:

- [ ] Start a NEWS file with `usethis::use_news_md()` (no `NEWS.md` yet)
- [ ] Start `cran-comments.md` with `usethis::use_cran_comments()`
- [ ] Update the install instructions in README to the aspirational CRAN form
- [ ] Proofread `Title:` and `Description:`
- [ ] Check that every exported function has `@return` and `@examples`
- [ ] Check that `Authors@R:` names a copyright holder (`cph`)
- [ ] Check the [licensing of bundled files](https://r-pkgs.org/license.html#sec-code-you-bundle)
- [ ] Review <https://github.com/DavisVaughan/extrachecks>

Archived package only:

- [ ] Proofread `Title:` and `Description:`
- [ ] Check that every exported function has `@return` and `@examples`
- [ ] Check that `Authors@R:` names a copyright holder (`cph`)
- [ ] Check the [licensing of bundled files](https://r-pkgs.org/license.html#sec-code-you-bundle)
- [ ] Review <https://github.com/DavisVaughan/extrachecks>
- [ ] Answer the archival in `cran-comments.md`: the reason CRAN gave, and what has changed since
- [ ] Read the last check results, in the archive the package page links to

Every release:

- [ ] Set the version and the NEWS heading, first, on the clean branch
- [ ] Close the `v<version>` milestone, if one is open
- [ ] Check [current CRAN results](https://cran.r-project.org/web/checks/check_results_<pkg>.html) (if on CRAN)
- [ ] Drop `Remotes:` and raise floors to CRAN releases (if gate 2 flagged any)
- [ ] Ignore `.git` and `CRAN-SUBMISSION` for the work-env build
- [ ] Audit and compact `NEWS.md`
- [ ] Update `cran-comments.md`
- [ ] Run `devtools::check(remote = TRUE, manual = TRUE, run_dont_test = TRUE)`
- [ ] Check reverse dependencies
- [ ] Push the branch and open the prep PR
- [ ] Label the prep PR `release`
- [ ] Submit to win-builder with `devtools::check_win_devel()` once CI is green (once)

Only where no workflow runs a release gate:

- [ ] Run `devtools::release_checks()` and `devtools::check_doc_fields()`
- [ ] Run `devtools::spell_check()` and `urlchecker::url_check()`
- [ ] Re-knit with `devtools::build_readme()` and confirm `README.md` did not drift (if there is a `README.Rmd`)

## Submit

- [ ] Upload the tarball
- [ ] Approve the confirmation email
- [ ] Mark the prep PR ready

## Wait for CRAN

- [ ] Accepted :tada:

## After acceptance

- [ ] Tag and release with `usethis::use_github_release()`, from the work env
- [ ] Commit the next patch under a `(development version)` heading to the prep PR, now that it is tagged
- [ ] Merge the prep PR with `/merge`, once the user asks for it
- [ ] Confirm the CRAN landing page, flavours and additional issues both, a few days later
- [ ] Clean the prep env with `/work clean`
```

If a release gate runs in CI (see [checks.md](checks.md)), its checks do not need a box: what is left in the boxes is what no job can settle, prose, judgement and verdicts in the maintainer's mailbox.
A tick there means a person decided something; do not re-tick what CI already asserts.
