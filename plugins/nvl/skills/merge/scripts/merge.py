#!/usr/bin/env python3
"""The mechanical steps of /merge, before and after the merge itself.

Usage: merge.py check [<pr>]
       merge.py after <pr>

Run it from a checkout of the PR's repo. Without a number, check takes the
current branch's PR. Both commands start with the PR's facts, as shell
assignments that the skill's later commands use.

The check command does not merge the PR or change anything on GitHub.
It checks that the PR is open, that the user may merge it, that its head holds
the local branch's commits, that it does not conflict with its base and that no
other open PR rides along.
It then says whether the PR needs the user's approval, and prints every comment,
review and unresolved thread for the session to judge.
It prints the comments of the issues that the PR closes as well.

The after command updates the main checkout once the PR has merged. It then
deletes the PR's local branch, unless a worktree holds the branch or the
branch has commits that the PR lacks.

Each check prints a line when it passes, too. The exit codes are:
  0  every read worked, and nothing found stops the merge or its cleanup
  1  a line that starts with STOP says what the session has to settle first
  2  a call of gh or git failed or gave no answer, so the result is unknown
"""
import json
import re
import shlex
import subprocess
import sys
import time
import traceback

THREADS = """
query($owner: String!, $repo: String!, $pr: Int!, $endCursor: String) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $pr) {
    reviewThreads(first: 100, after: $endCursor) {
      pageInfo { hasNextPage endCursor }
      nodes { isResolved path line
        comments(first: 100) { nodes { createdAt author { login } body } } } } } }
}"""


class Failed(Exception):
    """A command whose answer is needed did not give one."""


def run(*args):
    """Runs a command and returns its stdout; raises Failed if it fails."""
    try:
        p = subprocess.run(args, capture_output=True, text=True)
    except OSError as e:
        raise Failed(f"{args[0]} could not run: {e.strerror}")
    if p.returncode:
        raise Failed(f"{shlex.join(args[:6])}: {p.stderr.strip() or f'exit code {p.returncode}'}")
    return p.stdout


def gh(*args):
    """The JSON that a gh call prints."""
    text = run("gh", *args)
    try:
        return json.loads(text)
    except ValueError:
        raise Failed(f"gh {shlex.join(args[:3])} printed output that is not JSON: {text[:200]!r}")


def pages(*args):
    """Every page of a gh api call, as a list."""
    return gh("api", "--paginate", "--slurp", *args)


def rest(path):
    """Every item of a paginated REST list."""
    sep = "&" if "?" in path else "?"
    return [item for page in pages(f"{path}{sep}per_page=100") for item in page]


def closing_issues(body):
    """The issues that the body's closing trailers name. GitHub's own list
    lacks an issue whenever it failed to link the trailer."""
    refs = re.findall(r"(?i)\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?[ \t]+#(\d+)", body or "")
    return list(dict.fromkeys(refs))


class PR:
    """The PR, and where this machine holds its branch."""

    def __init__(self, number):
        repo = gh("repo", "view", "--json", "nameWithOwner,defaultBranchRef,viewerPermission")
        self.repo = repo["nameWithOwner"]
        self.default = repo["defaultBranchRef"]["name"]
        self.permission = repo["viewerPermission"]
        self.number = number
        self.read()
        self.number = str(self.data["number"])
        self.base = self.data["baseRefName"]
        self.branch = self.data["headRefName"]
        self.issues = closing_issues(self.data["body"])
        self.find_checkouts()

    def read(self):
        number = [self.number] if self.number else []
        self.data = gh("pr", "view", *number, "--json",
                       "number,state,isDraft,baseRefName,headRefName,headRefOid,mergeable,author,body")
        self.head = self.data["headRefOid"]

    def find_checkouts(self):
        worktrees = []
        for line in run("git", "worktree", "list", "--porcelain").splitlines():
            if line.startswith("worktree "):
                worktrees.append([line[len("worktree "):], None])
            elif line.startswith("branch "):
                worktrees[-1][1] = line[len("branch "):]
        self.main = worktrees[0][0]
        # A fork's PR can come from a branch named as the default or the base
        # branch, and the local branch of that name is not the PR's.
        self.local = self.branch not in (self.default, self.base) and self.has(f"refs/heads/{self.branch}")
        ref = f"refs/heads/{self.branch}"
        self.worktree = next((path for path, b in worktrees if b == ref), "") if self.local else ""
        env = re.search(r"/\.tasks/([^/]+)/worktrees/", self.worktree)
        self.env = env.group(1) if env else ""

    def git(self, *args):
        return run("git", "-C", self.main, *args)

    def has(self, commit):
        return not subprocess.run(["git", "-C", self.main, "rev-parse", "--verify", "--quiet",
                                   f"{commit}^{{commit}}"], capture_output=True).returncode

    def contains(self, commit, ancestor):
        """Whether the commit's history holds the ancestor."""
        p = subprocess.run(["git", "-C", self.main, "merge-base", "--is-ancestor", ancestor, commit],
                           capture_output=True, text=True)
        if p.returncode not in (0, 1):
            raise Failed(f"git merge-base --is-ancestor {ancestor} {commit}: {p.stderr.strip()}")
        return p.returncode == 0

    def fetch_head(self):
        """Gets the PR's head commit, which GitHub keeps after the branch is gone."""
        if not self.has(self.head):
            self.git("fetch", "--quiet", "origin", f"refs/pull/{self.number}/head")
        if not self.has(self.head):
            raise Failed(f"could not fetch the PR's head {self.head}")

    def print_facts(self):
        for name, value in (("PR", self.number), ("REPO", self.repo), ("DEFAULT", self.default),
                            ("BASE", self.base), ("BRANCH", self.branch), ("PKG_DIR", self.main),
                            ("WT", self.worktree), ("ID", self.env), ("ISSUES", " ".join(self.issues))):
            print(f"{name}={shlex.quote(value) if value else ''}")
        print()


def check_head(pr):
    """Whether the PR's head holds every commit of the local branch. For some
    seconds after a push, GitHub still reports the previous head."""
    if not pr.local:
        print(f"head: {pr.head}, no local branch to compare")
        return True
    tip = pr.git("rev-parse", f"refs/heads/{pr.branch}").strip()
    for attempt in range(13):
        if attempt:
            time.sleep(5)
            pr.read()
        pr.fetch_head()
        if pr.contains(pr.head, tip):
            print(f"head: {pr.head} holds every commit of the local branch")
            return True
    print(f"STOP: the PR's head is {pr.head}, and the local branch at {tip} has commits that it lacks.")
    return False


def check_conflicts(pr):
    """Whether the PR merges into its base without a conflict.
    GitHub works this out only after a request, and answers UNKNOWN until then."""
    for attempt in range(7):
        if attempt:
            time.sleep(5)
            pr.read()
        if pr.data["mergeable"] == "CONFLICTING":
            print(f"STOP: the PR conflicts with its base branch {pr.base}.")
            return False
        if pr.data["mergeable"] == "MERGEABLE":
            print(f"conflicts: none with {pr.base}")
            return True
    raise Failed(f"GitHub has not worked out whether the PR conflicts with {pr.base}. Run the check again.")


def check_riders(pr):
    """Whether a commit that the merge would land is another open PR's head."""
    pr.git("fetch", "--quiet", "origin")
    pr.fetch_head()
    others = [p for p in rest(f"repos/{pr.repo}/pulls?state=open") if str(p["number"]) != pr.number]
    riders = []
    for p in others:
        sha = p["head"]["sha"]
        # The PR's whole history is here, so a commit that is not cannot be in it.
        if pr.has(sha) and pr.contains(pr.head, sha) and not pr.contains(f"origin/{pr.base}", sha):
            riders.append(p)
    for p in riders:
        print(f"STOP: #{p['number']} rides along: {p['title']}")
    if not riders:
        print(f"riders: none of the {len(others)} other open PRs rides along")
    return not riders


def print_approval(pr, reviews):
    me = gh("api", "user")["login"]
    author = login(pr.data["author"])
    # GitHub lists the reviews oldest first, and a later verdict replaces an earlier one.
    verdicts = [r["state"] for r in reviews
                if login(r["user"]) == me and r["state"] in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED")]
    if author == me:
        print("approval: not needed, the PR is the user's own")
    elif verdicts[-1:] == ["APPROVED"]:
        print(f"approval: given already by {me}")
    else:
        print(f"approval: needed from {me}, since {author} opened the PR")


def login(user):
    # GitHub gives no user for an account that was deleted.
    return user["login"] if user else "ghost"


def print_discussion(pr, reviews):
    comments = rest(f"repos/{pr.repo}/issues/{pr.number}/comments")
    on_issues = [(n, rest(f"repos/{pr.repo}/issues/{n}/comments")) for n in pr.issues]
    said = [r for r in reviews if r["body"] or r["state"] == "CHANGES_REQUESTED"]
    owner, name = pr.repo.split("/")
    threads = [t for page in pages("graphql", "-F", f"owner={owner}", "-F", f"repo={name}",
                                   "-F", f"pr={pr.number}", "-f", f"query={THREADS}")
               for t in page["data"]["repository"]["pullRequest"]["reviewThreads"]["nodes"]
               if not t["isResolved"]]
    print(f"discussion: {len(comments)} comments, {len(said)} reviews with text or a request for changes, "
          f"{len(threads)} unresolved threads")
    for n, said_there in on_issues:
        print(f"issue: #{n}, which the PR closes, has {len(said_there)} comments")
    if not on_issues:
        print("issues: the PR's body does not name any issue of this repo that it closes")
    for c in comments:
        entry("comment", c["created_at"], c["user"], c["body"])
    for r in said:
        entry(f"review {r['state']}", r.get("submitted_at", "not submitted"), r["user"], r["body"])
    for t in threads:
        for c in t["comments"]["nodes"]:
            entry(f"thread {t['path']}:{t['line'] or 'outdated'}", c["createdAt"], c["author"], c["body"])
    for n, said_there in on_issues:
        for c in said_there:
            entry(f"comment on issue #{n}", c["created_at"], c["user"], c["body"])


def entry(kind, when, user, body):
    print(f"\n--- {kind}, {when}, {login(user)}:\n{(body or '').strip()}")


def check(number):
    pr = PR(number)
    pr.print_facts()
    if pr.data["state"] != "OPEN":
        print(f"STOP: the PR is {pr.data['state']}, not open.")
        return 1
    if pr.permission in ("READ", "TRIAGE"):
        print(f"STOP: the user's permission on {pr.repo} is {pr.permission}, so a maintainer lands the PR.")
        return 1
    print("state: open" + (", still a draft" if pr.data["isDraft"] else ""))
    ok = check_head(pr)
    ok = check_conflicts(pr) and ok
    ok = check_riders(pr) and ok
    reviews = rest(f"repos/{pr.repo}/pulls/{pr.number}/reviews")
    print_approval(pr, reviews)
    print_discussion(pr, reviews)
    return 0 if ok else 1


def update_checkout(pr):
    """Brings the default branch of the main checkout up to date."""
    if pr.worktree == pr.main and pr.git("status", "--porcelain"):
        print(f"STOP: the main checkout {pr.main} holds the PR's branch and uncommitted changes.")
        return False
    if pr.base != pr.default and pr.worktree != pr.main:
        print(f"checkout: left as it is, since the PR merged into {pr.base}, not {pr.default}")
        return True
    pr.git("fetch", "--quiet", "origin")
    pr.git("checkout", "--quiet", pr.default)
    # With --ff-only, a pull never makes a merge commit of its own.
    pr.git("pull", "--quiet", "--ff-only")
    print(f"checkout: {pr.main} is on {pr.default} at {pr.git('rev-parse', 'HEAD').strip()}")
    return True


def delete_branch(pr):
    """Deletes the local branch, or says what still holds it."""
    if not pr.local:
        print("branch: no local branch to delete")
        return True
    if pr.env:
        print(f"branch: {pr.branch} and its worktree stay until /work clean removes the env {pr.env}")
        return True
    pr.fetch_head()
    ref = f"refs/heads/{pr.branch}"
    if not pr.contains(pr.head, ref):
        print(f"STOP: the local branch {pr.branch} has commits that the merged PR lacks.")
        return False
    if pr.worktree and pr.worktree != pr.main:
        print("branch: a worktree outside a /work env holds it. Remove both with:")
        print(f"  git -C {shlex.quote(pr.main)} worktree remove {shlex.quote(pr.worktree)}")
        print(f"  git -C {shlex.quote(pr.main)} branch -D {shlex.quote(pr.branch)}")
        return True
    pr.git("branch", "-D", pr.branch)
    print(f"branch: deleted the local branch {pr.branch}")
    return True


def after(number):
    pr = PR(number)
    pr.print_facts()
    if pr.data["state"] != "MERGED":
        print(f"STOP: the PR is {pr.data['state']}, not merged.")
        return 1
    return 0 if update_checkout(pr) and delete_branch(pr) else 1


def main(argv):
    if argv[:1] == ["check"] and len(argv) <= 2:
        command, number = check, argv[1] if len(argv) == 2 else None
    elif argv[:1] == ["after"] and len(argv) == 2:
        command, number = after, argv[1]
    else:
        sys.exit("Usage: merge.py check [<pr>]\n       merge.py after <pr>")
    if number and not re.fullmatch(r"#?\d+", number):
        sys.exit(f"Not a PR number: {number}")
    try:
        return command(number.lstrip("#") if number else None)
    except Failed as e:
        sys.stdout.flush()
        print(f"UNKNOWN: {e}", file=sys.stderr)
        return 2
    except (LookupError, TypeError):
        # Python exits with 1 on an error of its own, which would read as a STOP.
        sys.stdout.flush()
        traceback.print_exc()
        print("UNKNOWN: an answer from gh or git does not have the expected shape", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
