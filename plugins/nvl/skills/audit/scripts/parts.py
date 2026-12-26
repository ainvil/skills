#!/usr/bin/env python3
"""Split the source that production runs into parts, for `/audit run`.

Usage: parts.py <repo> <ref> <dir>... [--exclude <dir>]... [--ext <ext>]... [--max-kb N] [--tests]

The script lists the code files under each <dir> at <ref>: those with an extension in CODE_EXT, and those without an extension whose first line starts with `#!`.
With --ext, it lists the files with one of the extensions passed, and no others.
It leaves out tests and their helpers, and each directory passed to --exclude, such as one of build scripts.
With --tests, it keeps the tests and their helpers alone, for a habit that lives in tests.
It groups them into parts of at most N KB (200 by default), in path order and in the order of the <dir>s.
A directory that fits stays whole.
The parts go to stdout as JSON, for the `parts` argument of the workflow.
A summary goes to stderr.
"""

import argparse
import json
import posixpath
import re
import subprocess
import sys

CODE_EXT = ["R", "r", "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "rb", "java", "kt", "swift",
            "c", "h", "cc", "cpp", "hpp", "cs", "php", "scala", "jl", "lua", "sh"]
TEST = re.compile(r"\.(test|spec)\.|(^|/)(__tests__|tests?|testing|testthat)/|(^|/)testing\.[a-z]+$"
                  r"|(^|/)test_[^/]*\.py$|_test\.(py|go)$")


def is_code(path, ext, has_shebang):
    # The caller's list `ext` replaces the default rule, `#!` included.
    if path.endswith(tuple("." + e.lstrip(".") for e in ext or CODE_EXT)):
        return True
    return not ext and not posixpath.splitext(path)[1] and has_shebang()


def blob_has_shebang(cat_file, sha):
    cat_file.stdin.write(f"{sha}\n".encode())
    cat_file.stdin.flush()
    size = int(cat_file.stdout.readline().split()[2])
    return cat_file.stdout.read(size + 1).startswith(b"#!")


def code_files(repo, ref, root, exclude, tests, ext):
    out = subprocess.run(
        ["git", "-C", repo, "ls-tree", "-r", "-l", "-z", ref, "--", root],
        check=True, capture_output=True, text=True,
    ).stdout
    with subprocess.Popen(["git", "-C", repo, "cat-file", "--batch"],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as cat_file:
        for record in filter(None, out.split("\0")):
            info, path = record.split("\t", 1)
            _, kind, sha, size = info.split()
            if any(path == d or path.startswith(d + "/") for d in exclude):
                continue
            if kind != "blob" or bool(TEST.search(path)) != tests:
                continue
            if is_code(path, ext, lambda: blob_has_shebang(cat_file, sha)):
                yield path, int(size)


def units(prefix, files, max_bytes):
    # A directory that fits is one unit; otherwise each file in it is one,
    # and each directory in it is split the same way.
    if sum(size for _, size in files) <= max_bytes:
        return [(prefix.rstrip("/"), files)]
    heads = {}
    for path, size in files:
        head = path[len(prefix):].split("/", 1)[0]
        heads.setdefault(head, []).append((path, size))
    out = []
    for head in sorted(heads):
        inner = heads[head]
        if len(inner) == 1 and inner[0][0] == prefix + head:
            out.append((prefix + head, inner))
        else:
            out.extend(units(prefix + head + "/", inner, max_bytes))
    return out


def pack(unit_list, max_bytes):
    parts, current, total = [], [], 0
    for unit in unit_list:
        size = sum(s for _, s in unit[1])
        if current and total + size > max_bytes:
            parts.append(current)
            current, total = [], 0
        current.append(unit)
        total += size
    if current:
        parts.append(current)
    return parts


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("repo")
    parser.add_argument("ref")
    parser.add_argument("dirs", nargs="+")
    parser.add_argument("--exclude", action="append", default=[])
    parser.add_argument("--ext", action="append", help="an extension of code files, as ts; replaces the default list and the `#!` rule")
    parser.add_argument("--max-kb", type=int, default=200)
    parser.add_argument("--tests", action="store_true")
    args = parser.parse_args()
    max_bytes = args.max_kb * 1000

    unit_list = []
    for root in args.dirs:
        root = root.rstrip("/")
        exclude = [d.rstrip("/") for d in args.exclude]
        files = sorted(code_files(args.repo, args.ref, root, exclude, args.tests, args.ext))
        if not files:
            sys.exit(f"parts.py: no code files under {root} at {args.ref}")
        unit_list.extend(units(root + "/", files, max_bytes))

    parts = []
    for group in pack(unit_list, max_bytes):
        names = [name for name, _ in group]
        name = names[0] if len(names) == 1 else f"{names[0]} to {names[-1]}"
        paths = [path for _, unit in group for path, _ in unit]
        size = sum(s for _, unit in group for _, s in unit)
        parts.append({"name": name, "bytes": size, "files": paths})

    json.dump(parts, sys.stdout, indent=1)
    sys.stdout.write("\n")
    for i, part in enumerate(parts, 1):
        print(f"{i:>3}  {part['bytes'] / 1000:6.0f} KB  {len(part['files']):>3} files  {part['name']}",
              file=sys.stderr)
    total = sum(p["bytes"] for p in parts)
    print(f"{len(parts)} parts, {total / 1000:.0f} KB", file=sys.stderr)


if __name__ == "__main__":
    main()
