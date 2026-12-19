#!/bin/sh
# Runs skill-validator (https://github.com/skillland-io/skill-validator) on the
# skills that `node tools/check-templates.mjs --out <dir>` wrote, one variant
# at a time, since the validator also compares the names of the skills that it
# checks together. Prints one line per finding, and fails on an error or a
# warning. The validator itself fails only on an error. A note does not fail:
# most notes are about Claude-only features, which the skills use on purpose.
# Usage: tools/validate-skills.sh <dir>
[ -d "$1" ] || { echo "usage: $0 <dir>" >&2; exit 2; }
status=0
for variant in "$1"/*/; do
  out=$(npx -y -p @skillland/validator@0.11.2 skillland check "$variant" --json) || status=1
  printf '%s\n' "$out" | jq -r '
    (.[] | .path as $path | .report.findings[] |
      "\(.severity) \($path)\(if .line then ":\(.line)" else "" end) \(.ruleId): \(.message). \(.fix)"),
    "\(length) skills, errors and warnings: \([.[].report.findings[] | select(.severity != "info")] | length)"' || status=1
  printf '%s\n' "$out" | jq -e 'all(.[].report.findings[]; .severity == "info")' >/dev/null || status=1
done
exit $status
