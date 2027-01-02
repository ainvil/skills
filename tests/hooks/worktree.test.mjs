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
// The TMPDIRs of the envs that this file makes, which lie outside `tmp`.
const tmpdirs = new Set();
process.on("exit", () => [tmp, ...tmpdirs].forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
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
} else if (what === "pr") console.log("[]");
else if (verb === "view") console.log("trunk");
else execFileSync("git", ["clone", "-q", process.env.ORIGIN, rest[0]]);
`, { mode: 0o755 });

const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env, stdio: "pipe" }).trim();

let runs = 0;
// A remote o/r with one commit on `trunk`, the path of a clone to make, and a
// workspace that does not hold the clone.
function setup() {
  const ws = path.join(tmp, `ws-${runs++}`);
  const origin = path.join(ws, "github.com", "o", "r.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "trunk", origin], { env });
  const s = { ws, origin, clone: path.join(ws, "cache", "clone"), workspace: path.join(ws, "projects") };
  fs.mkdirSync(s.workspace);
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
  const r = spawnSync(script, args, { encoding: "utf8", timeout: 60000, env: { ...env, ORIGIN: s.origin, WORK_WORKSPACE: s.workspace } });
  const made = r.stdout.match(/^env: (.*)$/m);
  if (made) tmpdirs.add(JSON.parse(fs.readFileSync(path.join(made[1], "manifest.json"), "utf8")).tmpdir);
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const envOf = (s, id) => path.join(s.workspace, ".tasks", id);
const worktreeOf = (s, id) => path.join(envOf(s, id), "worktrees", "r");
function work(s, ...args) {
  const r = spawnSync("python3", [path.join(root, "plugins", "nvl", "skills", "work", "scripts", "work.py"), ...args], { encoding: "utf8", timeout: 60000, env: { ...env, WORK_WORKSPACE: s.workspace, PYTHONDONTWRITEBYTECODE: "1" } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test("an open issue gets a clone and a task env with a worktree on a branch with its number", () => {
  const s = setup();
  const r = run(s, "o/r", s.clone, "#1", "fix-x");
  assert.equal(r.code, 0, r.err);
  const d = envOf(s, "1-fix-x");
  const wt = worktreeOf(s, "1-fix-x");
  assert.equal(r.out, `env: ${d}\nworktree: ${wt}\nscratch: ${d}/scratch\nbranch: 1-fix-x\nbase: origin/trunk\n`);
  assert.equal(git(wt, "branch", "--show-current"), "1-fix-x");
  assert.ok(fs.statSync(path.join(d, "scratch")).isDirectory());
  const manifest = JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.languages, []);
  assert.deepEqual(manifest.packages, { r: { branch: "1-fix-x", clone: s.clone } });
  assert.ok(!fs.existsSync(`${s.clone}.worktrees`));
});

test("work list, info and clean find the clone that the manifest records", () => {
  const s = setup();
  run(s, "o/r", s.clone, "1", "x");
  assert.match(work(s, "list").out, /^1-x +active +r$/m);
  assert.match(work(s, "info", "1-x").out, new RegExp(`^    clone: ${s.clone}$`, "m"));
  const r = work(s, "clean", "1-x");
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(`  git -C ${s.clone} worktree remove ${worktreeOf(s, "1-x")}\n`), r.out);
  assert.match(r.out, new RegExp(`^  rm -rf /tmp/tk-\\w+ ${envOf(s, "1-x")}$`, "m"));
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
    assert.ok(!fs.existsSync(s.clone) && !fs.existsSync(path.join(s.workspace, ".tasks")));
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
  assert.equal(git(worktreeOf(s, "1-x"), "rev-parse", "HEAD"), latest);
  assert.equal(git(s.clone, "branch", "--show-current"), "mine");
  assert.equal(git(s.clone, "status", "--porcelain"), "?? edit");
});

test("a repeated run stops, and keeps the env, the commit and the edit of the first", () => {
  const s = setup();
  run(s, "o/r", s.clone, "1", "x");
  const wt = worktreeOf(s, "1-x");
  git(wt, "commit", "-q", "--allow-empty", "-m", "work");
  fs.writeFileSync(path.join(wt, "edit"), "");
  const head = git(wt, "rev-parse", "HEAD");
  const r = run(s, "o/r", s.clone, "1", "x");
  assert.equal(r.code, 1);
  assert.match(r.err, /The branch 1-x exists/);
  assert.equal(git(wt, "rev-parse", "HEAD"), head);
  assert.equal(git(wt, "status", "--porcelain"), "?? edit");
  // A run stops if the env exists, even when the branch is gone. A run also stops if the branch exists, even when the env is gone.
  const manifest = fs.readFileSync(path.join(envOf(s, "1-x"), "manifest.json"), "utf8");
  git(s.clone, "worktree", "remove", "--force", wt);
  git(s.clone, "branch", "-m", "1-x", "kept");
  assert.match(run(s, "o/r", s.clone, "1", "x").err, /already exists/);
  assert.equal(fs.readFileSync(path.join(envOf(s, "1-x"), "manifest.json"), "utf8"), manifest);
  git(s.clone, "branch", "-m", "kept", "1-x");
  fs.rmSync(envOf(s, "1-x"), { recursive: true });
  assert.equal(run(s, "o/r", s.clone, "1", "x").code, 1);
  assert.equal(git(s.clone, "rev-parse", "1-x"), head);
  assert.ok(!fs.existsSync(envOf(s, "1-x")));
});

test("the worktree starts at the default branch that gh names, not at a stale origin/HEAD", () => {
  const s = setup();
  execFileSync("git", ["clone", "-q", s.origin, s.clone], { env });
  git(s.clone, "update-ref", "refs/remotes/origin/old", "HEAD");
  git(s.clone, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/old");
  const latest = push(s, "b");
  const r = run(s, "o/r", s.clone, "1", "x");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^base: origin\/trunk$/m);
  assert.equal(git(worktreeOf(s, "1-x"), "rev-parse", "HEAD"), latest);
});

test("a run that fails after it created the env removes the env, the worktree and the branch", () => {
  const s = setup();
  execFileSync("git", ["clone", "-q", s.origin, s.clone], { env });
  // A post-checkout hook that fails makes `git worktree add` fail after it made the worktree.
  // The hook keeps a copy of the manifest, which names the env's TMPDIR.
  fs.writeFileSync(path.join(s.clone, ".git", "hooks", "post-checkout"), `#!/bin/sh\ncp ../../manifest.json ${s.ws}/manifest.json\nexit 1\n`, { mode: 0o755 });
  const r = run(s, "o/r", s.clone, "1", "x");
  assert.equal(r.code, 1);
  assert.match(r.err, /Could not add a worktree/);
  assert.ok(!fs.existsSync(envOf(s, "1-x")));
  const { tmpdir } = JSON.parse(fs.readFileSync(path.join(s.ws, "manifest.json"), "utf8"));
  assert.ok(tmpdir && !fs.existsSync(tmpdir));
  assert.equal(git(s.clone, "branch", "--list", "1-x"), "");
  assert.equal(git(s.clone, "worktree", "list").split("\n").length, 1);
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
