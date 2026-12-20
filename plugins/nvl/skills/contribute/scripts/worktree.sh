#!/bin/bash
# Adds a worktree for a change to the skills' source repo, for an open issue.
# Usage: worktree.sh <repo> <clone> <issue> <descriptor>
# <repo> and <clone> are the values that source.sh prints. Makes the clone if
# it is absent, fetches, and adds <clone>.worktrees/<issue>-<descriptor> on a
# new branch of that name, from the repo's default branch. The checkout in
# <clone> is never touched. Prints `worktree: <path>`, `branch: <name>` and
# `base: origin/<default branch>`.
# Exits 1, with the reason on stderr, without an open issue, and makes nothing.
# It also exits 1 if the branch or the worktree exists, and leaves both alone.
die() { printf '%s\n' "$*" >&2; exit 1; }

usage="Usage: worktree.sh <repo> <clone> <issue> <descriptor>"
[ $# -eq 4 ] || die "$usage"
repo=$1
clone=$2
issue=${3#\#}
branch="$issue-$4"
[[ $issue =~ ^[1-9][0-9]*$ ]] || die "'$3' is not an issue number. $usage"
[[ $4 =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] && git check-ref-format --branch "$branch" >/dev/null 2>&1 ||
  die "'$4' cannot be part of a branch name: use words joined by hyphens."

err=$(mktemp)
trap 'rm -f "$err"' EXIT
if ! found=$(gh issue view "$issue" --repo "$repo" --json state,url --jq '.state + " " + .url' 2>"$err"); then
  why=$(cat "$err")
  case "$why" in
    *"Could not resolve to an issue"*) die "$repo has no issue #$issue. File the issue first." ;;
  esac
  die "gh could not read issue #$issue of $repo, so it is not known whether it is open: $why"
fi
case "$found" in
  */pull/*) die "#$issue of $repo is a pull request, not an issue." ;;
  "OPEN "*) ;;
  *) die "Issue #$issue of $repo is closed. The change needs an open issue." ;;
esac
default=$(gh repo view "$repo" --json defaultBranchRef --jq .defaultBranchRef.name) ||
  die "gh could not read the default branch of $repo."

if [ ! -e "$clone/.git" ]; then
  gh repo clone "$repo" "$clone" -- --quiet || die "Could not clone $repo to $clone."
fi
# Without this check, git would go on in a repo that encloses a broken clone.
git rev-parse --resolve-git-dir "$clone/.git" >/dev/null 2>&1 ||
  die "$clone is not a working clone. An earlier run may have stopped while it cloned."

git -C "$clone" fetch --quiet origin || die "Could not fetch origin in $clone."
git -C "$clone" rev-parse --verify --quiet "refs/remotes/origin/$default" >/dev/null ||
  die "$clone has no origin/$default after a fetch. An earlier run may have stopped while it cloned."
worktree="$clone.worktrees/$branch"
git -C "$clone" worktree add --quiet --no-track -b "$branch" "$worktree" "origin/$default" ||
  die "Could not add the worktree $worktree on a new branch $branch. If the branch or the worktree exists, an earlier run or another session made it, and this run has not changed it."
echo "worktree: $worktree"
echo "branch: $branch"
echo "base: origin/$default"
