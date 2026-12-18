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
#   GATES_TAIL  the number of lines of a failing log to print (default 40)
#
# Runs every gate, even after one fails, and exits 1 if any failed.

set -u
if [ $# -lt 3 ] || [ $(( ($# - 1) % 2 )) -ne 0 ]; then
  echo "usage: run-gates.sh LOGDIR NAME COMMAND [NAME COMMAND ...]" >&2
  exit 2
fi

LOGDIR=$1; shift
TAIL=${GATES_TAIL:-40}
mkdir -p "$LOGDIR" || exit 2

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
    LINES=$(wc -l < "$LOG")
    echo "FAIL $NAME (exit $STATUS, log: $LOG)"
    if [ "$LINES" -gt "$TAIL" ]; then
      echo "     the last $TAIL of its $LINES lines:"
    fi
    tail -n "$TAIL" "$LOG" | sed 's/^/  | /'
  fi
done
exit "$FAILED"
