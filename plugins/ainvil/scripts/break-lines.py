#!/usr/bin/env python3
"""Put each sentence of a Markdown file on a line of its own.

Usage: break-lines.py [--check] [--skip <regex>] <file>...

A file in a repo puts each sentence on a line of its own, so that a diff
shows the sentences that changed (see the line-breaks rule). This script
breaks every line of a paragraph or a list item that holds more than one
sentence, and indents the new line as the text it continues. It never joins
lines; join-lines.py does that, for text that moves onto GitHub. Code,
tables, headings, HTML, block quotes and indented code are left as they are, and so is a
line that the --skip pattern matches. A sentence ends at a full stop, an
exclamation mark or a question mark. After the mark come a space and then a
capital, a backtick, a bracket or a quote. A mark does not end a sentence
inside a code span, a link or a bold span, or after an abbreviation such as
"e.g.".
With --check the script changes nothing and reports each such line on
stderr, with exit status 1.
"""

import re
import sys

FENCE = re.compile(r" *(`{3,}|~{3,})")
LIST_ITEM = re.compile(r"( *(?:[-+*]|\d{1,9}[.)]) {1,4})(?=\S)")
OTHER = re.compile(r" {0,3}(?:#{1,6}(?: |$)|>|\||<|\[[^\]]+\]:)")
BOUNDARY = re.compile(r"[.!?][\"')\]*_]* +(?=[A-Z`*_\[(\"])")
ABBREV = re.compile(r"(?:\b(?:e\.g|i\.e|vs|etc|cf|Mr|Ms|Dr|Fig)|\b[A-Z])\.$")
# Code spans, link texts and targets, autolinks and bold or italic spans, in
# which a full stop does not end the line's sentence.
MASK = re.compile(r"`[^`]*`|\[[^\]]*\]|\([^)]*\)|<[^>]*>|\*\*[^*]+\*\*|(?<!\w)_[^_]+_(?!\w)")


def masked(text):
    """The text with the spans that MASK matches blanked out, their ends kept."""
    return MASK.sub(lambda m: m[0][0] + "x" * (len(m[0]) - 2) + m[0][-1], text)


def split(text):
    """The sentences of one line of text."""
    plain = masked(text)
    out, start = [], 0
    for m in BOUNDARY.finditer(plain):
        if ABBREV.search(plain[start:m.start() + 1]):
            continue
        out.append(text[start:m.end()].rstrip())
        start = m.end()
    out.append(text[start:])
    return out


def break_text(text, skip):
    lines, fence = [], None
    blank, in_list, code = True, False, False
    for line in text.split("\n"):
        indent = len(line) - len(line.lstrip(" "))
        if code and (not line.strip() or indent >= 4):
            lines.append(line)
            continue
        code = False
        if line.strip() and indent >= 4 and blank and not in_list:
            code = True
            lines.append(line)
            continue
        blank = not line.strip()
        if LIST_ITEM.match(line):
            in_list = True
        elif line.strip() and indent == 0:
            in_list = False
        opening = FENCE.match(line)
        if fence:
            if opening and opening[1][0] == fence[0] and len(opening[1]) >= len(fence):
                fence = None
            lines.append(line)
            continue
        if opening:
            fence = opening[1]
            lines.append(line)
            continue
        if not line.strip() or OTHER.match(line) or (skip and skip.search(line)):
            lines.append(line)
            continue
        item = LIST_ITEM.match(line)
        lead = item[1] if item else re.match(r" *", line)[0]
        indent = " " * len(lead)
        parts = split(line[len(lead):])
        lines.append(lead + parts[0])
        lines += [indent + p for p in parts[1:]]
    return "\n".join(lines)


def main(argv):
    args = argv[1:]
    check = "--check" in args
    args = [a for a in args if a != "--check"]
    skip = None
    if "--skip" in args:
        i = args.index("--skip")
        skip = re.compile(args[i + 1])
        del args[i:i + 2]
    if not args:
        sys.exit(__doc__)
    status = 0
    for path in args:
        with open(path) as f:
            text = f.read()
        new = break_text(text, skip)
        if new == text:
            continue
        if check:
            old_lines = text.split("\n")
            new_lines = set(new.split("\n"))
            for n, line in enumerate(old_lines, 1):
                if line not in new_lines:
                    print(f"{path}:{n}: holds more than one sentence", file=sys.stderr)
            status = 1
        else:
            with open(path, "w") as f:
                f.write(new)
            print(f"broke lines in {path}")
    return status


if __name__ == "__main__":
    sys.exit(main(sys.argv))
