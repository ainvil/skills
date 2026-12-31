#!/usr/bin/env python3
"""Find and push the roadmaps and specs on a repo's GitHub wiki.

Usage: planning-wiki.py list <owner/repo> [<clone>]
       planning-wiki.py push <clone> <file> <message>

A roadmap is the page Roadmap.md, or Roadmap-<project>.md, and a spec is Spec-<name>.md.
Near its top, each has a status line, which starts with "Status:" and names a state: open, done or dropped.

The command list first prints the state of the wiki, as "wiki: pages":

- With "off", the repo has its wiki turned off.
- With "empty", the wiki has no page yet, so GitHub has not made its git repo.
- With "pages", the wiki has pages.

Then it prints a line for each roadmap and spec, with tabs between the fields:
its kind, the word after "Status:" (or "none"), its file and its URL.
With <clone>, it clones the wiki there, or updates the clone that is there.

The command push commits one file, takes in what others pushed, and pushes.
It prints the page's URL.

Both exit with status 1 when git or gh fails, and with 2 on wrong arguments.
A failure never means that the wiki is off or empty.
"""

import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

KIND = re.compile(r"^(roadmap)(?:-.+)?\.md$|^(spec)-.+\.md$", re.I)
STATUS = re.compile(r"^Status: (\w+)", re.M)
HEAD = 10  # the lines at the top of a page that may hold its status line
ENV = {**os.environ, "LC_ALL": "C", "GIT_TERMINAL_PROMPT": "0"}


def run(*args):
    return subprocess.run(args, capture_output=True, text=True, env=ENV)


def must(*args):
    out = run(*args)
    if out.returncode:
        sys.exit(f"{' '.join(args)}: {(out.stderr or out.stdout).strip()}")
    return out.stdout.strip()


def kind(path):
    m = KIND.match(path.name)
    return (m[1] or m[2]).lower() if m else None


def status(path):
    head = path.read_text(encoding="utf-8").splitlines()[:HEAD]
    m = STATUS.search("\n".join(head))
    return m[1].lower() if m else "none"


def url(repo, path):
    return f"https://github.com/{repo}/wiki/{path.stem}"


def state(repo):
    """The state of the wiki: off, empty or pages."""
    if not json.loads(must("gh", "api", f"repos/{repo}"))["has_wiki"]:
        return "off"
    out = run("git", "ls-remote", f"https://github.com/{repo}.wiki.git", "HEAD")
    if not out.returncode:
        return "pages"
    if "not found" not in out.stderr.lower():
        sys.exit(f"git ls-remote {repo}.wiki: {out.stderr.strip()}")
    # GitHub also says "not found" to a git without access, so check that this git can read the repo itself.
    must("git", "ls-remote", f"https://github.com/{repo}.git", "HEAD")
    return "empty"


def update(repo, clone):
    if (clone / ".git").exists():
        must("git", "-C", str(clone), "pull", "-q", "--rebase")
    else:
        must("git", "clone", "-q", f"https://github.com/{repo}.wiki.git", str(clone))


def list_pages(repo, clone):
    found = state(repo)
    print(f"wiki: {found}")
    if found != "pages":
        return
    update(repo, clone)
    for path in sorted(clone.rglob("*.md")):
        if kind(path):
            print(kind(path), status(path), path.relative_to(clone), url(repo, path), sep="\t")


def push(clone, name, message):
    path = clone / name
    if not kind(path):
        sys.exit(f"{name} is neither Roadmap.md, Roadmap-<project>.md nor Spec-<name>.md")
    if status(path) == "none":
        sys.exit(f"{name} has no status line in its first {HEAD} lines, as \"Status: open.\"")
    git = ("git", "-C", str(clone))
    must(*git, "add", "--", name)
    if run(*git, "diff", "--cached", "--quiet").returncode:
        must(*git, "commit", "-q", "-m", message)
    must(*git, "pull", "-q", "--rebase")
    must(*git, "push", "-q")
    origin = must(*git, "config", "remote.origin.url")
    print(url(re.sub(r"^.*github\.com[:/]|\.wiki\.git$", "", origin), path))


def main(argv):
    if len(argv) in (3, 4) and argv[1] == "list" and argv[2].count("/") == 1:
        if len(argv) == 4:
            list_pages(argv[2], Path(argv[3]))
        else:
            with tempfile.TemporaryDirectory() as tmp:
                list_pages(argv[2], Path(tmp, "wiki"))
    elif len(argv) == 5 and argv[1] == "push":
        push(Path(argv[2]), argv[3], argv[4])
    else:
        print(__doc__, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
