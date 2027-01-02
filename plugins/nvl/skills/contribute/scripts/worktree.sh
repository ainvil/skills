#!/bin/bash
# Makes a task env for a change to the skills' source repo, for an open issue.
# Usage: worktree.sh <repo> <clone> <issue> <descriptor>
# <repo> and <clone> are the values that source.sh prints. Makes the clone if
# it is absent and fetches. Then the work skill's work.py creates the env
# <issue>-<descriptor>, without a language, and adds a worktree of the clone
# to it on a new branch of that name, from the repo's default branch. The
# manifest records the clone, wherever it is. The checkout in <clone> is never
# touched. Prints `env:`, `worktree:`, `scratch:`, `branch:` and `base:`.
# Exits 1, with the reason on stderr, without an open issue, and makes nothing.
# It also exits 1 if the env or the branch exists, and leaves both alone.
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
env=""
tmpdir=""
# Until the run has printed its results, the env, its worktree and its branch
# are this run's own and hold no work, so a run that stops removes them.
undo() {
  rm -f "$err"
  [ -n "$env" ] || return
  git -C "$clone" worktree remove --force "$env/worktrees/$name" 2>/dev/null
  git -C "$clone" branch -D "$branch" >/dev/null 2>&1
  rm -rf "$env" ${tmpdir:+"$tmpdir"}
}
trap undo EXIT
trap 'exit 1' INT TERM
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

# The work skill's script, found through the real path of this script. A skill
# linked in from a clone reaches this script through a symlink.
work="$(dirname "$(realpath "$0")")/../../work/scripts/work.py"
git -C "$clone" show-ref --verify --quiet "refs/heads/$branch" &&
  die "The branch $branch exists in $clone. An earlier run or another session made it, and this run has not changed it."
# The work skill's script takes the clone's origin/HEAD as the default branch.
git -C "$clone" remote set-head origin "$default" >/dev/null ||
  die "Could not point origin/HEAD at origin/$default in $clone."
name=${repo##*/}
python3 "$work" create "$branch" >/dev/null || exit 1
env="${WORK_WORKSPACE:-$HOME/projects}/.tasks/$branch"
[ -d "$env/scratch" ] || { env=""; die "The work skill created the env $branch somewhere other than $env."; }
tmpdir=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["tmpdir"])' "$env/manifest.json")
python3 "$work" add "$branch" "$name" "$branch" --clone "$clone" >/dev/null ||
  die "Could not add a worktree of $clone to the env $branch, so the env is removed again."
result="env: $env
worktree: $env/worktrees/$name
scratch: $env/scratch
branch: $branch
base: origin/$default"
env=""
echo "$result"
