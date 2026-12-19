#!/bin/bash
# Installs every plugin of the marketplace from this checkout into a throwaway
# HOME, as `claude plugin install` does, then runs what Claude Code runs on the
# installed copy: each skill's `!` injection and each SessionStart hook.
# Usage: tools/install-check.sh
# Fails on an injection that exits non-zero, prints nothing or prints a note
# that something did not work: the renderer's leading `> ` note, a line in
# parentheses that says something is missing, or `repo: unknown`. Fails on a
# hook that exits non-zero or says that its rules did not render.
set -u
repo=$(cd "$(dirname "$0")/.." && pwd -P)
home=$(mktemp -d)
trap 'rm -rf "$home"' EXIT
# The renderer takes the nearest settings directory at or above its working
# directory.
# An empty one here ends its search, so a workspace above the temp directory
# does not change the defaults.
mkdir -p "$home/.claude/skill-config"
export HOME="$home"
status=0
fail() { echo "FAIL $*"; status=1; }

claude plugin marketplace add "$repo" >/dev/null || { echo "FAIL marketplace add"; exit 1; }
mkt=$(node -p 'require(process.argv[1]).name' "$repo/.claude-plugin/marketplace.json")
for p in $(node -p 'require(process.argv[1]).plugins.map(p => p.name).join(" ")' "$repo/.claude-plugin/marketplace.json"); do
  claude plugin install "$p@$mkt" >/dev/null || fail "install $p@$mkt"
done

for root in "$HOME"/.claude/plugins/cache/"$mkt"/*/*/; do
  root=${root%/}
  plugin=$(basename "$(dirname "$root")")

  for skill in "$root"/skills/*/; do
    skill=${skill%/}
    name="$plugin:$(basename "$skill")"
    sed -n 's/^!`\(.*\)`$/\1/p' "$skill/SKILL.md" | while IFS= read -r cmd; do
      out=$(cd "$home" && CLAUDE_SKILL_DIR="$skill" bash -c "$cmd" 2>&1) || { echo "FAIL $name: exited $?: $cmd"; continue; }
      if [ -z "$out" ]; then
        echo "FAIL $name: printed nothing: $cmd"
      elif printf '%s\n' "$out" | head -1 | grep -q '^> ' ||
           printf '%s\n' "$out" | grep -qE '^\((.* )?missing\)$|^repo: unknown$'; then
        echo "FAIL $name: $(printf '%s\n' "$out" | grep -m1 -E '^> |missing\)$|^repo: unknown$')"
      else
        echo "ok   $name"
      fi
    done
  done

  [ -f "$root/hooks/hooks.json" ] || continue
  node -e '
    const h = require(process.argv[1]).hooks.SessionStart || [];
    for (const m of h) for (const k of m.hooks) console.log(k.command);
  ' "$root/hooks/hooks.json" | while IFS= read -r cmd; do
    out=$(cd "$home" && echo '{"hook_event_name":"SessionStart","source":"startup"}' |
      CLAUDE_PLUGIN_ROOT="$root" bash -c "$cmd" 2>&1) || { echo "FAIL $plugin hook: exited $?: $cmd"; continue; }
    if printf '%s' "$out" | grep -q 'did not render'; then
      echo "FAIL $plugin hook: $cmd: rules did not render"
    fi
  done
  echo "ok   $plugin hooks"
done | tee "$home/log"

grep -q '^FAIL' "$home/log" && status=1
exit $status
