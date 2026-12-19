# Release checks (section 3)

## Who runs the mechanical checks

The pre-flight report's `release-gate` line names the workflows that call a release gate; the settings may name the gate and how it reports.

**If a workflow runs one**, it runs on every push once the `release` label is on, and its checks do not need a box of their own.
Read them off what the gate reports for the head commit (a sticky PR comment is rewritten each push; check that the commit it names is the PR head before ticking anything off it).
Do not re-run them locally as a matter of course: a local pass is a claim about the tree you had, the gate's is a claim about the commit. Reach for a local call when a row goes red and you want a faster loop than a push.
Nothing requires a label-gated job: without the label it does not run or say anything, so a green PR without the gate's report has not been through the gate.

**If none does**, run the set locally from the task root and tick it on the output (the "Only where no workflow runs a release gate" items).

Either way, the gate covers what the deprecated `devtools::release()` ran beyond `use_release_issue()`. Avoid that wrapper: it bundles checks with an interactive submission, which this skill splits.

- **`devtools::release_checks()`** runs five: the version has exactly three components; no dependency is pinned to a development version (`Suggests` included); vignette titles are not placeholders; `NEWS.md` is not build-ignored and no stale `inst/NEWS.Rd` remains; there is no `Remotes` field. A four-component version resolves once `use_version()` bumps; a development pin does not, and is usually what gate 2 already flagged.
- **The version row checks the shape only.** A number CRAN already has passes it; only the `--as-cran` notes catch that, as "Insufficient package version". Section 0's reading of `last` settles the number.
- **`devtools::check_doc_fields()`: every Rd needs a `\value` section.** CRAN's incoming checks reject on a missing one routinely; upstream asks it only for a first release, and it applies to every release.
- **`spell_check()`** (needs the spelling package in the task library). See whether the package has a spelling test of its own (`spelling` line); add genuine technical terms to `inst/WORDLIST` rather than rewording prose.
- **`urlchecker::url_check()`**, and README drift from `devtools::build_readme()` if there is a `README.Rmd`.
- `devtools:::git_checks()` reports the branch and refuses a dirty tree; the work env already gives you that, so it is confirmation rather than a gate.

A package can carry its own release questions: `release_questions()` (devtools) or `release_bullets()` (usethis) defined in the package are appended to the checklist. It is the right home for a package-specific step that would otherwise live in someone's head.

## Spelling and `Language`

CRAN runs `aspell` over `DESCRIPTION` with its own dictionary and ignores `inst/WORDLIST`, so a word clean locally can still come back as "Possibly misspelled words in DESCRIPTION".
Answer that in `cran-comments.md` only for a genuinely coined word; an ordinary word the checker does not know needs no defence.

**Declare `Language: en-US`, never `en-GB`.** The field picks the dictionary for both CRAN and `spell_check()`. A package whose prose spells the British way keeps its prose and puts those words in `inst/WORDLIST`; Americanising is the author's call, not a release step. A package without the field is already read as en-US, so adding it settles the question without changing the answer.

## `devtools::check()`

`devtools::check(remote = TRUE, manual = TRUE, run_dont_test = TRUE)`, from the task root. Read the build-environment traps in [prepare.md](prepare.md#traps-of-the-build-environment) first.

## Win-builder

The service is run for the community by R Core, and every upload costs it a full build. **One upload per release candidate**, with `devtools::check_win_devel()`, once the local checks and CI on the PR have passed; a second result in the maintainer's inbox for the same tree is waste.

- **Silence is success.** Under `Rscript` the call skips its email prompt, and with `quiet = TRUE` prints nothing and exits 0 when the upload works; without `quiet`, its last line names the address the results go to. Re-running it "to see the output" submits the tarball twice. Confirm the upload from the queue instead:

  ```sh
  curl -sS --list-only ftp://win-builder.r-project.org/R-devel/ | grep "^$PKG"
  ```

- **An FTP 550 means wait, not retry**: a file of the same name is still queued.
- **A changed package justifies a resubmission; wanting to re-read a result does not**: the log stays at its URL. `cran-comments.md` is build-ignored, so editing it never changes the tarball.
- If nothing local or in CI builds the PDF manual, the win-builder result is its first build before CRAN's.

## Extended platform checks

Whether they matter is a property of the package (`compiled` line), so read it rather than recall it.

**No compiled code**: the flavours R-hub exists for (sanitizers, valgrind, rchk, compiler sweeps) are inert against pure R; the package's CI matrix plus win-builder devel cover what it can fail on. Skip them and say why.

**Compiled code, including a bundled C or C++ library**: they stop being optional, since CRAN runs those flavours and rejects on them. This applies to the package that owns the code, not to a pure-R package whose dependency has a `src/`.

Choose flavours by property of the package: compiled code earns `clang-asan`, `gcc-asan`, `clang-ubsan` and `valgrind`; direct R C API use earns `rchk`; numeric sensitivity, BLAS or endianness earn `nold`, `atlas`, `mkl` or `s390x` if you judge they apply.
You do not need the rhub package: R-hub publishes one container per flavour, usable in an ordinary job, and `R CMD check` runs inside it (`--use-valgrind` for valgrind):

```yaml
container:
  image: ghcr.io/r-hub/containers/clang-asan:latest   # one image per flavour: containers/<name>
```

`rhub::rhub_setup()` instead writes a second, dispatch-driven CI mechanism into the repo.
If the settings name CI that runs these flavours, read its results on the prep PR; if nothing does, a package that gained compiled code needs a job before the release, as a change of its own.

**A check without `Suggests` applies to pure-R packages too**: unguarded use of a suggested package is a routine CRAN rejection. See whether the package's CI runs one and read its result on the prep PR.
