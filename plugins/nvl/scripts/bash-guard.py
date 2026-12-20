#!/usr/bin/env python3
"""PreToolUse hook for Bash: refuse the commands that the rules forbid
because they hit something other than what they aim at, each with the
command to use instead. Quoted strings and heredoc bodies are left out
before matching, so that text which only mentions a command (an issue
body, a commit message) passes. It never blocks on its own failure."""
import json
import re
import sys

HEREDOC = re.compile(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\b", re.S)
QUOTED = re.compile(r"'[^']*'|\"(?:\\.|[^\"\\])*\"")

RULES = [
    ("deny", re.compile(r"\bpkill\b[^|;&]*\s(-f|--full|-[a-zA-Z]*f[a-zA-Z]*)\b"),
     "pkill -f matches the full command line, which includes the shell that runs it and any sibling the same command started, "
     "so it kills more than you mean. Stop a process by the PID you recorded when you started it: kill <pid>."),
    ("deny", re.compile(r"\bkillall\b"),
     "killall stops every process of that name, including other agents' and other sessions'. Stop yours by its recorded PID: kill <pid>."),
    ("deny", re.compile(r"\blsof\b[^|;&]*-[a-zA-Z]*t[^|;&]*\|\s*(xargs\s+[^|;&]*)?\bkill\b"),
     "lsof -t on a port lists every process with a connection to it, such as the workspace agent that forwards the port, "
     "not only the server that listens. Stop the server by the PID you recorded when you started it: kill <pid>."),
    ("deny", re.compile(r"\bfuser\b[^|;&]*\s-[a-zA-Z]*k"),
     "fuser -k kills every process that uses the port or file, connected clients included. Stop the server by its recorded PID: kill <pid>."),
    ("deny", re.compile(r"\bgit\b[^|;&]*\bpush\b[^|;&]*(\s--force(?![-\w])|\s-[a-zA-Z]*f\b|\s\+[\w./-]+)"),
     "A force-push rewrites the branch for everyone who has it and orphans commits that links point to. "
     "Merge the base branch into yours instead of rebasing; if a force-push is really needed, ask the user to run it."),
    ("ask", re.compile(r"\bgit\b[^|;&]*\bpush\b[^|;&]*\s--force-with-lease\b"),
     "A force-push, even with a lease, rewrites the branch on the remote; the user decides."),
]


def main():
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return
    cmd = (event.get("tool_input") or {}).get("command") or ""
    bare = QUOTED.sub("''", HEREDOC.sub("", cmd))
    for decision, pattern, reason in RULES:
        if pattern.search(bare):
            print(json.dumps({"hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": decision,
                "permissionDecisionReason": reason,
            }}))
            return


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
