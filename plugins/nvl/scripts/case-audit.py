#!/usr/bin/env python3
"""Flag sentences that open on a case-forced token (inline code or a
lowercase word). Covers paragraph starts, every heading and list item
(task-list boxes included), mid-line starts after . ? !, and the
hard-wrapped case where the previous line ended a sentence.
Fenced code blocks and indented code are skipped.

A code file is read comment-only, by the comment syntax of its type:
`#` for R, Python, shell, YAML and TOML, `//` and `/* */` for TypeScript,
JavaScript, JSON, Sass, C, C++ and Go, `--` and `/* */` for SQL, `/* */` for
CSS, docstrings as well for Python, `<!-- -->` for HTML, XML and SVG, and `%%`
for Mermaid.
A file without an extension is code by its name, such as a Dockerfile, or by a
shebang. Only a comment that fills its line counts. Within comments,
example sections (roxygen's `@examples`, JSDoc's `@example`), fenced code
and directives to tools, such as `# nolint`, are skipped. A Go comment may
open with the name that the next line declares, as Go's convention asks. Any
other file, such as a Markdown draft or /dev/stdin, is prose throughout."""

import os
import re
import sys

# A task-list box ("- [ ] ", "- [x] ") is list syntax, not the item's first word,
# and a heading's # needs a space after it, so that #f3f4f6 opens no heading.
LEAD = re.compile(r"^[\s>]*(?:#+(?:\s+|$)|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?")
BAD = re.compile(r"^(?:`|[a-z])")
MIDLINE = re.compile(r"[.?!]['\")\]]?\s+(`[^`]|[a-z])")
# "e.g." / "i.e." / version numbers / file extensions are not sentence ends.
FALSE_END = re.compile(r"(?:\b[a-z]\.[a-z]\.?|\d)\s*$", re.I)
# Punctuation inside an inline-code span never ends a sentence, so blank the
# span's contents (keeping its length) before scanning mid-line.
CODE_SPAN = re.compile(r"`[^`]+`")

# Comment syntax by file type: the markers that open a comment filling the
# rest of its line, and the pairs that open and close a block comment.
HASH = (("#",), ())
SLASH = (("//",), (("/*", "*/"),))
DASH = (("--",), (("/*", "*/"),))
STAR = ((), (("/*", "*/"),))
PYTHON = (("#",), (('"""', '"""'), ("'''", "'''")))
MARKUP = ((), (("<!--", "-->"),))
MERMAID = (("%%",), ())
SYNTAX = {
    **dict.fromkeys(".R .r .sh .bash .zsh .bats .yaml .yml .toml".split(), HASH),
    **dict.fromkeys(
        ".ts .tsx .mts .cts .js .jsx .mjs .cjs .json .jsonc .scss .less "
        ".c .h .cc .cpp .hpp .go".split(),
        SLASH,
    ),
    ".sql": DASH,
    ".css": STAR,
    ".py": PYTHON,
    **dict.fromkeys(".html .xml .svg".split(), MARKUP),
    ".mmd": MERMAID,
}
NAMED = dict.fromkeys(
    "Dockerfile Makefile .gitignore .Rbuildignore .Rprofile Rprofile .Renviron".split(),
    HASH,
)
# Directives to tools, which comments carry but which are not prose.
DIRECTIVE = re.compile(
    r"^(?:nolint\b|nocov\b|noqa\b|styler: (?:on|off)\b|eslint-(?:disable|enable)"
    r"|prettier-ignore|(?:istanbul|c8|v8) ignore\b|type: ?ignore\b|pragma:"
    r"|pyright:|shellcheck (?:disable|enable|source|shell)=|yaml-language-server:"
    r"|sqlfluff:|migrate:(?:up|down)\b|name: \w+ :\w+"
    r"|#(?:end)?region\b)"
)
# Two kinds of Go comment are not prose. A directive has no space after the
# slashes. A line of a code block starts with a tab, as gofmt writes it.
GO_CODE = re.compile(r"^\s*//(?:[a-z0-9]+:[a-z0-9]|(?:line|extern|export) |\t)")
# The names that a line of Go declares. A line without a keyword or := declares
# names only in a group: a struct, an interface, or a parenthesized const, var or
# type.
GO_NAMES = r"(\w+(?:, \w+)*)"
GO_DECLARATION = re.compile(r"^(?:func (?:\([^)]*\) )?|(?:const|var|type) )" + GO_NAMES)
GO_SHORT = re.compile("^" + GO_NAMES + " :=")
GO_MEMBER = re.compile("^" + GO_NAMES)
GO_GROUP = re.compile(r"(?:\b(?:struct|interface) ?\{|^(?:const|var|type) \()\s*(?://.*)?$")
# The tag that opens a section of example code, which runs to the next tag.
EXAMPLES = re.compile(r"^@examples?(?:If)?\b")
TAG = re.compile(r"^@\w")


def syntax_of(path, lines):
    name = os.path.basename(path)
    ext = os.path.splitext(name)[1]
    if ext in SYNTAX:
        return SYNTAX[ext]
    if name in NAMED:
        return NAMED[name]
    if not ext and lines and lines[0].startswith("#!") and os.path.isfile(path):
        return PYTHON if "python" in lines[0] else HASH
    return None


def comments(lines, syntax):
    """The text of the comment on each line, "" for a blank line, and None
    for a line of code, a string included."""
    markers, blocks = syntax
    out, close, kind = [], None, None
    for line in lines:
        s = line.strip()
        if close is not None:
            end = s.find(close)
            text = s if end < 0 else s[:end]
            if end >= 0:
                close = None
            if kind == "string":
                out.append(None)
            else:
                out.append((re.sub(r"^\*(?!/)\s?", "", text) if kind == "star" else text).rstrip())
            continue
        if not s:
            out.append("")
            continue
        block = next((b for b in blocks if s.startswith(b[0])), None)
        marker = next((m for m in markers if s.startswith(m)), None)
        if block is not None:
            start, stop = block
            text = s[len(start):]
            end = text.find(stop)
            if end >= 0:
                text = text[:end]
            else:
                close, kind = stop, "star" if start == "/*" else "doc"
            out.append((re.sub(r"^[*!]*\s?", "", text) if start == "/*" else text.strip()).rstrip())
        elif marker is not None:
            text = s[len(marker):]
            if marker == "#" and text.startswith("'"):
                text = text[1:]
            out.append(text[1:] if text.startswith(" ") else text)
        else:
            # A string that a line of code opens and leaves open, such as
            # Python's triple quotes, runs on as code to its closing quotes.
            opened = [stop for start, stop in blocks if start == stop and s.count(start) % 2]
            if opened:
                close, kind = opened[0], "string"
            out.append(None)
    return out


def go_names(lines, bodies, n):
    """The names that line n of a Go file declares."""
    s = lines[n].strip()
    m = GO_DECLARATION.match(s) or GO_SHORT.match(s)
    if not m:
        # The line that opens the group around line n is the nearest code line
        # above it with a smaller indent, since gofmt indents by nesting.
        indent = lambda line: len(line) - len(line.lstrip())
        opener = next((lines[i].strip() for i in range(n - 1, -1, -1)
                       if bodies[i] is None and indent(lines[i]) < indent(lines[n])), "")
        m = GO_GROUP.search(opener) and GO_MEMBER.match(s)
    return m.group(1).split(", ") if m else []


def go_prose(lines, bodies):
    """The comments of a Go file without those that are not prose. A comment that
    opens with the name that the next line declares gets a capital there, so that
    the audit accepts it."""
    out = list(bodies)
    first = None  # the line that opens the current run of comment lines
    code = None  # within /* */, the indent that marks a line of a code block
    for n, line in enumerate(lines):
        if code is not None:
            if line.startswith(code):
                out[n] = None
            if "*/" in line:
                code = None
        elif bodies[n] is not None:
            if GO_CODE.match(line):
                out[n] = None
            elif line.lstrip().startswith("/*") and "*/" not in line:
                code = line[:line.index("/*")] + "\t"
        if not line.strip():
            first = None
        elif bodies[n] is not None:
            if first is None and out[n]:
                first = n
        elif first is not None:
            word = re.match(r"\s*(\w+)(?![\w-])", out[first])
            if word and word.group(1) in go_names(lines, bodies, n):
                at = word.start(1)
                out[first] = out[first][:at] + out[first][at].upper() + out[first][at + 1:]
            first = None
    return out


def audit(lines, bodies, code):
    out, in_fence, in_examples, prev = [], False, False, ""
    for n, (line, body) in enumerate(zip(lines, bodies), 1):
        if body is None:
            in_fence = in_examples = False
            prev = ""
            continue  # code, not a comment
        if code and DIRECTIVE.match(body.strip()):
            prev = ""
            continue
        if body.lstrip().startswith("```"):
            in_fence = not in_fence
            prev = ""
            continue
        if in_fence:
            continue
        if code:
            tag = body.strip()
            if EXAMPLES.match(tag):
                in_examples = True
                prev = ""
                continue
            if TAG.match(tag):
                in_examples = False
            elif in_examples:
                continue
        start = LEAD.sub("", body)
        # A heading or list item opens a block, whatever the line before it.
        opens_block = LEAD.match(body).group(0).strip(" \t>") != ""
        if start and (opens_block or not prev or FALSE_END.search(prev) is None
                      and prev.rstrip().endswith((".", "?", "!"))):
            if BAD.match(start):
                out.append((n, "sentence start", line.strip()))
        masked = CODE_SPAN.sub(lambda m: "`" + "x" * (len(m.group(0)) - 2) + "`", body)
        # Blank the marker too, or a numbered item that opens on code reads as a
        # sentence ending mid-line.
        lead = len(body) - len(start)
        masked = " " * lead + masked[lead:]
        for m in MIDLINE.finditer(masked):
            frag = body[m.start():m.start() + 60]
            if not FALSE_END.search(masked[:m.start() + 1]):
                out.append((n, "mid-line", frag.strip()))
        prev = body if body.strip() else ""
    return out


# Markdown and its templates may open on YAML frontmatter, whose keys open on
# a lower-case word: it is metadata, not prose.
FRONTMATTER = (".md", ".md.njk", ".Rmd", ".qmd")


def without_frontmatter(path, lines):
    if not path.endswith(FRONTMATTER) or lines[:1] != ["---"]:
        return lines
    end = next((i for i, l in enumerate(lines[1:], 1) if l == "---"), 0)
    return [""] * (end + 1) + lines[end + 1:]


hits, unread = 0, 0
for path in sys.argv[1:]:
    try:
        with open(path, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except (OSError, UnicodeDecodeError) as e:
        unread += 1
        print(f"{path}: not read: {e}", file=sys.stderr)
        continue
    syntax = syntax_of(path, lines)
    bodies = without_frontmatter(path, lines) if syntax is None else comments(lines, syntax)
    if path.endswith(".go"):
        bodies = go_prose(lines, bodies)
    for n, kind, text in audit(lines, bodies, syntax is not None):
        hits += 1
        print(f"{path}:{n}: [{kind}] {text[:110]}")
print(f"\n{hits} candidate(s)" if hits else "\nclean")
# 1 means candidates; 2 that a file could not be read, so the result is partial.
sys.exit(2 if unread else 1 if hits else 0)
