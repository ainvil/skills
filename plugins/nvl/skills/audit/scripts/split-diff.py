#!/usr/bin/env python3
"""Split a change's diff into its code and the rest, for `/audit change`.

Usage: split-diff.py <diff> <out> [--ext <ext>]...

The script writes to <out> the diff of each file whose extension is in parts.py's CODE_EXT,
or each one passed to --ext instead: the code that production runs and the tests, which the audit reads.
It prints the paths of the other files, one to a line: docs, prose and metadata, which the `writing` skill checks instead.
"""

import argparse
import re
import sys

from parts import CODE_EXT

HEADER = re.compile(r"^diff --git a/(.*) b/(.*)$")


def chunks(lines):
    path, chunk = None, []
    for line in lines:
        m = HEADER.match(line)
        if m:
            if chunk:
                yield path, chunk
            path, chunk = m.group(2), []
        chunk.append(line)
    if chunk:
        yield path, chunk


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("diff")
    parser.add_argument("out")
    parser.add_argument("--ext", action="append", help="an extension of code files, as ts; replaces the default list")
    args = parser.parse_args()
    code = re.compile(r"\.(" + "|".join(re.escape(e.lstrip(".")) for e in (args.ext or CODE_EXT)) + r")$")

    with open(args.diff) as f:
        lines = f.read().splitlines(keepends=True)
    kept, other = [], []
    for path, chunk in chunks(lines):
        if path is None:
            continue
        if code.search(path):
            kept.extend(chunk)
        else:
            other.append(path)
    with open(args.out, "w") as f:
        f.writelines(kept)
    for path in other:
        print(path)
    n = sum(1 for line in kept if HEADER.match(line))
    print(f"{n} code files to {args.out}, {len(other)} other files", file=sys.stderr)


if __name__ == "__main__":
    main()
