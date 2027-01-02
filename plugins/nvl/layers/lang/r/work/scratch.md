# The env's TMPDIR

## How it works

The R layer's env hook is `env.R`, and `work create` runs it. The hook writes the env's `TMPDIR` to the env's `.Renviron`.
R reads `.Renviron` from its working directory before it creates the session tempdir.
So R started from the task root keeps its tempdir in the env's `TMPDIR`.
Its child processes do the same: callr and pak subprocesses, and chromote's Chromium with its profile.
These temp files run to ~130M per session and survive a session that is killed rather than quit.
When they were left loose in `/tmp`, they filled the disk.

The task's `.Renviron` and `.Rprofile` shadow the user's, so the task `.Rprofile` loads `~/.Renviron` (API keys) and `~/.Rprofile` (package repos, `GITHUB_PAT`) back, after it has put the task library first: whatever `~/.Rprofile` loads must come from the task library, or the baseline version of a package under work gets in first.

## Retrofitting an older env

An env created before `.Renviron` existed lacks it, and its `.Rprofile` loads neither user file.
From the task root:

```bash
link=$(mktemp -u /tmp/tk-XXXXXXXX) && ln -s "$PWD/scratch" "$link"
printf 'TMPDIR=%s\n' "$link" > .Renviron
echo 'if (file.exists("~/.Renviron")) readRenviron("~/.Renviron")' >> .Rprofile
echo 'if (file.exists("~/.Rprofile")) source("~/.Rprofile")' >> .Rprofile
```

An env whose `.Renviron` sets `TMPDIR` to `scratch/` itself has a path that is too long for Chromium's lock socket, so its e2e tests fail on a Chromium that never starts.
The first two lines fix it.
