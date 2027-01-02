#!/usr/bin/env python3
"""Task envs for /work: git worktrees per repo, a scratch directory and a
manifest, under <workspace>/.tasks/<id>/, and a directory in /tmp for the
env's TMPDIR. The subcommands are create, add,
list, info, continue, finish and clean; run without one, the script prints
the usage of each.

The workspace is $WORK_WORKSPACE, else ~/projects; each repo's main checkout
is <workspace>/<repo>, unless `add --clone` names a clone elsewhere. The
manifest then records that clone for the later subcommands. With --lang, the language layer's env hook
(layers/lang/<language>/env.*, if there is one) provisions the env,
describes it in info and continue, and names its own removals in
clean: `env <setup|describe|clean> <task dir> [<TMPDIR>]`, run with Rscript for .R,
python3 for .py and sh for .sh. Its output goes to the user as it is.

The value of --lang is one language for every repo, or the languages of
single repos, as in `models=r,api=go`. With one language, create provisions
the env. The add subcommand provisions it for the language of the added
repo, unless the env has that language already.
The manifest records the env's languages, and the later subcommands take them
from there over --lang. An older manifest records one `language`. An env from
before that record, with an R library or .Renviron, counts as R.

Only create, add and finish write, and only into the env and its TMPDIR. The clean
subcommand prints the removal commands for the caller to run; it removes
nothing.
"""
import datetime
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.realpath(__file__))
LAYERS = os.path.join(HERE, "..", "..", "..", "layers", "lang")
WORKSPACE = os.environ.get("WORK_WORKSPACE") or os.path.expanduser("~/projects")
TASKS = os.path.join(WORKSPACE, ".tasks")


def die(msg):
    sys.exit(msg)


def task_dir(env_id):
    return os.path.join(TASKS, env_id)


def existing(env_id):
    d = task_dir(env_id)
    if not os.path.isdir(d):
        die(f"Work environment '{env_id}' does not exist at {d}")
    return d


def read_manifest(d):
    with open(os.path.join(d, "manifest.json"), encoding="utf-8") as f:
        m = json.load(f)
    # R's jsonlite wrote an empty packages map as [].
    if not isinstance(m.get("packages"), dict):
        m["packages"] = {}
    return m


def write_manifest(d, m):
    with open(os.path.join(d, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(m, f, indent=2)
        f.write("\n")


def make_tmpdir(m):
    """Makes the env's TMPDIR, if it does not exist, and names it in the manifest `m`.

    A Unix socket's path holds at most 107 bytes, and tools put sockets in
    folders below TMPDIR, so the path of scratch/ is too long for them. A short
    link to scratch/ does not help a program that resolves the real path of its
    temporary folder."""
    if not m.get("tmpdir"):
        m["tmpdir"] = tempfile.mkdtemp(prefix="tk-", dir="/tmp")
    elif not os.path.isdir(m["tmpdir"]):
        os.mkdir(m["tmpdir"], 0o700)


def run(args, cwd=None):
    """Runs a command; returns (exit status, stdout lines)."""
    try:
        p = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    except OSError:
        return 127, []
    return p.returncode, p.stdout.splitlines()


def git(d, *args):
    return run(["git", "-C", d, *args])


def env_hook(lang):
    """The language layer's env hook, as a command prefix, or None."""
    if not lang:
        return None
    d = os.path.join(LAYERS, lang)
    for ext, runner in ((".R", "Rscript"), (".py", "python3"), (".sh", "sh")):
        f = os.path.join(d, "env" + ext)
        if os.path.isfile(f):
            return [runner, os.path.realpath(f)]
    return None


def hook(lang, action, d, *args):
    """Runs the env hook; its output passes through. Returns its exit status."""
    cmd = env_hook(lang)
    if not cmd:
        return 0
    sys.stdout.flush()
    try:
        return subprocess.run([*cmd, action, d, *args]).returncode
    except OSError as e:
        print(f"  (the {lang} layer's env hook could not run: {e.strerror}: {cmd[0]})")
        return 127


def env_langs(d, m, lang):
    """The languages that the env is provisioned for: the manifest's, else an
    R env's by its files, else --lang if it names one language."""
    if "languages" in m:
        return m["languages"]
    if "language" in m:
        return [m["language"]] if m["language"] else []
    if os.path.isdir(os.path.join(d, "library")) or os.path.isfile(os.path.join(d, ".Renviron")):
        return ["r"]
    return [lang] if isinstance(lang, str) else []


def repo_slug(repo_dir):
    status, out = git(repo_dir, "remote", "get-url", "origin")
    if status or not out:
        return None
    m = re.search(r"github\.com[:/](.*?)(\.git)?$", out[0].strip())
    return m.group(1) if m else None


class PRUnknown(Exception):
    """The PR of a branch could not be read, as opposed to there being none."""


def pr_for_branch(slug, branch):
    """The branch's PR in any state, or None if it has none; raises PRUnknown."""
    if not slug:
        raise PRUnknown("the repo has no GitHub remote 'origin'")
    try:
        p = subprocess.run(["gh", "pr", "list", "--repo", slug, "--head", branch, "--state", "all",
                            "--json", "number,state,url,body,headRefOid", "--limit", "1"],
                           capture_output=True, text=True)
    except OSError as e:
        raise PRUnknown(f"gh could not run: {e.strerror}")
    if p.returncode:
        raise PRUnknown(p.stderr.strip() or f"gh exited with {p.returncode}")
    try:
        prs = json.loads(p.stdout or "[]")
    except ValueError:
        raise PRUnknown(f"gh printed output that is not JSON: {p.stdout[:200]!r}")
    return prs[0] if prs else None


def closing_issues(body):
    refs = re.findall(r"(?i)\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?[ \t]+#(\d+)", body or "")
    return list(dict.fromkeys(refs))


def issue_state(slug, number):
    status, out = run(["gh", "issue", "view", number, "--repo", slug, "--json", "state", "--jq", ".state"])
    return out[0] if not status and out else "UNKNOWN"


def clone_of(repo, i):
    """The clone that holds the worktree: the one that `add --clone` recorded,
    else the main checkout in the workspace."""
    return i.get("clone") or os.path.join(WORKSPACE, repo)


def default_branch(d):
    status, out = git(d, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
    return out[0].removeprefix("origin/") if not status and out else "main"


def uncommitted(wt):
    status, out = git(wt, "status", "--porcelain")
    return len(out) if not status else 0


def unpushed(wt):
    """Commits ahead of the upstream, or None without one."""
    status, out = git(wt, "rev-list", "--count", "@{u}..HEAD")
    return int(out[0]) if not status and out else None


def beyond_pr(repo_dir, branch, head):
    """Commits of the local branch that a merged PR's head lacks, or None if
    git cannot tell. The upstream cannot show them: GitHub may delete it on
    the merge."""
    status, out = git(repo_dir, "rev-list", "--count", f"{head}..refs/heads/{branch}")
    return int(out[0]) if not status and out else None


def create(args, lang):
    if len(args) != 1:
        die("Usage: work.py create <id>")
    env_id = args[0]
    d = task_dir(env_id)
    if os.path.isdir(d):
        die(f"Work environment '{env_id}' already exists at {d}. It belongs to the session that "
            "created it: adopting it needs explicit operator approval, so ask the user before touching it.")
    if isinstance(lang, dict):
        lang = None  # The env has no repo yet, so add provisions it.
    m = {
        "id": env_id,
        "created": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "status": "active",
        "languages": [lang] if lang else [],
        "packages": {},
    }
    make_tmpdir(m)
    for sub in ("worktrees", "scratch"):
        os.makedirs(os.path.join(d, sub))
    write_manifest(d, m)
    print(f"Work environment '{env_id}' created at {d}")
    print(f"TMPDIR:  {m['tmpdir']}")
    if hook(lang, "setup", d, m["tmpdir"]):
        die(f"The {lang} layer could not provision the env; it is created without it.")


def add(args, lang):
    clone = None
    if "--clone" in args:
        k = args.index("--clone")
        if k + 1 >= len(args):
            die("--clone needs the path of a clone")
        clone = os.path.abspath(os.path.expanduser(args[k + 1]))
        args = args[:k] + args[k + 2:]
    if len(args) < 3:
        die("Usage: work.py add <id> <repo> <branch> [<base>] [--clone <path>]")
    env_id, repo, branch = args[:3]
    base = args[3] if len(args) > 3 else None
    d = existing(env_id)
    repo_dir = clone or os.path.join(WORKSPACE, repo)
    wt = os.path.join(d, "worktrees", repo)
    if not os.path.exists(os.path.join(repo_dir, ".git")):
        die(f"'{repo}' is not a git repo at {repo_dir}")
    if os.path.isdir(wt):
        die(f"'{repo}' is already in work environment '{env_id}'")
    if subprocess.run(["git", "-C", repo_dir, "fetch", "origin"]).returncode:
        die(f"could not fetch origin in {repo_dir}; manifest not updated")
    if base is None and git(repo_dir, "symbolic-ref", "refs/remotes/origin/HEAD")[0]:
        git(repo_dir, "remote", "set-head", "origin", "--auto")
    start = f"origin/{base or default_branch(repo_dir)}"
    if git(repo_dir, "rev-parse", "--verify", "--quiet", start)[0]:
        die(f"'{start}' not found in {repo_dir}; manifest not updated")
    status = subprocess.run(["git", "-C", repo_dir, "worktree", "add", "--no-track",
                             "-b", branch, wt, start]).returncode
    if status:
        die(f"git worktree add failed (exit {status}); manifest not updated")
    if base is not None:
        git(repo_dir, "config", f"branch.{branch}.gh-merge-base", base)
    m = read_manifest(d)
    m["packages"][repo] = {"branch": branch, **({"base": base} if base else {}),
                           **({"clone": clone} if clone else {})}
    write_manifest(d, m)
    print(f"Added '{repo}' to work environment '{env_id}' on branch '{branch}'"
          + (f", from '{start}', which its PR targets" if base else f", from '{start}'"))
    print(f"Worktree: {wt}")
    # A branch that origin has already, such as that of a PR under review, keeps its name.
    on_origin = not git(repo_dir, "rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{branch}")[0]
    if not re.match(r"[0-9]+-", branch) and not on_origin:
        print(f"Note: the branch name '{branch}' does not start with an issue number, as in '<n>-<descriptor>'. "
              "If the branch is for a PR that closes an issue, find or file the issue now. "
              "Then remove the worktree and the branch, and add the repo again under the new name:\n"
              f"  git -C {shlex.quote(repo_dir)} worktree remove {shlex.quote(wt)}\n"
              f"  git -C {shlex.quote(repo_dir)} branch -D {shlex.quote(branch)}")
    langs = env_langs(d, m, lang)
    own = lang.get(repo) if isinstance(lang, dict) else lang
    if not own or own in langs:
        return
    # Recorded only once the setup has worked, so that the next add tries it again.
    make_tmpdir(m)
    write_manifest(d, m)
    if hook(own, "setup", d, m["tmpdir"]):
        die(f"The {own} layer could not provision the env; '{repo}' is added without it.")
    m.pop("language", None)
    m["languages"] = [*langs, own]
    write_manifest(d, m)


def list_envs(args, lang):
    rows = []
    if os.path.isdir(TASKS):
        for name in sorted(os.listdir(TASKS)):
            f = os.path.join(TASKS, name, "manifest.json")
            if os.path.isfile(f):
                m = read_manifest(os.path.dirname(f))
                rows.append((m.get("id", name), m.get("status", ""), ", ".join(m["packages"]) or "(none)"))
    if not rows:
        print("No work environments.")
        return
    rows.insert(0, ("ID", "Status", "Packages"))
    w = [max(len(r[i]) for r in rows) for i in range(2)]
    for r in rows:
        print(f"{r[0]:<{w[0]}}  {r[1]:<{w[1]}}  {r[2]}")


def header(m, d, langs):
    print(f"Status:  {m.get('status')}")
    print(f"Created: {m.get('created')}")
    print(f"Scratch: {os.path.join(d, 'scratch')}")
    tmpdir = m.get("tmpdir")
    if tmpdir:
        print(f"TMPDIR:  {tmpdir}"
              + ("" if os.path.isdir(tmpdir) else f" (missing: run 'mkdir -m 700 {tmpdir}' first)"))
    for lang in langs:
        hook(lang, "describe", d)
    print()


def info(args, lang):
    if not args:
        die("Usage: work.py info <id>")
    d = existing(args[0])
    m = read_manifest(d)
    langs = env_langs(d, m, lang)
    print(f"Work:    {m.get('id')}")
    header(m, d, langs)
    if not m["packages"]:
        print("No repos added yet.")
        return
    print("Repos:")
    for repo, i in m["packages"].items():
        print(f"  {repo}: branch={i['branch']}" + (f" base={i['base']}" if i.get("base") else ""))
        if i.get("clone"):
            print(f"    clone: {i['clone']}")
        print(f"    worktree: {os.path.join(d, 'worktrees', repo)}")


def next_step(dirty, has_commits, ahead, pr):
    if dirty:
        return "edits in progress -> /commit when ready"
    if pr:
        if pr["state"] == "MERGED":
            return "PR merged -> 'work finish' then 'work clean'"
        return "PR open -> check CI, address review; merge only when asked"
    if ahead or has_commits:
        return "commits present, no PR -> /pr to push and open"
    return "clean worktree, no commits yet -> implement"


def resume(args, lang):
    if not args:
        die("Usage: work.py continue <id>")
    env_id = args[0]
    d = existing(env_id)
    m = read_manifest(d)
    langs = env_langs(d, m, lang)
    print(f"Resuming work environment: {m.get('id')}")
    header(m, d, langs)
    if not m["packages"]:
        print("No repos added yet.")
        print(f"Next: 'work add {env_id} <repo> <branch>'.")
        return
    for repo, i in m["packages"].items():
        repo_dir = clone_of(repo, i)
        wt = os.path.join(d, "worktrees", repo)
        print(f"--- {repo} (branch: {i['branch']}" + (f", base: {i['base']}" if i.get("base") else "") + ") ---")
        print(f"  worktree: {wt}")
        if not os.path.isdir(wt):
            print(f"  worktree MISSING -- re-add with 'work add {env_id} {repo} {i['branch']}"
                  + (f" {i['base']}" if i.get("base") else "") + "' or investigate")
            print()
            continue
        dirty = uncommitted(wt)
        if dirty:
            print(f"  uncommitted changes ({dirty} file(s))")
        ahead = unpushed(wt)
        if ahead is None:
            print("  no upstream set")
        elif ahead:
            print(f"  {ahead} unpushed commit(s)")
        since = f"origin/{i.get('base') or default_branch(repo_dir)}"
        status, out = git(wt, "rev-list", "--count", f"{since}..HEAD")
        has_commits = not status and bool(out) and out[0] != "0"
        try:
            pr = pr_for_branch(repo_slug(repo_dir), i["branch"])
        except PRUnknown as e:
            print(f"  could not read the PR: {e}")
            print("  next: PR state unknown -> fix gh access and run 'work continue' again")
            print()
            continue
        print(f"  PR #{pr['number']} {pr['state']} {pr['url']}" if pr else f"  no PR found for branch {i['branch']}")
        print(f"  next: {next_step(dirty, has_commits, ahead, pr)}")
        print()
    print("---")
    print("cd into a worktree above, re-read the issue for intent,")
    print("then resume at the indicated step.")


def finish(args, lang):
    """Decides by PR state whether the env's work has landed. A merged PR's
    worktree and branch may be gone already."""
    if not args:
        die("Usage: work.py finish <id>")
    env_id = args[0]
    d = existing(env_id)
    m = read_manifest(d)
    print(f"Work environment: {env_id}")
    print()
    in_flight = []
    unknown = []
    for repo, i in m["packages"].items():
        wt = os.path.join(d, "worktrees", repo)
        print(f"--- {repo} (branch: {i['branch']}) ---")
        try:
            pr = pr_for_branch(repo_slug(clone_of(repo, i)), i["branch"])
        except PRUnknown as e:
            print(f"  could not read the PR: {e}")
            unknown.append(repo)
            print()
            continue
        print(f"  PR #{pr['number']} {pr['state']} {pr['url']}" if pr else "  no PR yet")
        if not (pr and pr["state"] == "MERGED"):
            in_flight.append(repo)
            if not os.path.isdir(wt):
                print(f"  worktree missing at {wt}")
            else:
                dirty = uncommitted(wt)
                if dirty:
                    print(f"  uncommitted changes ({dirty} file(s))")
                ahead = unpushed(wt)
                if ahead:
                    print(f"  {ahead} unpushed commit(s)")
        print()
    print("---")
    if unknown:
        die(f"Could not read the PR state of {', '.join(unknown)}. Tell the user, and keep the env.")
    if not m["packages"]:
        print("No repos added yet: the env holds no work to finish.")
    elif in_flight:
        print(f"Still in flight: {', '.join(in_flight)}. Keep the env.")
    else:
        m["status"] = "completed"
        write_manifest(d, m)
        print("All PRs merged. Manifest status set to 'completed'.")
        print(f"Run 'work clean {env_id}' to remove worktrees and the task dir.")


def clean(args, lang):
    if not args:
        die("Usage: work.py clean <id>")
    env_id = args[0]
    d = existing(env_id)
    m = read_manifest(d)
    langs = env_langs(d, m, lang)
    print(f"Work environment: {env_id}")
    print()
    to_close = []
    branches = []
    unknown = []
    for repo, i in m["packages"].items():
        repo_dir = clone_of(repo, i)
        wt = os.path.join(d, "worktrees", repo)
        print(f"--- {repo} (branch: {i['branch']}) ---")
        slug = repo_slug(repo_dir)
        try:
            pr = pr_for_branch(slug, i["branch"])
        except PRUnknown as e:
            print(f"  could not read the PR: {e}")
            unknown.append(repo)
            pr = None
        else:
            print(f"  PR #{pr['number']} {pr['state']}" if pr else f"  no PR found for branch {i['branch']}")
        # A merge closes the issues its trailers name only if GitHub linked
        # them, and GitHub has silently stopped linking them before.
        merged = bool(pr) and pr["state"] == "MERGED"
        if merged:
            for n in closing_issues(pr.get("body")):
                state = issue_state(slug, n)
                print(f"  issue #{n} {state}")
                if state == "OPEN":
                    to_close.append(f"gh issue close {n} --repo {slug} --reason completed "
                                    f"--comment 'Fixed by #{pr['number']}.'")
            if not git(repo_dir, "rev-parse", "--verify", "--quiet", f"refs/heads/{i['branch']}")[0]:
                extra = beyond_pr(repo_dir, i["branch"], pr["headRefOid"])
                if extra is None:
                    print(f"  cannot check unpushed commits: run "
                          f"'git -C {repo_dir} fetch origin refs/pull/{pr['number']}/head' and clean again")
                elif extra:
                    print(f"  {extra} unpushed commit(s), which the merged PR lacks")
                else:
                    branches.append((repo_dir, i["branch"]))
        if not os.path.isdir(wt):
            print(f"  worktree missing at {wt}")
            print()
            continue
        dirty = uncommitted(wt)
        if dirty:
            print(f"  uncommitted changes ({dirty} file(s))")
        if not merged:
            ahead = unpushed(wt)
            if ahead is None:
                print("  no upstream set — cannot check unpushed commits")
            elif ahead:
                print(f"  {ahead} unpushed commit(s)")
        print()
    if unknown:
        die(f"Could not read the PR state of {', '.join(unknown)}, so the issues its merge left open "
            "are unknown. Tell the user, and remove nothing.")
    # Claude Code can refuse to remove an env if the session stands inside it
    # when the call starts, so a `cd` in the same call comes too late.
    print("---")
    print("Run this first, in a call of its own:")
    print()
    print(f"  cd {WORKSPACE}")
    print()
    if to_close:
        print("---")
        print("Issues a merged PR left open (close them before removing):")
        print()
        for c in to_close:
            print(f"  {c}")
        print()
    print("---")
    print("Removal commands:")
    print()
    for repo, i in m["packages"].items():
        print(f"  git -C {clone_of(repo, i)} worktree remove {os.path.join(d, 'worktrees', repo)}")
    # Git refuses to delete a branch that a worktree still holds.
    for repo_dir, branch in branches:
        print(f"  git -C {repo_dir} branch -D {branch}")
    for lang in langs:
        hook(lang, "clean", d)
    # Tools leave read-only directories, such as Go's module cache, and `rm`
    # cannot delete from them. The `find` command does not follow symlinks, so
    # it does not change anything outside the env.
    tmpdir = m.get("tmpdir")
    dirs = f"{tmpdir} {d}" if tmpdir and os.path.isdir(tmpdir) else d
    print(f"  find {dirs} -type d -exec chmod u+w {{}} +")
    print(f"  rm -rf {dirs}")


USAGE = """Usage: python3 work.py [--lang <language>|<repo>=<language>,...] <subcommand> [args...]
  create <id>
  add <id> <repo> <branch> [<base>] [--clone <path>]
  list
  info <id>
  continue <id>
  finish <id>
  clean <id>"""

COMMANDS = {"create": create, "add": add, "list": list_envs, "info": info,
            "continue": resume, "finish": finish, "clean": clean}


def main(argv):
    lang = None
    if argv[:1] == ["--lang"]:
        if len(argv) < 2:
            die("--lang needs a language")
        lang, argv = argv[1], argv[2:]
        if "=" in lang:
            lang = dict(pair.split("=", 1) for pair in lang.split(","))
    if not argv or argv[0] not in COMMANDS:
        die(USAGE)
    COMMANDS[argv[0]](argv[1:], lang)


if __name__ == "__main__":
    main(sys.argv[1:])
