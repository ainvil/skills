#!/usr/bin/env python3
"""Put each paragraph of a Markdown file on one line, for GitHub.

Usage: join-lines.py <file | ->

A file in a repo puts each sentence on a line of its own, and its renderer
joins the lines of a paragraph. GitHub does not: in an issue, a pull
request, a discussion, a comment or release notes, it turns every line
break into a <br>. So text that moves from a file onto GitHub goes through
this script first, which prints it with the lines of each paragraph and
list item joined. Code, tables, headings, HTML, block quotes and hard
breaks are left as they are. A path of - reads standard input.
"""

import re
import sys

FENCE = re.compile(r" *(`{3,}|~{3,})")
LIST_ITEM = re.compile(r" *(?:[-+*]|\d{1,9}[.)]) {1,4}(?=\S)")
# Lines that are not a paragraph's text: headings, block quotes, thematic
# breaks, link reference definitions and table rows.
OTHER = re.compile(r" {0,3}(?:#{1,6}(?: |$)|>|([-*_])(?: *\1){2,} *$|\[[^\]]+\]:)| *\|")
HTML_BLOCK = re.compile(r" {0,3}<(?:!--|/?[A-Za-z][A-Za-z0-9-]*(?:[ />]|$))")


def opens_fence(line):
    fence = FENCE.match(line)
    return bool(fence) and not (fence[1][0] == "`" and "`" in line[fence.end():])


def join_lines(text):
    out = []
    fence = None
    html = None
    item = None
    joinable = False
    for line in text.split("\n"):
        kind = "other"
        if fence:
            closing = FENCE.fullmatch(line.rstrip())
            if closing and closing[1][0] == fence[0] and len(closing[1]) >= len(fence):
                fence = None
        elif html:
            if html == "comment" and "-->" in line or html == "block" and not line.strip():
                html = None
            kind = "blank" if not line.strip() else "other"
        elif not line.strip():
            kind = "blank"
        elif opens_fence(line):
            fence = FENCE.match(line)[1]
        elif HTML_BLOCK.match(line):
            if line.lstrip().startswith("<!--"):
                html = None if "-->" in line else "comment"
            else:
                html = "block"
        elif OTHER.match(line):
            pass
        else:
            lead = len(line) - len(line.lstrip(" "))
            marker = LIST_ITEM.match(line)
            if marker:
                item = marker.end()
                kind = "start"
            elif joinable:
                kind = "more"
            elif (item is not None and lead >= item) or lead < 4:
                if item is not None and lead < item:
                    item = None
                kind = "start"
        if kind == "more":
            out[-1] = out[-1].rstrip(" ") + " " + line.lstrip(" ")
        else:
            out.append(line)
        # A line that ends in a hard break keeps it, so the next line stays.
        hard = line.endswith("  ") or line.endswith("\\")
        joinable = kind in ("start", "more") and not hard
        if kind == "other" and not line.startswith(" "):
            item = None
    return "\n".join(out)


def main(argv):
    if len(argv) != 2:
        sys.exit(__doc__)
    text = sys.stdin.read() if argv[1] == "-" else open(argv[1]).read()
    sys.stdout.write(join_lines(text))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
