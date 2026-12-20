# The fork path: no push access

For a repo you can only read, such as an upstream project you contribute to, the branch lives on your fork.
`/merge` does not apply to the PR: a maintainer of the repo lands it.

Create the fork once; it persists across tasks.

```sh
ME=$(gh api user --jq .login)
REPO=$(gh repo view --json name --jq .name)
UPSTREAM=$(gh repo view --json nameWithOwner --jq .nameWithOwner)

git remote get-url fork >/dev/null 2>&1 || {
  gh repo fork --remote=false                 # creates $ME/$REPO, adds no remote
  git remote add fork "https://github.com/$ME/$REPO.git"
}
```

Keep `origin` pointed at upstream, so that `git pull --ff-only` still tracks the real default branch.
Only the push target and the PR's head change:

```sh
git push -u fork <branch>
gh pr create $DRAFT --repo "$UPSTREAM" --head "$ME:<branch>" --base "$BASE" ...
```

Two things behave differently on a fork PR, both expected:

- CI gets a read-only token and no secrets, so jobs that need them skip or fail; say which in the report rather than chasing them.
- Workflows of a first-time contributor may wait for a maintainer's approval before they run.

When CI is green, report it and stop: say that a maintainer merges it, rather than waiting on a merge you cannot perform.
