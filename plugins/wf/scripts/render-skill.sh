#!/bin/sh
# Prints a templated skill's text for its shell injection:
#   render-skill.sh <skill-dir>
# or one of its references, for the step of the skill that needs it:
#   render-skill.sh <skill-dir> <reference>
# render.mjs does the work; if Node or the script cannot run, print the
# template unrendered with a note, so that the skill still loads.
dir="$1"
here=$(dirname "$0")
node "$here/render.mjs" "$@" 2>/dev/null && exit 0
if [ -n "$2" ]; then
  echo "> The skill renderer could not run; this is the reference unrendered. Follow the text inside each {% if %} only if its condition holds for this project."
  cat "$dir/$2" 2>/dev/null || echo "(the reference is missing too)"
  exit 0
fi
echo "> The skill renderer could not run; this is the template unrendered. Treat each block as its default text."
cat "$dir/template.md.njk" 2>/dev/null || echo "(the template is missing too)"
exit 0
