#!/usr/bin/env python3
"""PreToolUse hook: check every text that goes to GitHub against the
writing habits before it is posted, and refuse the call with the findings
when it breaks one, so that the agent rewrites the text and posts again.

It reads the hook's JSON on stdin. A Bash call that may post a text with gh
goes to a model, the judge, as it stands. The judge finds the titles and the
bodies that the command posts, and reads the files that it takes them from.
It checks them against the catalogue of the plugin's writing skill
(skills/writing/references), and reports only clear violations, each with the
sentence and a rewrite. It also reports a title or a sentence that opens on a
lower-case word or inline code, and a paragraph hard-wrapped over lines.

If the check cannot run (no catalogue, no claude CLI, a timeout), the call
goes through with a note to the agent: the check must never be what keeps a
post from GitHub.

GH_PROSE_CLAUDE names the claude command to judge with (default: claude),
GH_PROSE_MODEL the model (default: the standard tier of models.yml,
sonnet). The plugin's extension marks a pi session with
PI_CODING_AGENT=true. Under pi, the judge is `pi -p` instead, and
GH_PROSE_PI names the command. It uses the standard tier that the extension
resolved for the session's provider, or pi's default model if there is
none.

Run by hand as `gh-prose-check.py --diff <repo> <base> [<message file>]`,
it checks a change to a repo instead. It reads the lines that the working
tree adds since its merge base with <base>, committed or not, and the
commit message if one is given. The case check reads only the comments of
a code file, skips the frontmatter of a Markdown file, and reads no symlink.
The hard-wrap check does not run, since source files keep one sentence per
line. The judge runs three times in parallel. A finding counts only if at
least two runs report it, because the judge's verdicts on the same text
vary from run to run. If one run alone decided the check, it could pass
locally and fail in the merge queue. With findings it prints them and
exits 1; without, it prints "clean" and exits 0; if it cannot run, it says
why and exits 2."""

import glob
import json
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

PLUGIN = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOGUE = os.path.join(PLUGIN, "skills/writing/references")
CASE_AUDIT = os.path.join(PLUGIN, "scripts/case-audit.py")
PI = os.environ.get("PI_CODING_AGENT") == "true"


def standard_model():
    """The standard tier's model. Under Claude Code it is Claude Code's
    alias; under pi it is the model that the extension resolved (WF_MODELS),
    or "" if there is none."""
    if not PI:
        return "sonnet"
    try:
        return json.loads(os.environ.get("WF_MODELS") or "{}").get("standard") or ""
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

# A line of a shell command that may post a text to GitHub.
POST = re.compile(r"""\bgh\s+(?:
    (?:(?:issue|pr)\s+(?:create|edit|comment|review)|release\s+(?:create|edit))\b
        (?:\\\n|[^\n|])*?\s(?:--title|--body|--notes|-[tbnF])\b
  | api\b (?:\\\n|[^\n|])*?(?:--input\b|\b(?:title|body)=))""", re.X)
# How the claude CLI words a missing or expired sign-in.
SIGN_IN = re.compile(r"authenticat|not logged in|/login|invalid api key|401", re.I)


def out(decision=None, reason=None, context=None):
    spec = {"hookEventName": "PreToolUse"}
    if decision:
        spec["permissionDecision"] = decision
        spec["permissionDecisionReason"] = reason
    if context:
        spec["additionalContext"] = context
    print(json.dumps({"hookSpecificOutput": spec}))
    sys.exit(0)


def read_file(path):
    try:
        with open(os.path.expanduser(path)) as f:
            return f.read()
    except OSError:
        return ""


GH_TEXT = """the text that a shell command is about to post to GitHub with gh.
Find the titles, bodies and comments that the command posts. If it takes one from a file, read that file, unless the command writes the file itself.
Judge nothing else in the command: a script, the text of another command or a commit message is not posted. If the command posts no text, return an empty list.
Report each title, sentence or list item that opens on a lower-case word or on inline code, as the habit `sentence-start`. A title such as "fix(parser): read empty files" is fine.
Report each paragraph that is broken over several lines, as the habit `hard-wrap`"""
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


def judge(sections, what, read=False):
    """The writing habits, judged by a model. The argument sections maps an
    opening tag, attributes included, to its text. With read, the judge may
    read files.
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
        # The judge gets nothing of the session: no extensions (this hook's
        # included), no skills, no context files, no saved session.
        tools = ["--tools", "read"] if read else ["--no-tools"]
        cmd = [os.environ.get("GH_PROSE_PI", "pi"), "-p", "--system-prompt", rules, "--thinking", EFFORT,
               *tools, "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-context-files",
               "--no-mcp", "--no-session", *(["--model", MODEL] if MODEL else []), "Judge the text above."]
    else:
        schema = {"type": "object", "required": ["findings"], "properties": {"findings": {"type": "array", "items": {
            "type": "object", "required": ["habit", "sentence", "rewrite"], "properties": {
                "habit": {"type": "string"}, "sentence": {"type": "string"}, "rewrite": {"type": "string"}}}}}}
        tools = ["--tools", "Read", "--allowedTools", "Read"] if read else ["--tools", ""]
        cmd = [os.environ.get("GH_PROSE_CLAUDE", "claude"), "-p", "--system-prompt", rules, "--model", MODEL,
               *tools, "--setting-sources", "", "--no-session-persistence",
               "--output-format", "json", "--json-schema", json.dumps(schema)]
    # The judge inherits the effort that the user set for their sessions with
    # this variable, and the variable overrides the flag --effort.
    env = {**os.environ, "CLAUDE_CODE_EFFORT_LEVEL": EFFORT}
    try:
        # From an empty directory, so that the model reads no CLAUDE.md that the
        # checked change may add: in CI that change is untrusted.
        with tempfile.TemporaryDirectory() as empty:
            r = subprocess.run(cmd, input=texts, capture_output=True, text=True, timeout=150, cwd=empty, env=env)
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
        return [], "the model took longer than 150 s"
    except Exception as e:
        return [], f"the model's answer could not be read ({type(e).__name__})"


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, check=True).stdout


def added_lines(repo, base):
    """The lines that the working tree adds since its merge base with base, by
    file, as (line number, text) pairs."""
    since = git(repo, "merge-base", base, "HEAD").strip()
    added, path, n = {}, None, 0
    for line in git(repo, "diff", "-U0", "--no-color", "--no-ext-diff", since).splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else None
        elif line.startswith("@@ "):
            n = int(re.match(r"@@ -\S+ \+(\d+)", line).group(1))
        elif line.startswith("+") and path:
            added.setdefault(path, []).append((n, line[1:]))
            n += 1
    for path in git(repo, "ls-files", "--others", "--exclude-standard").splitlines():
        if os.path.islink(os.path.join(repo, path)):
            continue
        try:
            text = read_file(os.path.join(repo, path))
        except UnicodeDecodeError:
            continue
        if text and "\0" not in text:
            added[path] = list(enumerate(text.splitlines(), 1))
    return {p: l for p, l in added.items() if not p.endswith(("package-lock.json", ".lock"))}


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


def check_diff(repo, base, message_file=None):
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
    findings = []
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
            targets[copy] = ("commit message", None)
        # Nor does it get the credentials that the judge needs.
        env = {k: v for k, v in os.environ.items()
               if not k.startswith(("ANTHROPIC_", "CLAUDE_CODE_OAUTH", "ACTIONS_ID_TOKEN"))}
        r = subprocess.run(["python3", CASE_AUDIT, *targets], capture_output=True, text=True, timeout=60, env=env)
        last = r.stdout.strip().splitlines()[-1:] if r.stdout.strip() else []
        if r.returncode > 1 or not last or not re.fullmatch(r"clean|\d+ candidate\(s\)", last[0]):
            print(f"The case check failed: {r.stderr.strip() or 'exit ' + str(r.returncode)}")
            return 2
        for hit in r.stdout.splitlines():
            m = re.match(r"(.*):(\d+): \[([^\]]+)\] (.*)", hit)
            if not m or m.group(1) not in targets:
                continue
            name, keep = targets[m.group(1)]
            if keep is None or int(m.group(2)) in keep:
                findings.append(f"{name}: opens on a lower-case word or inline code ({m.group(3)}): \"{m.group(4)[:100]}\"")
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


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--diff":
        if len(sys.argv) not in (4, 5):
            print("usage: gh-prose-check.py --diff <repo> <base> [<message file>]")
            sys.exit(2)
        sys.exit(check_diff(*sys.argv[2:]))
    try:
        event = json.load(sys.stdin)
    except Exception:
        sys.exit(0)
    cmd = (event.get("tool_input") or {}).get("command", "") if event.get("tool_name") == "Bash" else ""
    if not POST.search(cmd):
        sys.exit(0)
    habits, error = judge({f'command directory="{event.get("cwd", "")}"': cmd}, GH_TEXT, read=True)
    findings = [f"`{f['habit']}`: \"{f['sentence']}\" → \"{f['rewrite']}\"" for f in habits]
    if findings:
        out("deny", "The text for GitHub breaks the writing habits (the writing skill has each habit's entry). "
            "Rewrite these sentences, keeping their meaning, then post again:\n- " + "\n- ".join(findings))
    if error:
        out(context=f"The writing check for GitHub could not run: {error}. The text was posted unchecked; "
            "check it with /writing check and edit the post if needed.")


if __name__ == "__main__":
    main()
