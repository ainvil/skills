#!/usr/bin/env python3
"""Check how the issues of a spec build on each other, and show what can start.

Usage: spec-deps.py <owner/repo> <spec>

The spec is a discussion in the repo, given by its number.
Each item of its Work list names its issue, as (owner/core#412),
and each issue names the issues it builds on in a sentence that opens a line of its own,
as "This builds on #410 and owner/ci#93.",
which GitHub links as the issues that block it.
For each open issue, the script reports a sentence and links that name different issues,
with the gh command that adds or removes a link,
and an open blocker that another of the issue's blockers builds on, directly or not.
It also reports an item listed above one that it builds on,
and an issue whose Spec line names the spec while the Work list lacks it,
unless the issue closed as not planned.
Then it prints the open issues in waves, the first holding those that no open issue blocks,
and the longest chain among them.
It exits with status 1 when it reports anything.
"""

import json
import re
import subprocess
import sys

OWNER = ""  # the spec repo's owner, set in main
ITEM = re.compile(r"^- .*?\(([\w.-]+)/([\w.-]+)#(\d+)\)", re.M)
LINE = re.compile(r"^This builds on (.*)$", re.M)
END = re.compile(r"\.(?=\s|$)")
LINK = re.compile(r"\[[^\]]*\]\(([^)\s]*)\)")
REF = re.compile(
    r"https://github\.com/([\w.-]+)/([\w.-]+)/issues/(\d+)"
    r"|\b([\w.-]+)/([\w.-]+)#(\d+)"
    r"|(?<![\w/#])#(\d+)\b"
)
FIELDS = """number state body
  blockedBy(first: 100) { nodes { number state repository { name owner { login } } } }
  closedByPullRequestsReferences(first: 5) { nodes { number repository { name } } }"""


def gh(*args):
    out = subprocess.run(["gh", *args], capture_output=True, text=True)
    if out.returncode:
        sys.exit(f"gh {' '.join(args[:2])}: {out.stderr.strip()}")
    return out.stdout


MISSING = []  # the issues that a lookup could not find, reported with the problems


def graphql(query):
    """The data of a query, keeping what resolved when some of it did not."""
    out = subprocess.run(["gh", "api", "graphql", "-f", f"query={query}"],
                         capture_output=True, text=True)
    try:
        reply = json.loads(out.stdout)
    except json.JSONDecodeError:
        sys.exit(f"gh api graphql: {out.stderr.strip()}")
    if not reply.get("data"):
        sys.exit(f"gh api graphql: {reply.get('errors') or out.stderr.strip()}")
    return reply["data"]


def key(owner, repo, number):
    return f"{owner}/{repo}#{int(number)}"


def show(k):
    return k.removeprefix(OWNER + "/")


def named(k, body):
    """The issues that the sentence of k names, each link read by its URL."""
    owner, repo = k.split("#")[0].split("/")
    out = set()
    for line in LINE.findall(body):
        sentence = END.split(LINK.sub(r"\1", line), maxsplit=1)[0]
        for m in REF.finditer(sentence):
            if m.group(3):
                out.add(key(*m.group(1, 2, 3)))
            elif m.group(6):
                out.add(key(*m.group(4, 5, 6)))
            else:
                out.add(key(owner, repo, m.group(7)))
    return out


def edit(k, flag, b):
    repo, n = k.split("#")
    b_repo, b_n = b.split("#")
    ref = b_n if b_repo == repo else f"https://github.com/{b_repo}/issues/{b_n}"
    return f"gh issue edit {n} -R {repo} {flag} {ref}"


def lookup(keys, field, selection):
    """The selection of each of keys, by its field issue or issueOrPullRequest, in one query."""
    by_repo = {}
    for k in keys:
        repo, n = k.split("#")
        by_repo.setdefault(repo, []).append(int(n))
    repos = sorted(by_repo)
    parts = []
    for r, repo in enumerate(repos):
        owner, name = repo.split("/")
        items = " ".join(f"i{n}: {field}(number: {n}) {{ {selection} }}" for n in by_repo[repo])
        parts.append(f'r{r}: repository(owner: "{owner}", name: "{name}") {{ {items} }}')
    query = "query { " + " ".join(parts) + " }"
    data = graphql(query)
    found = {}
    for r, repo in enumerate(repos):
        for n in by_repo[repo]:
            item = (data.get(f"r{r}") or {}).get(f"i{n}")
            if item is None:
                MISSING.append(f"{repo}#{n}")
            else:
                found[f"{repo}#{n}"] = item
    return found


def main(argv):
    global OWNER
    if len(argv) != 3 or argv[1].count("/") != 1 or not argv[2].isdigit():
        sys.exit(__doc__)
    specs = argv[1]
    OWNER = specs.split("/")[0]
    spec = json.loads(gh("discussion", "view", argv[2], "-R", specs,
                         "--json", "url,body,labels"))
    work = re.search(r"^## Work\s*$(.*?)(?=^## |^<details>|\Z)", spec["body"], re.M | re.S)
    order = [key(owner, repo, n) for owner, repo, n in ITEM.findall(work.group(1) if work else "")]
    if not order:
        sys.exit(f"{spec['url']} lists no issue in its Work list")
    issues = lookup(order, "issue", FIELDS)
    order = [k for k in order if k in issues]
    pos = {k: i for i, k in enumerate(order)}

    names = {k: named(k, v["body"]) for k, v in issues.items()}
    links, state = {}, {}
    for k, v in issues.items():
        state[k] = v["state"]
        links[k] = set()
        for b in v["blockedBy"]["nodes"]:
            bk = key(b["repository"]["owner"]["login"], b["repository"]["name"], b["number"])
            links[k].add(bk)
            state.setdefault(bk, b["state"])
    is_open = {k for k, s in state.items() if s == "OPEN"}
    unknown = {b for k in order if k in is_open for b in names[k] - links[k] if b not in issues}
    kind = lookup(unknown, "issueOrPullRequest", "__typename") if unknown else {}

    up = {}

    def upstream(k):
        """Every issue that k builds on through the links, directly or not."""
        if k not in up:
            up[k] = set()
            for b in links.get(k, ()):
                up[k] |= {b} | upstream(b)
        return up[k]

    problems = [f"{show(k)} is named in the spec or an issue, and no issue or PR has that number" for k in MISSING]
    for k in order:
        if k in is_open:
            for b in sorted(names[k] - links[k]):
                if kind.get(b, {}).get("__typename") == "PullRequest":
                    problems.append(f"{show(k)} names {show(b)}, a pull request, which no link "
                                    f"can hold: name the issue it closes, or move it out of the "
                                    f"sentence")
                else:
                    problems.append(f"{show(k)} names {show(b)}, which does not block it: "
                                    f"{edit(k, '--add-blocked-by', b)}")
            for b in sorted(links[k] - names[k]):
                problems.append(f"{show(k)} is blocked by {show(b)}, which its sentence does not "
                                f"name: name it, or run {edit(k, '--remove-blocked-by', b)}")
            for b in sorted(links[k] & is_open):
                via = sorted(c for c in links[k] if c != b and b in upstream(c))
                if via:
                    problems.append(f"{show(k)} is blocked by {show(b)}, which {show(via[0])} "
                                    f"builds on: drop it from the sentence and run "
                                    f"{edit(k, '--remove-blocked-by', b)}")
        for b in sorted(names[k] | links[k]):
            if pos.get(b, -1) > pos[k]:
                problems.append(f"{show(k)} is listed above {show(b)}, which it builds on")

    n = spec["url"].rstrip("/").split("/")[-1]
    spec_line = re.compile(r"^Spec: https://github\.com/(?:orgs/" + re.escape(OWNER) + "|"
                           + re.escape(specs) + r")/discussions/" + n + r"\b", re.M)
    lacking = {}
    for label in spec["labels"]:
        found = json.loads(gh("search", "issues", "--owner", OWNER, "--label", label["name"],
                              "--limit", "1000", "--json", "repository,number,title,body,state"))
        for f in found:
            k = f"{f['repository']['nameWithOwner']}#{f['number']}"
            if k not in pos and spec_line.search(f["body"]):
                lacking[k] = f
    # An item given up leaves the Work list, and its issue closes as not planned.
    # The search gives no reason for a close, so it is looked up here.
    reason = lookup(lacking, "issue", "stateReason") if lacking else {}
    for k, f in sorted(lacking.items()):
        if reason.get(k, {}).get("stateReason") == "NOT_PLANNED":
            continue
        problems.append(f"{show(k)}, {f['state'].lower()}, names the spec on its Spec line, "
                        f"and the Work list lacks it: {f['title']}")

    for p in problems:
        print(p)
    todo = [k for k in order if k in is_open]
    if not todo:
        print("Every issue of the Work list is closed.")
        return 1 if problems else 0
    if problems:
        print()

    wave = {}

    def depth(k):
        """The wave of k, counted from 0: one more than that of its deepest open blocker."""
        if k not in wave:
            wave[k] = 0
            wave[k] = 1 + max((depth(b) for b in links.get(k, ()) if b in is_open and b in pos),
                              default=-1)
        return wave[k]

    def entry(k):
        """The issue, with the open PRs that close it."""
        repo = k.split("#")[0].split("/")[1]
        prs = [("" if p["repository"]["name"] == repo else p["repository"]["name"])
               + f"#{p['number']}" for p in issues[k]["closedByPullRequestsReferences"]["nodes"]]
        return show(k) + (f" (PR {', '.join(prs)})" if prs else "")

    for k in todo:
        depth(k)
    outside = sorted({b for k in todo for b in links[k] if b in is_open and b not in pos})
    if outside:
        print(f"Open issues outside the Work list that block it: {', '.join(map(show, outside))}")
    print("The open issues by wave, each wave needing only those above it:")
    for w in range(max(wave[k] for k in todo) + 1):
        print(f"  {w + 1}: {', '.join(entry(k) for k in todo if wave[k] == w)}")
    chain = [max(todo, key=lambda k: (wave[k], -pos[k]))]
    while wave[chain[-1]]:
        here = chain[-1]
        nxt = min((b for b in links[here]
                   if b in is_open and b in pos and wave.get(b) == wave[here] - 1),
                  key=lambda b: pos.get(b, len(pos)), default=None)
        if nxt is None:
            break
        chain.append(nxt)
    size = f"{len(chain)} issue{'' if len(chain) == 1 else 's'}"
    print(f"The longest chain, of {size}: {' -> '.join(show(k) for k in reversed(chain))}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
