"""Reads the paths in the headers of a diff, for the scripts that parse one."""

import os


def unquote(name):
    """The real path of a name in a diff's header.

    Git puts a name in double quotes if it holds a double quote, a backslash or a control character.
    With `core.quotePath`, which is on by default, Git also quotes a name with a character outside ASCII, and writes each byte of that character in octal.
    In a `+++` or `---` line, Git adds a tab after a name with a space."""
    name = name.rstrip("\t")
    if not name.startswith('"'):
        return name
    # Git's escapes are a part of Python's. The codec maps each byte to the character of that number, and Latin-1 maps it back.
    return os.fsdecode(os.fsencode(name[1:-1]).decode("unicode_escape").encode("latin-1"))
