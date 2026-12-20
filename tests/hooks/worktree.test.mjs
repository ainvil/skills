// Tests of the contribute skill's worktree.sh, on real git repos with a
// stand-in for gh that answers from a table of issues.
// Run with `node --test tests/hooks/worktree.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(root, "plugins", "nvl", "skills", "contribute", "scripts", "worktree.sh");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-worktree-")));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const bin = path.join(tmp, "bin");
fs.mkdirSync(bin);
// The repo o/r. Issue 9 makes the call fail.
fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const [what, verb, arg, ...rest] = process.argv.slice(2);
const fail = (text) => { console.error(text); process.exit(1); };
if (what === "issue") {
  if (arg === "9") fail("HTTP 502");
  const issue = { 1: "OPEN https://github.com/o/r/issues/1", 2: "CLOSED https://github.com/o/r/issues/2", 3: "OPEN https://github.com/o/r/pull/3" }[arg];
  if (!issue) fail("GraphQL: Could not resolve to an issue or pull request with the number of " + arg + ". (repository.issue)");
  console.log(issue);
} else if (verb === "view") console.log("trunk");
else execFileSync("git", ["clone", "-q", process.env.ORIGIN, rest[0]]);
`, { mode: 0o755 });

const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env, stdio: "pipe" }).trim();

let runs = 0;
// A remote o/r with one commit on `trunk`, and the path of a clone to make.
function setup() {
  const ws = path.join(tmp, `ws-${runs++}`);
  const origin = path.join(ws, "o", "r.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "trunk", origin], { env });
  const s = { ws, origin, clone: path.join(ws, "clone") };
  push(s, "a");
  return s;
}
// Pushes a commit to the remote from a clone of its own, and returns its hash.
function push(s, message) {
  const dir = path.join(s.ws, `push-${message}`);
  execFileSync("git", ["clone", "-q", s.origin, dir], { env, stdio: "pipe" });
  git(dir, "commit", "-q", "--allow-empty", "-m", message);
  git(dir, "push", "-q", "origin", "HEAD:trunk");
  return git(dir, "rev-parse", "HEAD");
}
function run(s, ...args) {
  const r = spawnSync(script, args, { encoding: "utf8", timeout: 60000, env: { ...env, ORIGIN: s.origin } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test("an open issue gets a clone and a worktree on a branch with its number", () => {
  const s = setup();
  const r = run(s, "o/r", s.clone, "#1", "fix-x");
  assert.equal(r.code, 0, r.err);
  const wt = `${s.clone}.worktrees/1-fix-x`;
  assert.equal(r.out, `worktree: ${wt}\nbranch: 1-fix-x\nbase: origin/trunk\n`);
  assert.equal(git(wt, "branch", "--show-current"), "1-fix-x");
});

test("without an open issue nothing is made, and the message gives the reason", () => {
  const s = setup();
  const cases = [
    [["2", "x"], /is closed/],
    [["3", "x"], /is a pull request/],
    [["4", "x"], /has no issue #4/],
    [["9", "x"], /could not read .*HTTP 502/],
    [["x", "x"], /not an issue number/],
    [["1", "two words"], /branch name/],
    [["1"], /^Usage/],
    [[], /^Usage/],
  ];
  for (const [args, reason] of cases) {
    const r = run(s, ...(args.length ? ["o/r", s.clone, ...args] : []));
    assert.equal(r.code, 1);
    assert.match(r.err, reason);
    assert.ok(!fs.existsSync(s.clone) && !fs.existsSync(`${s.clone}.worktrees`));
  }
});

test("a user's clone keeps its checkout, and the worktree starts at the remote's latest commit", () => {
  const s = setup();
  execFileSync("git", ["clone", "-q", s.origin, s.clone], { env });
  git(s.clone, "checkout", "-qb", "mine");
  fs.writeFileSync(path.join(s.clone, "edit"), "");
  const latest = push(s, "b");
  const r = run(s, "o/r", s.clone, "1", "x");
  assert.equal(r.code, 0, r.err);
  assert.equal(git(`${s.clone}.worktrees/1-x`, "rev-parse", "HEAD"), latest);
  assert.equal(git(s.clone, "branch", "--show-current"), "mine");
  assert.equal(git(s.clone, "status", "--porcelain"), "?? edit");
});

test("a repeated run stops, and keeps the commit and the edit of the first", () => {
  const s = setup();
  run(s, "o/r", s.clone, "1", "x");
  const wt = `${s.clone}.worktrees/1-x`;
  git(wt, "commit", "-q", "--allow-empty", "-m", "work");
  fs.writeFileSync(path.join(wt, "edit"), "");
  const head = git(wt, "rev-parse", "HEAD");
  const r = run(s, "o/r", s.clone, "1", "x");
  assert.equal(r.code, 1);
  assert.ok(r.err.includes(`Could not add the worktree ${wt} on a new branch 1-x.`), r.err);
  assert.equal(git(wt, "rev-parse", "HEAD"), head);
  assert.equal(git(wt, "status", "--porcelain"), "?? edit");
  // The branch survives a run after its worktree is gone, too.
  git(s.clone, "worktree", "remove", "--force", wt);
  assert.equal(run(s, "o/r", s.clone, "1", "x").code, 1);
  assert.equal(git(s.clone, "rev-parse", "1-x"), head);
});

test("a broken clone stops the run, also inside another repo", () => {
  const s = setup();
  const outer = path.join(s.ws, "outer");
  execFileSync("git", ["clone", "-q", s.origin, outer], { env });
  const clone = path.join(outer, "clone");
  fs.mkdirSync(path.join(clone, ".git", "objects"), { recursive: true });
  const r = run(s, "o/r", clone, "1", "x");
  assert.equal(r.code, 1);
  assert.match(r.err, /is not a working clone/);
  assert.equal(git(outer, "branch", "--list", "1-x"), "");
  // A clone stopped later has its remote's URL, but a fetch does not get its branches yet.
  execFileSync("git", ["init", "-q", s.clone], { env });
  git(s.clone, "config", "remote.origin.url", s.origin);
  assert.match(run(s, "o/r", s.clone, "1", "x").err, /has no origin\/trunk/);
});
