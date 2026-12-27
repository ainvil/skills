// Tests of the check for how sentences start, on Go files.
// Run with `node --test tests/hooks/case-audit.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../plugins/nvl/scripts/case-audit.py");

// The lines that the script reports in a Go file with this text. Each line of
// the text has a margin that ends in |, so that the script does not read the Go
// comments as comments of this file.
function reported(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-case-audit-"));
  const file = path.join(dir, "demo.go");
  fs.writeFileSync(file, text.trim().replace(/^ *\|/gm, "") + "\n");
  const r = spawnSync("python3", [script, file], { encoding: "utf8" });
  fs.rmSync(dir, { recursive: true });
  assert.equal(r.stderr, "");
  return r.stdout.split("\n").filter((l) => l.startsWith(file)).map((l) => l.replace(/^.*?\] /, ""));
}

test("Go code and directives are not prose", () => {
  assert.deepEqual(reported(`
  |// Package demo shows it.
  |package demo
  |
  |import _ "embed"
  |
  |//go:embed a.txt
  |var text string
  |
  |// run does it.
  |func run() {}
`), []);
});

test("a Go doc comment may open with the name that it documents", () => {
  assert.deepEqual(reported(`
  |package demo
  |
  |// size, in bytes, caps it.
  |const size = 10
  |
  |// first and last bound it.
  |var first, last int
  |
  |// server serves it.
  |type server struct {
  |	// name is the user's name.
  |	name string
  |
  |	// opts holds the options.
  |	opts struct {
  |		// deep turns it on.
  |		deep bool
  |	}
  |}
  |
  |// close releases it.
  |//
  |//go:noinline
  |func (s *server) close() {}
  |
  |/*
  |mapped maps it.
  |*/
  |func mapped[T any](t T) {}
  |
  |type reader interface {
  |	// read reads one.
  |	read() error
  |}
  |
  |const (
  |	// low is the lower one.
  |	low = 1
  |	// high is the higher one, which
  |	// takes two lines.
  |	high = 2
  |)
  |
  |func Run() {
  |	// done reports whether it ended.
  |	done := func() bool { return true }
  |}
`), []);
});

test("other Go comments that open on a lower-case word are reported", () => {
  assert.deepEqual(reported(`
  |package demo
  |
  |// starts the server.
  |func run() {}
  |
  |// run-time setup.
  |func run() {}
  |
  |// run is apart from the function.
  |
  |func run() {}
  |
  |// run does it. then it stops.
  |func run() {
  |	// return early.
  |	return
  |	// close the file.
  |	close(f)
  |	/*
  |	then it ends.
  |	*/
  |}
`), [
    "// starts the server.",
    "// run-time setup.",
    "// run is apart from the function.",
    ". then it stops.",
    "// return early.",
    "// close the file.",
    "then it ends.",
  ]);
});

test("a code block in a Go doc comment is not prose", () => {
  assert.deepEqual(reported(`
  |/*
  |Package demo runs it, as in:
  |
  |	srv.Run()
  |
  |then it waits.
  |*/
  |package demo
  |
  |// Run starts it, as in:
  |//
  |//	srv.Run()
  |//
  |// then it waits.
  |func Run() {}
`), ["then it waits.", "// then it waits."]);
});
