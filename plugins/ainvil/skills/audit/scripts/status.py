#!/usr/bin/env python3
"""Show how far a run of `/audit run` has got.

Usage: status.py <run> --args <args.json> [--watch <cursor.json> [--wait <seconds>]]

The run is the workflow's run ID, as wf_54e7285b-eb1, or the run's directory.
The script reads the run's journal and the transcript of each subtask.
The args are those that the run was started with, which name the subtasks that have not started yet.

Without --watch, it prints one line per subtask, with its state, how long it has taken and what it did last.
Then it estimates the time left.

With --watch, it prints one line each time a subtask finishes, and one when a running subtask has written nothing for ten minutes.
It prints a line that starts with "Stopped:" for each subtask that an interrupt ended, as a cancel of the session does, and then it ends.
Each line is a sentence that the session can pass on to the user as it is.
The cursor file records what was printed, so that a watch started again prints nothing twice.
The watch ends once every subtask has finished, with a last line that says so.

With --wait as well, the watch ends after the first lines it prints, so that the session can pass them on and run it again.
When nothing happens for that many seconds, it prints one line that starts with "Waiting:" and ends.
The session runs it in the foreground, which keeps the session's turn open for the whole run.
"""

import argparse
import datetime as dt
import glob
import json
import math
import os
import sys
import time

QUIET = dt.timedelta(minutes=10)
POLL_SECONDS = 5


def run_dir(run):
    if os.path.isdir(run):
        return run
    hits = glob.glob(os.path.expanduser(f"~/.claude/projects/*/*/subagents/workflows/{run}"))
    if not hits:
        sys.exit(f"status.py: found no run {run} under ~/.claude/projects")
    return hits[0]


def stamp(text):
    return dt.datetime.fromisoformat(text.replace("Z", "+00:00"))


def records(path):
    try:
        with open(path) as f:
            lines = f.readlines()
    except FileNotFoundError:
        return
    for line in lines:
        try:
            yield json.loads(line)
        except ValueError:
            continue


def transcript(path):
    """Return the first and last timestamps of a transcript, its last tool call, and when an interrupt ended it."""
    try:
        with open(path) as f:
            lines = f.read().splitlines()
    except FileNotFoundError:
        return None, None, None, None
    first = last = tool = interrupted = None
    seen_message = False
    for line in lines:
        try:
            first = stamp(json.loads(line)["timestamp"])
            break
        except (ValueError, KeyError):
            continue
    for line in reversed(lines):
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if last is None and rec.get("timestamp"):
            last = stamp(rec["timestamp"])
        content = (rec.get("message") or {}).get("content")
        if not seen_message and rec.get("type") in ("user", "assistant"):
            seen_message = True
            texts = [content] if isinstance(content, str) else [
                c.get("text", "") for c in content or [] if isinstance(c, dict) and c.get("type") == "text"]
            if rec["type"] == "user" and any(t.startswith("[Request interrupted by user") for t in texts):
                interrupted = stamp(rec["timestamp"]) if rec.get("timestamp") else last
        if tool is None and isinstance(content, list):
            calls = [c for c in content if isinstance(c, dict) and c.get("type") == "tool_use"]
            if calls:
                tool = calls[-1]
        if last is not None and tool is not None and seen_message:
            break
    return first, last, tool, interrupted


def describe(tool):
    if not tool:
        return ""
    name, given = tool.get("name", "?"), tool.get("input") or {}
    if name == "StructuredOutput":
        return "returning its findings"
    for key in ("description", "command", "file_path", "pattern", "path", "query"):
        if isinstance(given.get(key), str):
            text = " ".join(given[key].split())
            return f"{name}: {text[:70]}{'…' if len(text) > 70 else ''}"
    return name


def span(delta):
    minutes = round(delta.total_seconds() / 60)
    if minutes < 60:
        return f"{minutes} min"
    return f"{minutes // 60} h {minutes % 60:02d} min"


def plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def snapshot(folder, args):
    """One row per subtask, in the order of the run: its label, state and times."""
    journal = os.path.join(folder, "journal.jsonl")
    started, results = {}, {}
    for rec in records(journal):
        if rec.get("type") == "started":
            started[rec["label"]] = rec
        elif rec.get("type") == "result":
            results[rec["key"]] = rec

    readers = args.get("readers") or 2
    planned = [f"read {p + 1}.{k + 1}: {part['name']}"
               for p, part in enumerate(args["parts"]) for k in range(readers)]
    labels = planned + ["merge"] + [l for l in started if l not in planned and l != "merge"]

    now = dt.datetime.now(dt.timezone.utc)
    rows = []
    for label in labels:
        rec = started.get(label)
        row = {"label": label, "state": "waiting"}
        rows.append(row)
        if rec is None:
            continue
        first, last, tool, interrupted = transcript(os.path.join(folder, f"agent-{rec['agentId']}.jsonl"))
        row.update(key=rec["key"], agent=rec["agentId"], first=first, last=last, tool=tool)
        done = results.get(rec["key"])
        if done:
            result = done.get("result") or {}
            found = result.get("findings", result.get("groups"))
            row.update(state="done", took=(last - first) if first and last else None,
                       found=len(found) if isinstance(found, list) else None)
        elif interrupted:
            row.update(state="stopped", stopped_at=interrupted)
        else:
            row.update(state="running", elapsed=(now - first) if first else dt.timedelta(0),
                       quiet=(now - last) if last else None)
    return rows


def estimate(rows):
    """The mean time of a finished subtask, the time left, and how many run at once."""
    took = [r["took"] for r in rows if r["state"] == "done" and r.get("took")]
    width = max(1, min(16, (os.cpu_count() or 4) - 2))
    if not took:
        return None, None, width
    mean = sum(took, dt.timedelta(0)) / len(took)
    waiting = sum(1 for r in rows if r["state"] == "waiting")
    running = [r["elapsed"] for r in rows if r["state"] == "running"]
    left = waiting * mean + sum((max(mean - e, dt.timedelta(0)) for e in running), dt.timedelta(0))
    return mean, left / width, width


def summary(rows):
    done = sum(1 for r in rows if r["state"] == "done")
    text = f"{done} of {len(rows)} subtasks done"
    stopped = sum(1 for r in rows if r["state"] == "stopped")
    if stopped:
        text += f", {stopped} stopped"
    mean, left, width = estimate(rows)
    if left is not None and done < len(rows):
        text += f", about {span(left)} left at {width} at a time"
    return text + "."


def table(folder, args):
    rows = snapshot(folder, args)
    print(f"Journal: {os.path.join(folder, 'journal.jsonl')}")
    firsts = [r["first"] for r in rows if r.get("first")]
    if firsts:
        now = dt.datetime.now(dt.timezone.utc)
        print(f"Started {min(firsts):%H:%M} UTC, {span(now - min(firsts))} ago")
    for r in rows:
        time_text, note = "", ""
        if r["state"] == "done":
            time_text = span(r["took"]) if r.get("took") else ""
            note = plural(r["found"], "finding") if r.get("found") is not None else ""
        elif r["state"] == "running":
            time_text = span(r["elapsed"])
            note = describe(r.get("tool"))
            if r.get("quiet") and r["quiet"] >= dt.timedelta(minutes=1):
                note = f"last wrote {span(r['quiet'])} ago: {note}"
            if r.get("quiet") and r["quiet"] > QUIET:
                r["state"] = "QUIET"
        elif r["state"] == "stopped":
            note = f"interrupted at {r['stopped_at']:%H:%M} UTC"
        elif r["label"] == "merge":
            note = "starts once every subtask has read"
        print(f"  {r['state']:<8} {time_text:>11}  {r['label']}" + (f"  ({note})" if note else ""))
    print(summary(rows))
    if any(r["state"] == "QUIET" for r in rows):
        print(f"A subtask that has written nothing for {span(QUIET)} may have stopped with the session's process.")


def watch(run, args, cursor_path, wait=None):
    deadline = time.time() + wait if wait else None
    folder = None
    try:
        with open(cursor_path) as f:
            cursor = json.load(f)
    except (FileNotFoundError, ValueError):
        cursor = {}
    done_seen, quiet_seen = set(cursor.get("done", [])), set(cursor.get("quiet", []))
    stopped_seen = set(cursor.get("stopped", []))

    def save():
        with open(cursor_path, "w") as f:
            json.dump({"done": sorted(done_seen), "quiet": sorted(quiet_seen),
                       "stopped": sorted(stopped_seen)}, f)

    while True:
        if folder is None:
            try:
                folder = run_dir(run)
            except SystemExit:
                if deadline is None:
                    raise
                if time.time() >= deadline:
                    print("Waiting: the run's directory does not exist yet.", flush=True)
                    return
                time.sleep(POLL_SECONDS)
                continue
        rows = snapshot(folder, args)
        printed = stopped = False
        for r in rows:
            if r["state"] == "done" and r["key"] not in done_seen:
                done_seen.add(r["key"])
                took = f" after {span(r['took'])}" if r.get("took") else ""
                found = f", with {plural(r['found'], 'finding')}" if r.get("found") is not None else ""
                print(f"Finished: {r['label']}{took}{found}. {summary(rows)}", flush=True)
                printed = True
            elif r["state"] == "stopped" and r["agent"] not in stopped_seen:
                stopped_seen.add(r["agent"])
                print(f"Stopped: {r['label']} was interrupted at {r['stopped_at']:%H:%M} UTC.", flush=True)
                printed = stopped = True
            elif (r["state"] == "running" and r.get("quiet") and r["quiet"] > QUIET
                  and r["agent"] not in quiet_seen):
                quiet_seen.add(r["agent"])
                last = describe(r.get("tool"))
                print(f"Quiet: {r['label']} has written nothing for {span(r['quiet'])}"
                      + (f", and its last call was {last}." if last else "."), flush=True)
                printed = True
        save()
        if stopped:
            return
        if rows and all(r["state"] == "done" for r in rows):
            print(f"Done: all {len(rows)} subtasks have finished.", flush=True)
            return
        if deadline is not None and printed:
            return
        if deadline is not None and time.time() >= deadline:
            print(f"Waiting: {summary(rows)}", flush=True)
            return
        pause = time.time() + POLL_SECONDS
        while time.time() < pause:
            time.sleep(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("run")
    parser.add_argument("--args", dest="args_file", required=True)
    parser.add_argument("--watch", dest="cursor")
    parser.add_argument("--wait", type=int)
    opts = parser.parse_args()
    with open(opts.args_file) as f:
        args = json.load(f)
    if opts.cursor:
        watch(opts.run, args, opts.cursor, opts.wait)
    else:
        table(run_dir(opts.run), args)


if __name__ == "__main__":
    main()
