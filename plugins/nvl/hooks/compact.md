Keep these in the summary, verbatim where they are names, numbers or paths, since the work cannot go on without them:

- The task env this session created or was allowed to adopt: its id and path, each worktree in it with its repo and branch, and the base each branch was built on. Say that every other env belongs to another session.
- Each issue and pull request the session works on, and each pull request that it opened, as owner/repo#number, with its state: draft, CI running, CI red, waiting for review, merged.
- Each background process the session started (a CI watcher, a server, a workflow run): what it is, its PID or run id, and what its completion means. Say too that a watcher's notice with `status: stopped` means the outcome it watched is unknown. Re-read the outcome from GitHub and arm a fresh watcher before reporting anything.
- Each question put to the user that is not answered yet, in the words it was asked, and each decision the user made, in their words.
- What the user explicitly asked for and what they explicitly ruled out, so that no step beyond the request comes back as a plan.
