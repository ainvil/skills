#!/usr/bin/env bash
# Run a package's gates and keep each gate's output in a log.
# Print one line for each gate that passes.
# For each gate that fails, print its exit status, its log's path and the
# end of its log.
#
# Usage: run-gates.sh LOGDIR NAME COMMAND [NAME COMMAND ...]
#   LOGDIR   the directory for the logs, such as the env's scratch/gates;
#            each gate writes its log to NAME.log
#   COMMAND  a shell command, run with bash -c from the working directory;
#            it must exit non-zero when the gate fails
#
# Runs every gate, even after one fails, and exits 1 if any failed.
# Prints at most 40 lines of a failing log, each cut at 300 characters, so
# that a progress bar or a one-line dump does not flood the session.

set -u
if [ $# -lt 3 ] || [ $(( ($# - 1) % 2 )) -ne 0 ]; then
  echo "usage: run-gates.sh LOGDIR NAME COMMAND [NAME COMMAND ...]" >&2
  exit 2
fi

LOGDIR=$1; shift
TAIL=40
mkdir -p "$LOGDIR" || exit 2

SEEN=" "
for ((i = 1; i < $#; i += 2)); do
  NAME=${!i}
  case "$NAME" in
    ''|*/*) echo "run-gates.sh: a gate's name must not be empty or contain a /: '$NAME'" >&2; exit 2 ;;
  esac
  case "$SEEN" in
    *" $NAME "*) echo "run-gates.sh: two gates are named '$NAME'" >&2; exit 2 ;;
  esac
  SEEN="$SEEN$NAME "
done

FAILED=0
while [ $# -gt 0 ]; do
  NAME=$1 CMD=$2; shift 2
  LOG="$LOGDIR/$NAME.log"
  bash -c "$CMD" > "$LOG" 2>&1 < /dev/null
  STATUS=$?
  if [ "$STATUS" -eq 0 ]; then
    echo "ok   $NAME"
  else
    FAILED=1
    LINES=$(tr '\r' '\n' < "$LOG" | wc -l)
    echo "FAIL $NAME (exit $STATUS, log: $LOG)"
    if [ "$LINES" -gt "$TAIL" ]; then
      echo "     the last $TAIL of its $LINES lines:"
    fi
    tr '\r' '\n' < "$LOG" | tail -n "$TAIL" | cut -c1-300 | sed 's/^/  | /'
  fi
done
exit "$FAILED"
