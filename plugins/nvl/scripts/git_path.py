"""Reads the paths in the headers of a diff, for the scripts that parse one."""

import os
import re

ESCAPE = re.compile(rb"\\([0-7]{3}|.)")
CONTROL = {b"a": b"\a", b"b": b"\b", b"t": b"\t", b"n": b"\n", b"v": b"\v", b"f": b"\f", b"r": b"\r"}


def unquote(name):
    """The real path of a name in a diff's header.

    Git puts a name in double quotes if it holds a double quote, a backslash or a control character.
    With `core.quotePath`, which is on by default, Git also quotes a name with a character outside ASCII, and writes each byte of that character in octal.
    In a `+++` or `---` line, Git adds a tab after a name with a space."""
    name = name.rstrip("\t")
    if not name.startswith('"'):
        return name
    return os.fsdecode(ESCAPE.sub(
        lambda m: bytes([int(m[1], 8)]) if len(m[1]) == 3 else CONTROL.get(m[1], m[1]), os.fsencode(name[1:-1])))
