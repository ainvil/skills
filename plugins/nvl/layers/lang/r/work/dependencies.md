# Dependencies at an unmerged branch

Run everything here from the task root, so `.libPaths()[[1L]]` is the task library and installs never reach the shared baseline.

## Installing a dependency you are not editing

```r
pak::pkg_install("<owner>/<pkg>@<branch>", dependencies = FALSE)
# devtools/remotes::install_github() take the same "owner/repo@ref" spelling.
```

Pass **`dependencies = FALSE`** on purpose: a branch's `DESCRIPTION` can carry a `Remotes:` field, and full resolution follows those refs and **overwrites** other packages already built into the task library, including the very package this task is developing.
Install just the target.
If it needs a transitive dependency the baseline holds too old (a `>= x.y.z.9000` dev pin), install *that* one the same way, then retry.
Each install replaces a baseline symlink with a real build; the baseline stays untouched.

Install a branch not pushed yet from the package's main checkout instead.
Every worktree of a package shares its branches, so the main checkout exports the branch's last commit without touching the env it lives in:

```sh
rm -rf scratch/deps/<pkg> && mkdir -p scratch/deps
git -C "${WORK_WORKSPACE:-$HOME/projects}/<pkg>" archive --prefix=<pkg>/ <branch> | tar -x -C scratch/deps
R CMD INSTALL --no-multiarch --library=library scratch/deps/<pkg>
```

Install again when that branch moves, and from the default branch once it has merged.

Do **not** stand up a worktree (or `work add`) to install a dependency from a ref: worktrees are for reading or editing another branch's *source*.

Testing against the branch needs nothing more: `testthat::test_local("worktrees/<pkg>")` from the task root.
`DESCRIPTION` decides only what CI and a fresh install resolve; pinning there is a separate decision.

## Pinning: making a downstream resolve against the branch

If CI, a deploy or a revdep must build a downstream package against the unmerged branch, the downstream `DESCRIPTION` pins it in `Remotes:`.
By default this is routine, e.g. to build or deploy a downstream app, or run a revdep, against the upstream branch before its PR lands; the pin comes out once the upstream change has landed (see the cleanup below).
The settings can name a stricter policy.
A pin reaches further than it looks:

- **A `Remotes:` entry** makes pak take the dependency from GitHub even when the CRAN release meets the version floor, so CI stops testing what users get.
- **A floor above the latest CRAN release** (`>= x.y.z.9000`) cannot be met by `install.packages()`, and blocks a CRAN release until the dependency releases.
  A CRAN release cannot carry a pin, so `/release` drops it, or waits for the dependency, before each submission.
- `Remotes:` is read only from the package being installed, not from its dependencies, so installing a further downstream package pulls the CRAN release and can fail on the floor; install the pinned dependency explicitly first.

## When pak reports a "dependency conflict"

A conflict does **not** mean "wait for the upstream PR to merge".
That conclusion is almost always wrong; the fixes below are routine.

**Spec strings must be byte-identical.**
The `pkgdepends` solver keys on the ref *string*, not the resolved SHA, so `<owner>/<pkg>@main` and `<owner>/<pkg>`, or `<pkg>@<branch>` and `<pkg>#<pr>`, are different specs and conflict even when they point at the same commit.
Pick one spelling and use it everywhere.

**Intermediate packages with bare remotes.**
In a stack, every intermediate package that declares a **bare** `Remotes:` entry for the upstream (`<owner>/<upstream>`) resolves it to the upstream's default-branch HEAD.
With the upstream also pinned at `@<branch>` downstream, pak is asked for one package at two refs and fails with `Could not solve package dependencies: … dependency conflict`; pkgdepends has no precedence between two refs for the same package.
The higher in the stack the downstream sits, the more intermediates it hard-depends on, and the more need pinning.

The fix:

1. On each intermediate whose `Remotes:` names the upstream bare and that is in the downstream's hard-dependency tree, create a **throwaway branch** that repins that remote to the same upstream ref, and push it.
   No PR is needed.
2. Pin those throwaway branches alongside the upstream branch in the downstream `Remotes:`.
   Every reference to the upstream now resolves to one ref.
3. Find the intermediates empirically: resolve, see which packages pull the upstream at a competing ref, pin those, repeat until clean.
4. When the downstream rebases onto a moved default branch, re-sync the throwaway branches with it, and reinstall stale task-library builds.
5. **Clean up** once the upstream lands: drop the downstream pins and delete the throwaway branches.
   The bare remotes then resolve to the default branch, which now carries the change.

**A GitHub ref can resolve to a local checkout.**
With `deps::<workspace>/<pkg>` in the same resolution, `<owner>/<pkg>` resolves to that checkout rather than GitHub, silently, while the plain CRAN ref `<pkg>` does not.
Keep local `deps::` installs in a pak call of their own.

**Verify with `pak::lockfile_create("deps::.")`**, the path CI and deploys use.
The pkgdepends proposal `$solve()` uses different defaults and can pass spuriously.
