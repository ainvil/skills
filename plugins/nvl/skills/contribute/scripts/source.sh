#!/bin/bash
# Names the repo that this skill's plugin was installed from, and the clone
# that the skill works in.
# Usage: source.sh <skill-dir>
# Prints `repo: <owner/name or url>` and, when the repo is known,
# `clone: <path> (present|absent)`; otherwise only `repo: unknown`. A skill linked in from a clone, or a
# marketplace added from a folder, works in that folder. Any other install
# works in the clone that the profile's contribute.clone names, by default
# ~/.cache/claude-skills/<repo>, which the skill makes on first use and keeps.
# Claude Code's copies under ~/.claude are installs, never clones to edit.
dir=$(cd "$1" 2>/dev/null && pwd -P) || { echo "repo: unknown"; exit 0; }
# Resolve symlinks in HOME too, as pwd -P did for the skill, so the paths compare.
home=$(cd "$HOME" && pwd -P)
plugins="$home/.claude/plugins"

norm() {
  # Reduces a GitHub URL, SSH or HTTPS, to owner/name; any other URL only loses
  # a trailing .git or slash.
  printf '%s\n' "$1" | sed -E 's#^(git@github\.com:|ssh://git@github\.com/|https?://github\.com/)##; s#\.git$##; s#/$##'
}
remote() {
  git -C "$1" remote get-url upstream 2>/dev/null || git -C "$1" remote get-url origin 2>/dev/null
}

repo=""
clone=""
top=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)
case "$dir" in
  "$home/.claude/"*) top="" ;;
esac
if [ -n "$top" ] && [ -f "$top/.claude-plugin/marketplace.json" ]; then
  # Linked into .claude/skills from a clone: that clone is the source.
  clone="$top"
  repo=$(remote "$top")
else
  # A marketplace install: ~/.claude/plugins/cache/<marketplace>/<plugin>/...
  mkt=$(printf '%s\n' "$dir" | sed -nE "s#^$plugins/cache/([^/]+)/.*#\1#p")
  if [ -n "$mkt" ] && [ -f "$plugins/known_marketplaces.json" ]; then
    src=$(node -e '
      const s = (require(process.argv[1])[process.argv[2]] || {}).source || {};
      console.log(s.repo || s.url || "");
      console.log(s.path || "");
    ' "$plugins/known_marketplaces.json" "$mkt" 2>/dev/null)
    repo=$(printf '%s\n' "$src" | sed -n 1p)
    path=$(printf '%s\n' "$src" | sed -n 2p)
    if [ -n "$path" ] && git -C "$path" rev-parse --git-dir >/dev/null 2>&1; then
      # Added from a folder: that folder is the clone.
      clone="$path"
      [ -n "$repo" ] || repo=$(remote "$path")
    fi
    if [ -z "$repo" ] && [ -d "$plugins/marketplaces/$mkt" ]; then
      repo=$(git -C "$plugins/marketplaces/$mkt" remote get-url origin 2>/dev/null)
    fi
  fi
fi
[ -n "$repo" ] && repo=$(norm "$repo")
echo "repo: ${repo:-unknown}"
[ -n "$repo" ] || exit 0

if [ -z "$clone" ]; then
  # The profile's contribute.clone, with its default from the schema.
  problems=$(mktemp)
  clone=$(node "$dir/../../scripts/render.mjs" --value contribute.clone 2>"$problems")
  # A profile problem, such as a value of the wrong type, goes to the user.
  sed 's/^/note: /' "$problems"; rm -f "$problems"
  [ -n "$clone" ] || clone="$home/.cache/claude-skills/<repo>"
  name=$(printf '%s\n' "$repo" | sed -E 's#^[a-z]+://##; s#[^A-Za-z0-9._-]+#-#g')
  clone=${clone//<repo>/$name}
fi
if [ -e "$clone/.git" ]; then state=present; else state=absent; fi
echo "clone: $clone ($state)"
exit 0
