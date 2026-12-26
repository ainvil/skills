#!/usr/bin/env python3
"""Check the titles and bodies that gh posts to GitHub against the writing
habits before they are posted. If a text breaks one, gh does not run, and
the findings tell the agent what to rewrite before it runs the command
again. The check reads the texts that issue and pr create, edit, comment
and close, pr review, and release create and edit take by flag, and the
title and body fields of gh api. A text that gh makes up itself, as
pr create --fill does from the commits, goes unchecked.

The check sits where the shell hands the text to gh. Run with --path as a
SessionStart hook, the script adds a line to $CLAUDE_ENV_FILE. Claude Code
runs that file before every Bash command. The line puts ../shims first on
PATH, so every gh call reaches the stand-in in that directory. The
stand-in runs this script with --gh and gh's arguments. By then the shell
has resolved variables, heredocs and command substitutions, so the script
reads the title and the body from gh's own flags and the files and stdin
that they name. It parses no shell.

The checks run in order:
1. Mechanical, without a model: a title or a sentence that opens on a
   lower-case word or inline code (case-audit.py), and a paragraph
   hard-wrapped over lines. A finding here stops the call.
2. The writing habits that need judgement: a model, the judge, checks the
   text against the catalogue of the plugin's writing skill
   (skills/writing/references), and reports only clear violations, each
   with the sentence and a rewrite.

If the check cannot run (no catalogue, no claude CLI, a timeout), gh runs
with a note on stderr: the check must never be what keeps a post from
GitHub.

GH_PROSE_CLAUDE names the claude command to judge with (default: claude),
GH_PROSE_MODEL the model (default: the standard tier of models.yml,
sonnet). The plugin's extension marks a pi session with
PI_CODING_AGENT=true. Under pi, the judge is `pi -p` instead, and
GH_PROSE_PI names the command. It uses the standard tier that the extension
resolved for the session's provider, or pi's default model if there is
none.

Run as `gh-prose-check.py --draft <gh args>`, it checks the text that gh
would post with those arguments, as the stand-in does, but does not run gh.
A skill runs it on a draft before it posts the draft, so that the hook does
not refuse the post later. The judge is not deterministic, so a text that
passed can still draw a finding when it is posted. With findings it prints
them and exits 1; without, it prints "clean" and exits 0; if it cannot run,
it says why and exits 2.

Run by hand as `gh-prose-check.py --diff <repo> <base> [<message file>]`,
it checks a change to a repo instead. It reads the lines that the working
tree adds since its merge base with <base>, committed or not, and the
commit message if one is given. The case check reads only the comments of
a code file, skips the frontmatter of a Markdown file, and reads no symlink.
The hard-wrap check does not run, since source files keep one sentence per
line. If the case check finds something, the judge does not run. Otherwise
the judge runs three times in parallel. A finding counts only if at least
two runs report it, because the judge's verdicts on the same text vary from
run to run. With findings it prints them and exits 1; without, it prints
"clean" and exits 0; if it cannot run, it says why and exits 2.

Run as `gh-prose-check.py --diff-mechanical <repo> <base>`, it runs only the
case check on the change, and never the judge. Two runs on the same change
then give the same verdict, so the merge queue can fail a PR on it.
The output and the exit codes are those of --diff."""

import difflib
import glob
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

from git_path import unquote

PLUGIN = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOGUE = os.path.join(PLUGIN, "skills/writing/references")
CASE_AUDIT = os.path.join(PLUGIN, "scripts/case-audit.py")
SHIMS = os.path.join(PLUGIN, "shims")


def load(name):
    """A script of the plugin, loaded as a module."""
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), os.path.join(PLUGIN, "scripts", name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


JOIN_LINES = load("join-lines")
PI = os.environ.get("PI_CODING_AGENT") == "true"


def standard_model():
    """The standard tier's model. Under Claude Code it is Claude Code's
    alias; under pi it is the model that the extension resolved (NVL_MODELS),
    or "" if there is none."""
    if not PI:
        return "sonnet"
    try:
        return json.loads(os.environ.get("NVL_MODELS") or "{}").get("standard") or ""
    except ValueError:
        return ""


MODEL = os.environ.get("GH_PROSE_MODEL") or standard_model()
# At low effort the judge finds about as much as at the highest one, in seconds
# instead of minutes.
EFFORT = "low"
# The judge sees neither the code nor the page that a sentence came from, so it
# cannot judge these habits.
UNSEEN = ("coined-term", "borrowed-phrasing")
# The parts of a habit's entry that the judge reads: its heading and these
# paragraphs. With the whole entry it finds no more, and it flags more sentences
# that are fine.
ENTRY_PARTS = ("# ", "**What the writer does.**", "**Examples.**", "**Not this habit.**")

# How the claude CLI words a missing or expired sign-in.
SIGN_IN = re.compile(r"authenticat|not logged in|/login|invalid api key|401", re.I)


def read_file(path):
    try:
        with open(os.path.expanduser(path)) as f:
            return f.read()
    except OSError:
        return ""


GH_TEXT = ("the title and the body of a post to GitHub. "
           "A script has already checked how each sentence starts and how each paragraph breaks over lines")
DIFF_TEXT = ("a change to the source of Claude Code skills: the lines it adds to each file, and its commit message. "
             "Judge the prose only: Markdown text, comments, and messages that a person or a model reads. "
             "Leave code, template tags such as {% block %}, and frontmatter keys alone")


# Pi has no structured output, so the prompt asks for the JSON.
ANSWER = """
Answer with one JSON object and nothing else, of the form
{"findings": [{"habit": "<ID>", "sentence": "<the sentence>", "rewrite": "<the rewrite>"}]}."""


def catalogue():
    """The habits' entries, as the judge reads them."""
    entries = []
    for path in sorted(glob.glob(os.path.join(CATALOGUE, "habits", "*.md"))):
        if os.path.splitext(os.path.basename(path))[0] not in UNSEEN:
            parts = re.split(r"\n\n(?=\*\*)", read_file(path).strip())
            entries.append("\n\n".join(p for p in parts if p.startswith(ENTRY_PARTS)))
    return "\n\n".join(entries)


def judge(sections, what, timeout=150):
    """The writing habits, judged by a model. The argument sections maps an
    opening tag, attributes included, to its text. The judge gets no tools.
    Returns (findings, error)."""
    habits = catalogue()
    if not habits:
        return [], "the writing skill's catalogue is not installed"
    texts = "\n\n".join(f"<{tag}>\n{text}\n</{tag.split()[0]}>" for tag, text in sections.items())
    # As the system prompt, the rules and the catalogue replace the harness's own
    # instructions, and the next run reads them from the prompt cache.
    rules = f"""You check {what}.
Report clear violations of the writing habits in the catalogue: a sentence that a careful reader would have to read twice because of one of these habits.
Do not report matters of taste, code, commands, quotations, names, or anything the habit's "Not this habit" excludes.
For each violation give the habit's ID, the sentence as it stands, and a rewrite that keeps its meaning, facts and links.
If there are none, return an empty list.{ANSWER if PI else ""}

<catalogue>
{habits}
</catalogue>"""
    if PI:
        # The judge gets nothing of the session: no extensions (this plugin's
        # included), no skills, no context files, no saved session.
        cmd = [os.environ.get("GH_PROSE_PI", "pi"), "-p", "--system-prompt", rules, "--thinking", EFFORT,
               "--no-tools", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-context-files",
               "--no-mcp", "--no-session", *(["--model", MODEL] if MODEL else []), "Judge the text above."]
    else:
        schema = {"type": "object", "required": ["findings"], "properties": {"findings": {"type": "array", "items": {
            "type": "object", "required": ["habit", "sentence", "rewrite"], "properties": {
                "habit": {"type": "string"}, "sentence": {"type": "string"}, "rewrite": {"type": "string"}}}}}}
        cmd = [os.environ.get("GH_PROSE_CLAUDE", "claude"), "-p", "--system-prompt", rules, "--model", MODEL,
               "--tools", "", "--setting-sources", "", "--no-session-persistence",
               "--output-format", "json", "--json-schema", json.dumps(schema)]
    # The judge inherits the effort that the user set for their sessions with
    # this variable, and the variable overrides the flag --effort.
    env = {**os.environ, "CLAUDE_CODE_EFFORT_LEVEL": EFFORT}
    try:
        # From an empty directory, so that the model reads no CLAUDE.md that the
        # checked change may add: in CI that change is untrusted.
        with tempfile.TemporaryDirectory() as empty:
            r = subprocess.run(cmd, input=texts, capture_output=True, text=True, errors="surrogateescape",
                               timeout=timeout, cwd=empty, env=env)
        if PI:
            # Pi prints the model's answer as text, with the JSON object in it.
            if r.returncode != 0:
                return [], f"pi failed: {(r.stderr.strip() or 'no reason given')[:300]}"
            out = r.stdout
            return json.loads(out[out.index("{"):out.rindex("}") + 1])["findings"], None
        data = json.loads(r.stdout)
        if data.get("is_error"):
            reason = data.get("result") or "no reason given"
            if SIGN_IN.search(reason):
                return [], (f"the claude CLI that the check starts is not signed in ({reason}). "
                            "It has a sign-in of its own, which a session of the Claude desktop app does not pass on; "
                            "sign it in once with `claude auth login` in a terminal, or set GH_PROSE_CLAUDE "
                            "to a command that is signed in")
            return [], f"the claude CLI failed: {reason}"
        return data["structured_output"]["findings"], None
    except FileNotFoundError:
        return [], f"the {'pi' if PI else 'claude CLI'} is not on PATH"
    except subprocess.TimeoutExpired:
        return [], f"the model took longer than {timeout} s"
    except Exception as e:
        return [], f"the model's answer could not be read ({type(e).__name__})"


def git(repo, *args):
    # A path can hold bytes that are not UTF-8.
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, errors="surrogateescape",
                          check=True).stdout


def added_lines(repo, base):
    """The lines that the working tree adds since its merge base with base, by
    file, as (line number, text) pairs."""
    since = git(repo, "merge-base", base, "HEAD").strip()
    added, path, n = {}, None, 0
    for line in git(repo, "diff", "-U0", "--no-color", "--no-ext-diff", since).splitlines():
        if line.startswith("+++ "):
            path = unquote(line[4:])
            path = path[2:] if path.startswith("b/") else None
        elif line.startswith("@@ "):
            n = int(re.match(r"@@ -\S+ \+(\d+)", line).group(1))
        elif line.startswith("+") and path:
            added.setdefault(path, []).append((n, line[1:]))
            n += 1
    for path in git(repo, "ls-files", "--others", "--exclude-standard", "-z").split("\0")[:-1]:
        if os.path.islink(os.path.join(repo, path)):
            continue
        try:
            text = read_file(os.path.join(repo, path))
        except UnicodeDecodeError:
            continue
        if text and "\0" not in text:
            added[path] = list(enumerate(text.splitlines(), 1))
    return {p: l for p, l in added.items() if not p.endswith(("package-lock.json", ".lock"))}


def case_check(targets, env=None):
    """Runs case-audit.py on the files in targets, which maps each path to a
    pair: the name to report it by, and the line numbers to keep, or None for
    all. Returns the findings, and None or the failure that case-audit.py
    reported, with its exit code and its stderr."""
    env = {**(os.environ if env is None else env), "PYTHONIOENCODING": "utf-8:surrogateescape"}
    r = subprocess.run(["python3", CASE_AUDIT, *targets], capture_output=True, text=True, errors="surrogateescape",
                       timeout=60, env=env)
    last = r.stdout.strip().splitlines()[-1:] if r.stdout.strip() else []
    if r.returncode > 1 or not last or not re.fullmatch(r"clean|\d+ candidate\(s\)", last[0]):
        return [], f"case-audit.py exited with {r.returncode}: {r.stderr.strip() or 'no output on stderr'}"
    findings = []
    for hit in r.stdout.splitlines():
        m = re.match(r"(.*):(\d+): \[([^\]]+)\] (.*)", hit)
        if not m or m.group(1) not in targets:
            continue
        name, keep = targets[m.group(1)]
        if keep is None or int(m.group(2)) in keep:
            where = f"{name}: o" if name else "O"
            findings.append(f"{where}pens on a lower-case word or inline code ({m.group(3)}): \"{m.group(4)[:100]}\"")
    return findings, None


# How often the check of a change runs the judge, and how many of those runs
# must report a finding for it to count.
RUNS, AGREE = 3, 2


def agreed(runs, judged):
    """The findings that at least AGREE of the runs report, once each. Two
    findings are on the same sentence when the letters of one quote hold the
    other's, since one run may quote a whole sentence and another a part. A
    finding whose sentence is not in the judged text does not count: the judge
    has quoted an example from the catalogue as if the change held it."""
    same = lambda a, b: a in b or b in a
    runs = [[(letters(f["sentence"]), f) for f in run if letters(f["sentence"]) and letters(f["sentence"]) in judged]
            for run in runs]
    kept = []
    for run in runs:
        for key, f in run:
            votes = sum(any(same(key, k) for k, _ in other) for other in runs)
            if votes >= AGREE and not any(same(key, k) for k, _ in kept):
                kept.append((key, f))
    return [f for _, f in kept]


def letters(text):
    """The text's letters and digits alone, in lower case. A sentence that spans
    lines of a comment matches its quote after the comment markers are gone."""
    return re.sub(r"[^0-9a-z]", "", text.lower())


def check_diff(repo, base, message_file=None, mechanical_only=False):
    """Checks the lines that a change adds, and its commit message if one is
    given. With mechanical_only, the judge does not run."""
    sys.stdout.reconfigure(errors="surrogateescape")
    try:
        added = added_lines(repo, base)
    except (subprocess.CalledProcessError, FileNotFoundError) as e:
        print(f"The prose check could not read the change: {getattr(e, 'stderr', '') or e}".strip())
        return 2
    message = ""
    if message_file:
        try:
            with open(os.path.expanduser(message_file)) as f:
                message = f.read()
        except OSError as e:
            print(f"The prose check could not read the commit message at {message_file}: {e.strerror}.")
            return 2
    if not added and not message.strip():
        print("clean")
        return 0
    with tempfile.TemporaryDirectory() as tmp:
        # The case check reads each file where it is, so that it keeps its type and
        # the lines around the change, and reports only the lines the change adds.
        # It reads regular files only: a symlink in the change could point it at
        # any file on the machine, and it prints the lines it flags.
        targets = {}
        for p, lines in added.items():
            full = os.path.join(repo, p)
            if os.path.isfile(full) and not os.path.islink(full):
                targets[full] = (p, {n for n, _ in lines})
        if message.strip():
            copy = os.path.join(tmp, "commit-message")
            with open(copy, "w") as f:
                f.write(message)
            # The case check skips a conventional subject, as it skips such a title.
            body = set(range(2, len(message.splitlines()) + 1))
            targets[copy] = ("commit message", body if CONVENTIONAL.match(message) else None)
        # Nor does it get the credentials that the judge needs.
        env = {k: v for k, v in os.environ.items()
               if not k.startswith(("ANTHROPIC_", "CLAUDE_CODE_OAUTH", "ACTIONS_ID_TOKEN"))}
        findings, error = case_check(targets, env)
    if error:
        print(f"The case check failed: {error}")
        return 2
    if findings:
        # The judge costs a model call, and the author changes the text anyway, so
        # its verdict would not matter.
        for f in findings:
            print("- " + f)
        if not mechanical_only:
            print("The writing habits were not judged. Fix these first, then run the check again.")
        return 1
    if mechanical_only:
        print("clean")
        return 0
    sections = {"file path=\"" + p + "\"": "\n".join(t for _, t in l) for p, l in added.items()}
    if message.strip():
        sections["commit-message"] = message
    with ThreadPoolExecutor(RUNS) as pool:
        results = list(pool.map(lambda _: judge(sections, DIFF_TEXT), range(RUNS)))
    answers = [found for found, err in results if err is None]
    error = next((err for _, err in results if err), None) if len(answers) < AGREE else None
    habits = agreed(answers, letters("\n".join(sections.values()))) if not error else []
    findings += [f"`{f['habit']}`: \"{f['sentence']}\" → \"{f['rewrite']}\"" for f in habits]
    for f in findings:
        print("- " + f)
    if error:
        print(f"The writing habits could not be judged: {error}.")
        return 2
    if not findings:
        print("clean")
    return 1 if findings else 0


# The gh commands that post a text, by their first two words.
POSTS = {("issue", "create"), ("issue", "edit"), ("issue", "comment"), ("pr", "create"), ("pr", "edit"),
         ("pr", "comment"), ("pr", "review"), ("release", "create"), ("release", "edit")}
# Their flags that carry a text, or name a file that holds one.
TEXT_FLAGS = {"--title": "title", "-t": "title", "--body": "body", "-b": "body", "--notes": "body", "-n": "body",
              "--body-file": "file", "--notes-file": "file", "-F": "file"}
# The commands that post a comment as they close, and their flags for it.
CLOSES = {("issue", "close"), ("pr", "close")}
CLOSE_FLAGS = {"--comment": "body", "-c": "body"}
# The flags of gh api that carry a field, and the fields that hold a text.
API_FIELDS = {"-f": False, "--raw-field": False, "-F": True, "--field": True}
API_TEXTS = ("title", "body")
# A conventional title or commit subject, such as "fix(parser): read empty
# files", opens on a lower-case type on purpose.
CONVENTIONAL = re.compile(r"^[a-z]+(?:\([^)]*\))?!?: ")


# The short flags of the commands in POSTS that take no value, which gh lets an
# argument group before a flag that takes one, as in "-dt <title>".
SWITCHES = set("dfpw")


def flag_values(args, flags):
    """Each (flag, value) in args for the flags given, in the forms that gh
    takes: "--flag value", "--flag=value", "-f value", "-fvalue", and a group
    of switches before the flag, as in "-df value"."""
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--":
            break
        name, eq, value = a.partition("=")
        if eq and name.startswith("--"):
            if name in flags:
                yield name, value
            i += 1
            continue
        if a.startswith("-") and not a.startswith("--"):
            # The switches that open the group, then the first flag that takes a value.
            j = 1
            while j < len(a) and a[j] in SWITCHES and "-" + a[j] not in flags:
                j += 1
            flag = "-" + a[j:j + 1]
            if j < len(a) and flag in flags:
                rest = a[j + 1:].removeprefix("=")
                if rest:
                    yield flag, rest
                elif i + 1 < len(args):
                    yield flag, args[i + 1]
                    i += 1
        elif a in flags and i + 1 < len(args):
            yield a, args[i + 1]
            i += 1
        i += 1


class Stdin:
    """The stdin that gh would read, read once, when a flag names it."""
    data = None

    @classmethod
    def read(cls):
        if cls.data is None:
            cls.data = sys.stdin.buffer.read()
        return cls.data.decode("utf-8", "replace")


class Unreadable(Exception):
    """A file that the draft check cannot read, or a draft on stdin."""


def from_file(path, draft=False):
    """The text of a file that a flag names. The draft check does not read
    stdin, because the post that follows needs it. The draft check fails on a
    file that it cannot read. The hook leaves that failure to gh."""
    if not draft:
        return Stdin.read() if path == "-" else read_file(path)
    if path == "-":
        raise Unreadable("the draft check does not read stdin, which gh needs for the post; give the draft as a file")
    try:
        with open(os.path.expanduser(path)) as f:
            return f.read()
    except OSError as e:
        raise Unreadable(f"the draft check could not read {path}: {e.strerror}")


def posted_texts(args, draft=False):
    """The titles and the bodies that a call of gh with args posts."""
    titles, bodies = [], []
    words = [a for a in args if not a.startswith("-")][:2]
    if tuple(words) in POSTS | CLOSES:
        flags = TEXT_FLAGS if tuple(words) in POSTS else CLOSE_FLAGS
        for flag, value in flag_values(args, flags):
            kind = flags[flag]
            if kind == "title":
                titles.append(value)
            else:
                bodies.append(from_file(value, draft) if kind == "file" else value)
    elif words[:1] == ["api"]:
        for flag, value in flag_values(args, {**API_FIELDS, "--input": None}):
            if flag == "--input":
                try:
                    data = json.loads(from_file(value, draft))
                except ValueError:
                    continue
                if isinstance(data, dict):
                    for key in API_TEXTS:
                        if isinstance(data.get(key), str):
                            (titles if key == "title" else bodies).append(data[key])
                    # A review's comments on lines.
                    bodies += [c["body"] for c in data.get("comments") or []
                               if isinstance(c, dict) and isinstance(c.get("body"), str)]
                continue
            key, eq, v = value.partition("=")
            if not eq or key not in API_TEXTS:
                continue
            if API_FIELDS[flag] and v.startswith("@"):
                v = from_file(v[1:], draft)
            (titles if key == "title" else bodies).append(v)
    return [t for t in titles if t.strip()], [b for b in bodies if b.strip()]


def hard_wraps(body):
    """The first line of each paragraph that is broken over lines. GitHub
    turns every line break into a break in what it renders, and join-lines.py
    joins the lines that GitHub would break."""
    lines = body.split("\n")
    joined = JOIN_LINES.join_lines(body).split("\n")
    return [f"Breaks a paragraph over lines, which GitHub renders as line breaks: \"{lines[i1].strip()[:80]}\""
            for op, i1, _, _, _ in difflib.SequenceMatcher(None, lines, joined, autojunk=False).get_opcodes()
            if op in ("replace", "delete")]


def mechanical(titles, bodies):
    """The findings that need no model, and None or the reason the case
    check failed."""
    text = "\n\n".join([f"# {t}" for t in titles if not CONVENTIONAL.match(t)] + bodies)
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "text.md")
        with open(path, "w") as f:
            f.write(text)
        findings, error = case_check({path: ("", None)})
    for body in bodies:
        findings += hard_wraps(body)
    return findings, error


def real_gh():
    """The gh that the stand-in stands for: the first on PATH that is not a
    stand-in. PATH can hold the stand-ins of several copies of the plugin, and
    each would call the other without end if it skipped only its own. A
    stand-in's directory has this script at ../scripts."""
    path = [d for d in os.environ.get("PATH", "").split(os.pathsep)
            if not os.path.exists(os.path.join(d, "../scripts/gh-prose-check.py"))]
    return shutil.which("gh", path=os.pathsep.join(path))


def run_gh(args):
    gh = real_gh()
    if not gh:
        print("gh: command not found", file=sys.stderr)
        sys.exit(127)
    if Stdin.data is None:
        os.execv(gh, [gh, *args])
    sys.exit(subprocess.run([gh, *args], input=Stdin.data).returncode)


def check_posted(titles, bodies):
    """The findings on the titles and the bodies that gh posts, and None or the
    reason the check could not run."""
    try:
        findings, error = mechanical(titles, bodies)
        if not findings:
            sections = {**{f'title n="{i}"': t for i, t in enumerate(titles, 1)},
                        **{f'body n="{i}"': b.rstrip("\n") for i, b in enumerate(bodies, 1)}}
            # The judge's timeout of 90 s fits within the 2 minutes that a Bash call has by default.
            habits, judged = judge(sections, GH_TEXT, timeout=90)
            findings = [f"`{f['habit']}`: \"{f['sentence']}\" → \"{f['rewrite']}\"" for f in habits]
            error = error or judged
        return findings, error
    except Exception as e:
        return [], f"{type(e).__name__}: {e}"


def check_draft(args):
    """Checks the text that gh would post with args, as the stand-in does, but
    does not run gh. A skill runs this on a draft before it posts the draft."""
    try:
        titles, bodies = posted_texts(args, draft=True)
    except Unreadable as e:
        print(f"The prose check could not run: {e}.")
        return 2
    except Exception as e:
        print(f"The prose check could not read the text: {type(e).__name__}: {e}.")
        return 2
    if not titles and not bodies:
        print("These gh arguments do not post any text, so there is nothing to check.")
        return 2
    findings, error = check_posted(titles, bodies)
    for f in findings:
        print("- " + f)
    if findings:
        return 1
    if error:
        print(f"The writing habits could not be judged: {error}.")
        return 2
    print("clean")
    return 0


def check_gh(args):
    """Runs gh with args, unless the text it posts breaks a writing habit."""
    try:
        titles, bodies = posted_texts(args)
    except Exception as e:
        titles, bodies, findings, error = [], [], [], f"{type(e).__name__}: {e}"
    else:
        if not titles and not bodies:
            run_gh(args)
        findings, error = check_posted(titles, bodies)
    if findings:
        print("gh did not run: the text for GitHub breaks the writing habits (the writing skill has each habit's entry). "
              "Rewrite these sentences, keeping their meaning, then run the command again:\n- " + "\n- ".join(findings),
              file=sys.stderr)
        sys.exit(1)
    if error:
        print(f"The writing check for GitHub could not run: {error}. The text was posted unchecked; "
              "check it with /writing check and edit the post if needed.", file=sys.stderr)
    run_gh(args)


def put_on_path():
    """As a SessionStart hook: puts the stand-in for gh first on PATH for every
    Bash command, through the file that Claude Code runs before each one."""
    env_file = os.environ.get("CLAUDE_ENV_FILE")
    if not env_file:
        return
    quoted = "'" + SHIMS.replace("'", "'\\''") + "'"
    with open(env_file, "a") as f:
        f.write(f'case ":$PATH:" in *:{quoted}:*) ;; *) export PATH={quoted}:"$PATH" ;; esac\n')


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--gh":
        check_gh(sys.argv[2:])
    elif len(sys.argv) > 1 and sys.argv[1] == "--path":
        put_on_path()
    elif len(sys.argv) > 1 and sys.argv[1] == "--diff" and len(sys.argv) in (4, 5):
        sys.exit(check_diff(*sys.argv[2:]))
    elif len(sys.argv) > 1 and sys.argv[1] == "--diff-mechanical" and len(sys.argv) == 4:
        sys.exit(check_diff(*sys.argv[2:], mechanical_only=True))
    elif len(sys.argv) > 2 and sys.argv[1] == "--draft":
        sys.exit(check_draft(sys.argv[2:]))
    else:
        print("usage: gh-prose-check.py --diff <repo> <base> [<message file>] | "
              "--diff-mechanical <repo> <base> | --draft <gh args> | --gh <gh args> | --path")
        sys.exit(2)


if __name__ == "__main__":
    main()
