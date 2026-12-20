#!/usr/bin/env python3
"""Check a rewrite's pages, and write their navigation.

Usage: index.py <clone> --dir <dir> --view files|wiki [--list | --check | --title <id> <word>]

The clone is the repo that holds the pages; dir is the folder in it that
holds one folder per rewrite. A rewrite page is Rewrite-<id>.md in a folder
of its own, at the path its ID gives: <dir>/1/Rewrite-1.md,
<dir>/1/2/Rewrite-1.2.md. It opens with its name as a level-one heading and
its status line on the second line, which names its state and its parent,
the ID without its last number, since a page that moves is dropped and
created again.

Pages link each other by ID. With --view wiki, a GitHub wiki, a link is
[Name](Rewrite-1.2); with --view files, GitHub's view of the repo's files,
it is [Name](/<dir>/1/2/Rewrite-1.2.md), from the repo's root.

With no flag, the script writes the navigation, then checks the pages. For
a wiki that is each page's sidebar, which links to the top, Home, up to the
page's parent and down to its children, and the lists of rewrites between
the markers in the root _Sidebar.md and in Home.md. For files it is the list between
the markers in <dir>/README.md, which holds the whole tree. Every entry
names its page's state, except that a dropped page is left out and named
only in a comment, which keeps its ID taken. --list prints the pages,
--check only checks them, and --title checks a stage word against a page
and prints the session title. Before it writes, it puts each sentence of a
page on a line of its own with the plugin's break-lines.py, and --check
runs that script's check as well. Problems go to stderr, with exit status 1.
"""

import re
import subprocess
import sys
from pathlib import Path

PREFIX = "Rewrite-"
DATE = r"on \d{4}-\d{2}-\d{2}\b"
SPEC = r"\[[^\]]+\]\(https://github\.com/(?:orgs/[\w.-]+|[\w.-]+/[\w.-]+)/discussions/\d+\)"
# The states in the order a page moves through them, each with the depths of
# the pages that can take it: 1 for the root, 2 for a part, 3 for a design page.
STATES = {
    "draft": (r"draft\b", {1, 2, 3}),
    "review": (r"review\b", {1, 2, 3}),
    "settled": (rf"settled {DATE}", {1, 2, 3}),
    "implementing": (rf"implementing in {SPEC}", {2}),
    "closed": (rf"closed {DATE}", {2, 3}),
    "done": (rf"done {DATE}", {1}),
    "dropped": (rf"dropped {DATE}", {1, 2, 3}),
}
STATUS = re.compile(
    "Status: (?:" + "|".join(f"(?P<{s}>{p})" for s, (p, _) in STATES.items()) + ")"
)
# The moves a session asks the user for, each with the states it starts from.
ASKS = {
    "settled": ("draft", "review"),
    "implementing": ("settled",),
    "closed": ("implementing",),
    "done": ("settled",),
    "dropped": ("draft", "review", "settled", "implementing"),
}
WORDS = ("drafting", "questions?")
# A link to a page, in either view's form: its text, its target as written,
# the ID and the anchor. A target in the other view's form is reported.
TARGET = rf"([^()\s#\[\]]*?{PREFIX}([\d.]+?)(?:\.md)?)"
PARENT = re.compile(rf"\b(Part of|Design for) \[[^\]]*\]\({TARGET}\)")
LINK = re.compile(rf"\[([^\[\]]+)\]\({TARGET}(?:#([^)\s]+))?\)")
DIR = "docs/rewrites"
VIEW = "files"
HOME_LIST = re.compile(r"(?s)(<!-- rewrites -->\n).*?(<!-- /rewrites -->)")
KINDS = {1: "Rewrites", 2: "Parts", 3: "Design pages"}
KIND = {1: "root", 2: "part", 3: "design page"}


def id_key(page_id):
    return tuple(int(n) for n in page_id.split("."))


def path_of(page_id):
    return Path(DIR, *page_id.split("."), f"{PREFIX}{page_id}.md")


def href(page_id):
    """How a page links another, in the view's form."""
    return f"{PREFIX}{page_id}" if VIEW == "wiki" else f"/{path_of(page_id).as_posix()}"


def top():
    """The page that lists the rewrites."""
    return Path("Home.md") if VIEW == "wiki" else Path(DIR, "README.md")


def anchors(text):
    out = set()
    for heading in re.findall(r"(?m)^#{1,6} (.+)$", text):
        heading = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", heading).replace("`", "")
        out.add(re.sub(r"[^\w\- ]", "", heading.lower()).replace(" ", "-"))
    return out


def either(states):
    return states[0] if len(states) == 1 else f"{', '.join(states[:-1])} or {states[-1]}"


def phrase(pages):
    ids = [PREFIX + p["id"] for p in sorted(pages, key=lambda p: id_key(p["id"]))]
    return f"{ids[0]} is" if len(ids) == 1 else f"{', '.join(ids[:-1])} and {ids[-1]} are"


def read_pages(wiki, problems):
    pages = {}
    for path in sorted((wiki / DIR).rglob(f"{PREFIX}*.md")):
        page_id = path.stem[len(PREFIX):]
        rel = path.relative_to(wiki)
        text = path.read_text()
        lines = text.splitlines()
        status = STATUS.match(lines[1]) if len(lines) > 1 else None
        if not lines or not lines[0].startswith("# ") or not status:
            problems.append(
                f"{rel}: line 1 must be '# <name>', line 2 its status line, "
                f"naming one of the states {either(list(STATES))}"
            )
            continue
        if not re.fullmatch(r"\d+(\.\d+){0,2}", page_id):
            problems.append(f"{rel}: '{page_id}' is not an ID like 1, 1.2 or 1.2.3")
            continue
        if page_id in pages:
            problems.append(f"{rel}: ID {page_id} is taken by {pages[page_id]['rel']}")
            continue
        parent = PARENT.search(lines[1])
        if rel != path_of(page_id):
            problems.append(f"{rel}: ID {page_id} belongs at {path_of(page_id)}")
        if parent and parent[2] != href(parent[3]):
            problems.append(f"{rel}: its status line links {parent[2]}, not {href(parent[3])}")
        pages[page_id] = {
            "id": page_id,
            "name": lines[0][2:].strip(),
            "state": status.lastgroup,
            "relation": parent[1] if parent else None,
            "parent": parent[3] if parent else None,
            "rel": rel,
            "text": text,
        }
    return pages


def rule_problems(pages, page, state, asking=False):
    """What keeps a page from being in a state: its kind, or the pages under it.

    A page settles only once every page under it has, a closed part has its
    design pages closed, and a done root its parts. With `asking`, the state
    is a move the session asks the user for: a part asked to implement or to
    close needs its design pages settled, and they close with it.
    """
    depth = len(id_key(page["id"]))
    if depth not in STATES[state][1]:
        return [f"a {KIND[depth]} cannot be {state}"]
    kids = [p for p in pages.values() if p["parent"] == page["id"] and p["state"] != "dropped"]
    if state == "settled" or (asking and state in ("implementing", "closed")):
        early = [k for k in kids if k["state"] in ("draft", "review")]
        if early:
            return [f"cannot be {state} while {phrase(early)} in draft or review"]
    if state == "done" or (state == "closed" and not asking):
        unfinished = [k for k in kids if k["state"] != "closed"]
        if unfinished:
            return [f"cannot be {state} while {phrase(unfinished)} not closed"]
    return []


def check_tree(pages, problems):
    for page in pages.values():
        depth = len(id_key(page["id"]))
        want = {1: None, 2: "Part of", 3: "Design for"}[depth]
        if page["relation"] != want:
            what = f"'{want} [...]({href('<ID>')})'" if want else "no parent"
            problems.append(f"{page['rel']}: its status line needs {what}")
            continue
        parent = pages.get(page["parent"]) if want else None
        if want and parent is None:
            problems.append(f"{page['rel']}: parent {PREFIX}{page['parent']} does not exist")
        elif want and parent["id"] != page["id"].rsplit(".", 1)[0]:
            problems.append(
                f"{page['rel']}: its parent is {PREFIX}{page['id'].rsplit('.', 1)[0]}, "
                f"as its ID says, not {PREFIX}{parent['id']}: a page moves by being "
                f"dropped and created again under its new parent, with the next ID there"
            )
        for problem in rule_problems(pages, page, page["state"]):
            problems.append(f"{page['rel']}: {problem}")


def links(page):
    """The page's links to pages, as (line, text, ID, anchor, target), the text on one line.

    A page puts each sentence on a line of its own and may break one after a
    clause, so a link's text can run over two lines.
    """
    text = page["text"]
    for link in LINK.finditer(text):
        name, written, target, anchor = link.groups()
        yield text.count("\n", 0, link.start()) + 1, " ".join(name.split()), target, anchor, written


def check_links(pages, problems):
    for page in pages.values():
        for n, _, target, anchor, written in links(page):
            if written != href(target):
                problems.append(f"{page['rel']}:{n}: link {written} as {href(target)}")
            elif target not in pages:
                problems.append(f"{page['rel']}:{n}: {PREFIX}{target} does not exist")
            elif anchor and anchor not in anchors(pages[target]["text"]):
                problems.append(
                    f"{page['rel']}:{n}: {PREFIX}{target} has no heading #{anchor}"
                )


def check_renames(wiki, pages, problems):
    navigation = [*wiki.rglob("_Sidebar.md"), wiki / top()]
    for sidebar in (p for p in navigation if p.exists()):
        for old, _, target, _ in LINK.findall(sidebar.read_text()):
            page = pages.get(target)
            if page is None or page["name"] == old:
                continue
            for other in pages.values():
                for n, name, linked, _, _ in links(other):
                    if linked == target and name == old:
                        problems.append(
                            f"{other['rel']}:{n}: link text '{old}' is the old name of "
                            f"{PREFIX}{target}, now '{page['name']}'"
                        )


def break_lines(wiki, pages, check, problems):
    """Puts each sentence of a page on a line of its own, with the plugin's script."""
    script = Path(__file__).resolve().parents[3] / "scripts" / "break-lines.py"
    if not script.exists() or not pages:
        return
    files = [str(wiki / p["rel"]) for p in pages.values()]
    run = subprocess.run(
        [sys.executable, str(script), *(["--check"] if check else []), "--skip", "^Status: ", *files],
        capture_output=True, text=True,
    )
    sys.stdout.write(run.stdout)
    problems.extend(line for line in run.stderr.splitlines() if line)


def children(pages, page_id):
    text = pages[page_id]["text"]
    heading = {1: "Parts", 2: "Design pages"}.get(len(id_key(page_id)))
    section = re.search(rf"(?ms)^## {heading}\n(.*?)(?=^## |^<details|\Z)", text)
    listing = section[1] if section else ""

    def position(page):
        link = rf"\]\({re.escape(href(page['id']))}[)#]"
        for rank, where in enumerate((listing, text)):
            found = re.search(link, where)
            if found:
                return (rank, found.start(), ())
        return (2, 0, id_key(page["id"]))

    return sorted((p for p in pages.values() if p["parent"] == page_id), key=position)


def entry(page):
    return f"- [{page['name']}]({href(page['id'])}), {page['state']}"


def entries(pages):
    """The entries for pages, and a comment naming the dropped ones."""
    shown = [entry(p) for p in pages if p["state"] != "dropped"]
    dropped = [PREFIX + p["id"] for p in pages if p["state"] == "dropped"]
    return shown, [f"<!-- dropped: {', '.join(dropped)} -->"] if dropped else []


def page_sidebar(pages, page):
    lines = ["**Top:** [Home](Home)"]
    if page["parent"]:
        parent = pages[page["parent"]]
        lines += ["", f"**Up:** [{parent['name']}]({href(parent['id'])})"]
    kids = children(pages, page["id"])
    shown, hidden = entries(kids)
    if shown:
        lines += ["", f"### {KINDS[len(id_key(kids[0]['id']))]}", "", *shown]
    if hidden:
        lines += ["", *hidden]
    return "\n".join(lines + [""])


def write(path, content):
    if not path.exists() or path.read_text() != content:
        path.write_text(content)
        print(f"wrote {path}")


def unlanded(wiki, rel):
    """Whether the page in the clone differs from the page on the default branch.

    It compares content rather than ancestry, since a change that landed
    through a squash merge leaves the branch's own commits off the default
    branch.
    """
    run = subprocess.run(["git", "-C", str(wiki), "diff", "--quiet", "origin/HEAD", "--", str(rel)],
                         capture_output=True, text=True)
    return run.returncode != 0


def title_problem(wiki, pages, page_id, word):
    """Why a stage word does not fit the page, or None if it does."""
    if not re.fullmatch(r"\d+(\.\d+){0,2}", page_id):
        return f"'{page_id}' is not an ID like 1, 1.2 or 1.2.3"
    name, page = f"{PREFIX}{page_id}", pages.get(page_id)
    state, asking = word.removesuffix("?"), word.endswith("?")
    if word in WORDS:
        if page and page["state"] in ("closed", "done", "dropped"):
            return f"{name} is {page['state']}, and a {page['state']} page is not edited"
        return None
    if state not in STATES or (asking and state not in ASKS):
        words = [*WORDS, *STATES, *(f"{s}?" for s in ASKS)]
        return f"'{word}' is not a stage word; use {either(words)}"
    if page is None:
        return f"{name} is not in the clone"
    if asking:
        if page["state"] not in ASKS[state]:
            return (f"{name} is {page['state']}, and {word} asks for a move from "
                    f"{either(ASKS[state])}")
        problems = rule_problems(pages, page, state, asking=True)
        return f"{name} {problems[0]}" if problems else None
    if page["state"] != state:
        return f"{name} is {page['state']} in the clone, not {state}"
    if unlanded(wiki, page["rel"]):
        return f"{name} has changes not landed on the default branch yet: land them first, or use drafting"
    return None


def tree(pages, page_id, depth):
    """The entries under a page, indented by depth, for the files view's list."""
    shown, hidden = entries(children(pages, page_id))
    out = []
    for line in shown:
        out.append("  " * depth + line)
        kid = re.search(r"Rewrite-([\d.]+?)(?:\.md)?\)", line)[1]
        out += tree(pages, kid, depth + 1)
    return out + ["  " * depth + h for h in hidden]


def listing(pages, roots, nested):
    live = [r for r in roots if r["state"] != "dropped"]
    blocks = []
    for heading, group in (("Open", [r for r in live if r["state"] != "done"]),
                           ("Done", [r for r in live if r["state"] == "done"])):
        lines = []
        for root in group:
            lines.append(entry(root))
            if nested:
                lines += tree(pages, root["id"], 1)
        blocks += [f"## {heading}", "", *(lines or ["None."]), ""]
    _, hidden = entries(roots)
    return "\n".join(blocks + ([*hidden, ""] if hidden else []))


def write_navigation(wiki, pages, top_text):
    roots = sorted((p for p in pages.values() if p["parent"] is None), key=lambda p: id_key(p["id"]))
    if VIEW == "wiki":
        wanted = {
            wiki / path_of(page["id"]).parent / "_Sidebar.md": page_sidebar(pages, page)
            for page in pages.values()
        }
        for path, content in wanted.items():
            write(path, content)
        for stale in (wiki / DIR).rglob("_Sidebar.md"):
            folder = stale.parent.relative_to(wiki / DIR).parts
            if stale not in wanted and folder and all(p.isdigit() for p in folder):
                stale.unlink()
                print(f"removed {stale}")
        shown, hidden = entries(roots)
        root = wiki / "_Sidebar.md"
        root_text = root.read_text() if root.exists() else "<!-- rewrites -->\n<!-- /rewrites -->\n"
        if not HOME_LIST.search(root_text):
            root_text = root_text.rstrip("\n") + "\n\n<!-- rewrites -->\n<!-- /rewrites -->\n"
        listed = "\n".join(["### Rewrites", "", *shown, *([""] + hidden if hidden else []), ""])
        write(root, HOME_LIST.sub(lambda m: m[1] + listed + m[2], root_text))
    text = listing(pages, roots, nested=VIEW == "files")
    write(wiki / top(), HOME_LIST.sub(lambda m: m[1] + text + m[2], top_text))


def main(argv):
    global DIR, VIEW
    args = argv[1:]
    try:
        for flag in ("--dir", "--view"):
            i = args.index(flag)
            value = args.pop(i + 1)
            args.pop(i)
            if flag == "--dir":
                DIR = value.strip("/") or "."
            else:
                VIEW = value
    except (ValueError, IndexError):
        sys.exit(__doc__)
    flags = args[1:]
    titling = len(flags) == 3 and flags[0] == "--title"
    if VIEW not in ("files", "wiki") or not args or not (
            titling or flags in ([], ["--list"], ["--check"])):
        sys.exit(__doc__)
    wiki = Path(args[0])
    problems = []
    pages = read_pages(wiki, problems)

    if titling:
        _, page_id, word = flags
        own = [p for p in problems if p.startswith(f"{path_of(page_id)}:")]
        problem = own[0] if own else title_problem(wiki, pages, page_id, word)
        if problem:
            print(problem, file=sys.stderr)
            return 1
        print(f"Rewrite {page_id}: {word}")
        return 0

    check_tree(pages, problems)
    check_links(pages, problems)
    check_renames(wiki, pages, problems)
    top_path = wiki / top()
    if VIEW == "files" and not top_path.exists() and not flags:
        top_path.parent.mkdir(parents=True, exist_ok=True)
        top_path.write_text("# Rewrites\n\n<!-- rewrites -->\n<!-- /rewrites -->\n")
        print(f"wrote {top_path}")
    top_text = top_path.read_text() if top_path.exists() else ""
    if not HOME_LIST.search(top_text):
        problems.append(f"{top()}: needs the markers <!-- rewrites --> and <!-- /rewrites -->")
    elif not pages and PREFIX in HOME_LIST.search(top_text)[0]:
        problems.append(f"{top()} lists rewrites, and no page is under {DIR}/: is --dir right?")

    if flags == ["--check"]:
        break_lines(wiki, pages, True, problems)
    elif not flags and not problems:
        break_lines(wiki, pages, False, problems)
        pages = read_pages(wiki, [])

    if flags == ["--list"]:
        for page in sorted(pages.values(), key=lambda p: id_key(p["id"])):
            print(f"{page['id']}\t{page['state']}\t{page['parent'] or '-'}\t{page['name']}")
    elif not flags and not problems:
        write_navigation(wiki, pages, top_text)

    for problem in problems:
        print(problem, file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
