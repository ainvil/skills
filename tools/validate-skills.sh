#!/bin/sh
# Runs skill-validator (https://github.com/skillland-io/skill-validator) on the
# skills that `node tools/check-templates.mjs --out <dir>` wrote, one variant
# at a time, since the validator also compares the names of the skills that it
# checks together. Fails on an error, such as a description that claude.ai
# rejects. The validator cannot turn a rule off, and it notes every use of a
# Claude-only feature, which the skills use on purpose. So this script leaves
# out the warnings and notes.
# Usage: tools/validate-skills.sh <dir>
[ -d "$1" ] || { echo "usage: $0 <dir>" >&2; exit 2; }
status=0
for variant in "$1"/*/; do
  # Without the summary file, the validator does not write its notes there.
  out=$(env -u GITHUB_STEP_SUMMARY npx -y -p @skillland/validator@0.11.2 skillland check "$variant" --format github) || status=1
  printf '%s\n' "$out" | grep -vE '^::(notice|warning) '
done
exit $status
