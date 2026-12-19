#!/usr/bin/env python3
"""Print the user's own messages from session transcripts, each with its position.

Usage: user-messages.py <transcript.jsonl>...

A transcript can be far larger than a context window, and most of it is tool output.
This script reads the transcripts of Claude Code and of pi.
It heads each message with `<file>:<line> <timestamp>`, so that a reader can look up the passage around it.
A transcript also files text from the harness under the user: tool results, skills, compaction summaries and notifications.
The script leaves that text out.
"""
import json
import re
import sys

# A long message is mostly a paste, so only its start and its end are printed.
HEAD, TAIL = 1500, 500

REMINDER = re.compile(r"<system-reminder>.*?</system-reminder>", re.S)
DECLINED = "The user doesn't want to proceed with this tool use"
REASON = "the user said:"


def text_of(content):
    """Return the text of a message's content, which is a string or a list of blocks."""
    if isinstance(content, str):
        return content
    parts = []
    for block in content or []:
        if block.get("type") == "text":
            parts.append(block.get("text", ""))
        elif block.get("type") == "image":
            parts.append("[image]")
        elif block.get("type") == "tool_result" and block.get("is_error"):
            result = text_of(block.get("content"))
            if result.startswith(DECLINED):
                reason = result.partition(REASON)[2].strip()
                parts.append("[stopped a tool call]" + (f" {reason}" if reason else ""))
    return "\n".join(parts)


def user_text(record):
    """Return what the user wrote in a record, or an empty string if the record holds none of it."""
    kind = record.get("type")
    if kind == "message":  # pi
        message = record.get("message") or {}
        return text_of(message.get("content")) if message.get("role") == "user" else ""
    if kind == "user":
        if any(record.get(flag) for flag in ("isMeta", "isCompactSummary", "isSidechain")):
            return ""
        source, content = record, (record.get("message") or {}).get("content")
    elif kind == "attachment" and (record.get("attachment") or {}).get("type") == "queued_command":
        # A message that the user sent while the session was working.
        source = record["attachment"]
        if source.get("isMeta") or source.get("commandMode") != "prompt":
            return ""
        content = source.get("prompt")
    else:
        return ""
    # Older records do not name an origin.
    if (source.get("origin") or {"kind": "human"}).get("kind") != "human":
        return ""
    return text_of(content)


def shorten(text):
    left_out = len(text) - HEAD - TAIL
    if left_out <= 0:
        return text
    return f"{text[:HEAD]}\n[… {left_out} characters left out …]\n{text[-TAIL:]}"


def main(paths):
    if not paths:
        sys.exit(__doc__)
    # A transcript can hold half of an emoji, which UTF-8 cannot encode.
    sys.stdout.reconfigure(errors="replace")
    count = 0
    for path in paths:
        with open(path, encoding="utf-8", errors="replace") as lines:
            for number, line in enumerate(lines, 1):
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    # The last line of a session that still runs can be incomplete. Any other such line is damaged.
                    print(f"{path}:{number}: skipped, not valid JSON", file=sys.stderr)
                    continue
                text = REMINDER.sub("", user_text(record)).strip()
                if text:
                    count += 1
                    print(f"## {path}:{number} {record.get('timestamp', '')}\n\n{shorten(text)}\n")
    if not count:
        sys.exit("No message of the user found in: " + ", ".join(paths))


if __name__ == "__main__":
    main(sys.argv[1:])
