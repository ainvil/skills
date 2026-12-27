#!/usr/bin/env python3
"""Split a change's diff into its code and the rest, for `/audit change`.

Usage: split-diff.py <diff> <tree> <out> [--ext <ext>]...

The script writes to <out> the diff of each code file, for the audit to read.
Tests count as code files too.
A code file has an extension in parts.py's CODE_EXT, or has no extension and a first line that starts with `#!`.
The script reads that line in <tree>, the checkout at the change's head, or in the diff if the change deletes the file.
If <tree> lacks a file without an extension that the change does not delete, the file counts as code.
With --ext, a code file is one with an extension passed, and no other.
It prints the paths of the other files, one to a line: docs, prose and metadata, which the `writing` skill checks instead.
"""

import argparse
import os
import re
import stat
import sys

from parts import is_code

sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "../../../scripts"))
from git_path import unquote

# Git quotes each of the two paths on its own, so a rename can have one quoted path.
# A path with a double quote is always quoted.
HEADER = re.compile(r'^diff --git (?:a/[^"\n]*|"a/.*") (b/[^"\n]*|"b/.*")$')


def chunks(lines):
    path, chunk = None, []
    for line in lines:
        m = HEADER.match(line)
        if m:
            if chunk:
                yield path, chunk
            path, chunk = unquote(m.group(1)).removeprefix("b/"), []
        chunk.append(line)
    if chunk:
        yield path, chunk


def has_shebang(path, chunk, tree):
    if any(line.startswith("deleted file mode ") for line in chunk[:3]):
        # The hunk of a deleted file holds the whole file.
        hunk = next((i for i, line in enumerate(chunk) if line.startswith("@@ ")), None)
        return hunk is not None and chunk[hunk + 1].startswith("-#!")
    file = os.path.join(tree, path)
    try:
        # A symlink or a submodule is not a script, even if it points at one.
        if not stat.S_ISREG(os.lstat(file).st_mode):
            return False
    except FileNotFoundError:
        # A tree from GitHub's tarball lacks the paths marked `export-ignore`.
        return True
    with open(file, "rb") as f:
        return f.read(2) == b"#!"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("diff")
    parser.add_argument("tree")
    parser.add_argument("out")
    parser.add_argument("--ext", action="append", help="an extension of code files, as ts; replaces the default list and the `#!` rule")
    args = parser.parse_args()
    # A path can hold bytes that are not UTF-8.
    sys.stdout.reconfigure(errors="surrogateescape")

    with open(args.diff) as f:
        lines = f.read().splitlines(keepends=True)
    kept, other = [], []
    for path, chunk in chunks(lines):
        if path is None:
            continue
        if is_code(path, args.ext, lambda: has_shebang(path, chunk, args.tree)):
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
