# Checking a change to the UI

Follow this for a change that a user of the app would notice.

1. Run the base and the head, and exercise the changed feature in a browser.
   Run them as `ui_check` in the project's `.claude/skill-config/project.yml` says.
   If the project does not set it, use the project's `serve` skill, or its dev server if it has no such skill.
2. Verify the golden path, then look for regressions in adjacent areas that the diff does not touch.
3. Show the user every change that a user of the app would notice, before you ask for any call on it: nobody can judge a UI from a description.
   - If a static view shows the difference, show screenshots of the base and the head side by side.
   - If the user has to try the change, as with a new page or a changed flow, serve both live and give the URL of each, as the `local-servers` rule says.
4. Say what neither shows, such as a flash on load, and measure that instead.
