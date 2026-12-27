// Tests of the scripts of the release target tag, in layers/release/tag.
// The tests of preflight.sh run on git repos of their own. The tests of
// wait-runs.sh use a stand-in for gh that plays a list of polls, and a
// stand-in for sleep that moves on to the next poll.
// Run with `node --test tests/hooks/release-tag.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const layer = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../plugins/nvl/layers/release/tag");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-release-tag-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

let repos = 0;
// A checkout with its origin. The branch trunk holds the go.mod of each
// module, named by its directory, and then the tags.
function checkout(modules, tags = []) {
  const dir = path.join(tmp, `repo-${++repos}`), origin = `${dir}.git`;
  const git = (...args) => { const r = spawnSync("git", args, { cwd: fs.existsSync(dir) ? dir : tmp, encoding: "utf8", env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git("init", "-q", "--bare", "-b", "trunk", origin);
  git("clone", "-q", origin, dir);
  const commit = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); git("add", "-A"); git("commit", "-q", "-m", file); };
  git("checkout", "-q", "-B", "trunk");
  commit("README", "x");
  for (const [at, name] of Object.entries(modules)) commit(path.join(at, "go.mod"), `// A comment.\nmodule ${name}\n\ngo 1.24\n`);
  for (const t of tags) git("tag", "-a", t, "-m", t);
  git("push", "-q", "origin", "trunk", "--tags");
  return { dir, git, commit };
}
function preflight(dir, ...args) {
  const r = spawnSync(path.join(layer, "preflight.sh"), [dir, ...args], { encoding: "utf8", env });
  const facts = Object.fromEntries(r.stdout.trim().split("\n").map((l) => [l.split(/\s+/, 1)[0], l.replace(/^\S+\s+/, "")]));
  return { code: r.status, out: r.stdout.trim(), ...facts };
}

test("the facts come from the default branch on origin, not from the checkout", () => {
  const { dir, git, commit } = checkout({ ".": "example.com/x" }, ["v1.2.0"]);
  commit("a.go", "package x\n");
  git("push", "-q", "origin", "trunk");
  const pushed = git("rev-parse", "HEAD");
  commit("b.go", "package x\n");
  git("tag", "v1.9.0");
  git("checkout", "-q", "-b", "other");
  const r = preflight(dir);
  assert.deepEqual([r.code, r.branch, r.commit, r.module, r.major, r.last, r.prefix, r.changes],
    [0, "trunk", pushed, "example.com/x", "v0 or v1", "v1.2.0", "none", "1"]);
  assert.equal(git("rev-parse", "--abbrev-ref", "HEAD"), "other");
});

test("the last release is the highest version, without prereleases and other tags", () => {
  assert.equal(preflight(checkout({ ".": "example.com/x" }, ["v1.9.0", "v1.10.0", "v1.11.0-rc.1", "v2", "nightly", "client/v1.12.0"]).dir).last, "v1.10.0");
  assert.equal(preflight(checkout({ ".": "example.com/x" }).dir).last, "none");
});

test("a tag that moved on origin stops the script only if it is the last release", () => {
  const { dir, git } = checkout({ ".": "example.com/x" }, ["v1.0.0", "nightly"]);
  const move = (tag) => { git("push", "-q", "-f", "origin", `trunk~1:refs/tags/${tag}`); return preflight(dir); };
  assert.equal(move("nightly").last, "v1.0.0");
  assert.match(move("v1.0.0").out, /^error: the tag v1\.0\.0 on origin cannot be fetched/);
});

test("the last release is fetched if the checkout does not have it yet", () => {
  const { dir, git } = checkout({ ".": "example.com/x" }, ["v1.0.0"]);
  git("tag", "-d", "v1.0.0");
  assert.deepEqual([preflight(dir).last, git("tag")], ["v1.0.0", "v1.0.0"]);
});

test("the repo is read from any form of origin's URL, without a token in it", () => {
  const { dir } = checkout({ ".": "example.com/x" });
  const real = spawnSync("which", ["git"], { encoding: "utf8" }).stdout.trim();
  const shim = path.join(tmp, "shim");
  fs.mkdirSync(shim);
  for (const url of ["git@github.com:o/r.git", "ssh://git@github.com/o/r", "https://github.com/o/r.git", "https://x-access-token:secret@github.com/o/r"]) {
    // A stand-in for git prints this URL, and hands every other call to git.
    fs.writeFileSync(path.join(shim, "git"), `#!/bin/sh\n[ "$1 $2" = "remote get-url" ] && { echo '${url}'; exit; }\nexec ${real} "$@"\n`, { mode: 0o755 });
    const r = spawnSync(path.join(layer, "preflight.sh"), [dir], { encoding: "utf8", env: { ...env, PATH: `${shim}:${env.PATH}` } });
    assert.match(r.stdout, /^repo {5}o\/r$/m, url);
  }
});

test("the module's path says which major versions it can have", () => {
  const tags = ["v1.4.0", "v2.3.0", "v3.0.0"];
  const at = (name) => { const r = preflight(checkout({ ".": name }, tags).dir); return [r.major, r.last, r.prefix]; };
  assert.deepEqual(at("example.com/x"), ["v0 or v1", "v1.4.0", "none"]);
  assert.deepEqual(at("example.com/x/v2"), ["v2", "v2.3.0", "none"]);
  assert.deepEqual(at("example.com/x/v4"), ["v4", "v3.0.0", "none"]);
  assert.deepEqual(at("gopkg.in/x.v2"), ["v2", "v2.3.0", "none"]);
});

test("the tag of a module in a subdirectory starts with that directory, without the major version", () => {
  const { dir, git, commit } = checkout({ ".": "example.com/x", client: "example.com/x/client", "client/v2": "example.com/x/client/v2",
    v3: "example.com/x/v3", "api/v2": "example.com/x/api/v2/v2", "testdata/a": "example.com/a" }, ["v1.0.0", "client/v1.1.0", "client/v2.5.0", "v3.1.0"]);
  commit("client/a.go", "package client\n");
  git("push", "-q", "origin", "trunk");
  const at = (d) => { const r = preflight(dir, d); return [r.prefix, r.last, r.changes]; };
  // A nested module is not a part of the module around it.
  assert.deepEqual(at("."), ["none", "v1.0.0", "0"]);
  assert.deepEqual(at("client/"), ["client/", "v1.1.0", "1"]);
  assert.deepEqual(at("./client/v2"), ["client/", "v2.5.0", "0"]);
  assert.deepEqual(at("v3"), ["none", "v3.1.0", "0"]);
  const r = preflight(dir);
  assert.equal(r.code, 1);
  assert.match(r.out, /^error: the repo has several modules/);
  assert.doesNotMatch(r.out, /testdata/);
});

test("a checkout without the module, or without any, is an error", () => {
  const { dir } = checkout({ client: "example.com/x/client" });
  assert.equal(preflight(dir).prefix, "client/");
  assert.match(preflight(dir, "server").out, /^error: server does not hold a module\. These directories do: client$/);
  assert.match(preflight(checkout({}).dir).out, /^error: origin\/trunk does not hold a go\.mod$/);
  assert.match(preflight(tmp).out, /^error: .* is not a git checkout$/);
});

const bin = path.join(tmp, "bin");
fs.mkdirSync(bin);
// Each poll is a list of [state, name], or an error. The stand-in splits the
// list of a commit into checks and statuses, as GitHub does.
fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const polls = JSON.parse(fs.readFileSync(process.env.POLLS, "utf8"));
const at = Number(fs.readFileSync(process.env.POLLS + ".at", "utf8"));
const poll = polls[Math.min(at, polls.length - 1)];
const args = process.argv.slice(2);
if (poll.error) { console.error(poll.error); process.exit(1); }
const status = (x) => x[1].startsWith("status-");
const tag = args[args.indexOf("--branch") + 1];
const list = args[0] === "run" ? (tag === "v1.0.0" ? poll : []) : args.some((a) => a.includes("/check-runs")) ? poll.filter((x) => !status(x)) : poll.filter(status);
for (const [state, name] of list) console.log([state, name, "https://ci/" + name].join("\\t"));
`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, "sleep"), `#!/usr/bin/env bash
echo $(($(cat "$POLLS.at") + 1)) > "$POLLS.at"
`, { mode: 0o755 });
const SHA = "a".repeat(40);
let waits = 0;
function wait(polls, ...tag) {
  const file = path.join(tmp, `polls-${++waits}.json`);
  fs.writeFileSync(file, JSON.stringify(polls));
  fs.writeFileSync(`${file}.at`, "0");
  const r = spawnSync(path.join(layer, "wait-runs.sh"), ["o/r", SHA, ...tag], { encoding: "utf8", timeout: 60000, env: { ...env, PATH: `${bin}:${env.PATH}`, POLLS: file } });
  return [r.status, r.stdout.trim()];
}

test("the wait ends once every run has finished", () => {
  for (const tag of [[], ["v1.0.0"]]) {
    const on = tag[0] || SHA;
    assert.deepEqual(wait([[], [["queued", "a"]], [["success", "a"], ["in_progress", "b"]], [["success", "a"], ["skipped", "b"]]], ...tag), [0, `green: 2 finished on ${on}`]);
    assert.deepEqual(wait([[["failure", "a"], ["in_progress", "b"]], [["failure", "a"], ["success", "b"]]], ...tag), [1, "red: a (failure) https://ci/a"]);
    assert.deepEqual(wait([[]], ...tag), [3, `none: GitHub reports no run on ${on}`]);
  }
});

test("a workflow that starts when another finishes is waited for", () => {
  assert.equal(wait([[["success", "a"]], [["success", "a"], ["queued", "b"]], [["success", "a"], ["cancelled", "b"]]])[0], 1);
});

test("a commit's statuses count beside its checks", () => {
  assert.deepEqual(wait([[["success", "a"], ["pending", "status-b"]], [["success", "a"], ["error", "status-b"]]]), [1, "red: status-b (error) https://ci/status-b"]);
});

test("a run that waits for an approval ends the wait, once nothing else runs", () => {
  assert.deepEqual(wait([[["waiting", "a"], ["in_progress", "b"]], [["waiting", "a"], ["success", "b"]]], "v1.0.0"), [4, "approval: a (waiting) https://ci/a"]);
});

test("a failed call is not an outcome, and only a lasting error ends the wait", () => {
  assert.equal(wait([{ error: "HTTP 502" }, [["success", "a"]]])[0], 0);
  assert.deepEqual(wait([{ error: "HTTP 401: Bad credentials" }]), [6, "API error: HTTP 401: Bad credentials"]);
});
