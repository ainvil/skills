// Tests of the merge skill's merge.py and of `work.py clean`, on real git repos
// with a stand-in for gh that answers from a JSON file.
// Run with `node --test tests/hooks/merge.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const skills = path.join(root, "plugins", "nvl", "skills");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-merge-")));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const bin = path.join(tmp, "bin");
fs.mkdirSync(bin);
// A view of the PR takes the next of `heads` and of `mergeable`, and the last one over and over.
fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const gh = JSON.parse(fs.readFileSync(process.env.GH, "utf8"));
const args = process.argv.slice(2);
const call = args.join(" ");
const say = (value) => { console.log(JSON.stringify(value)); process.exit(0); };
if (gh.fail && call.includes(gh.fail)) { console.error("HTTP 502"); process.exit(1); }
if (call.startsWith("repo view")) say({ nameWithOwner: "o/r", defaultBranchRef: { name: "main" }, viewerPermission: gh.permission || "ADMIN" });
if (call.startsWith("pr view")) {
  const head = gh.heads[0];
  const mergeable = gh.mergeable || ["MERGEABLE"];
  const next = (list) => list.length > 1 ? list.slice(1) : list;
  fs.writeFileSync(process.env.GH, JSON.stringify({ ...gh, heads: next(gh.heads), mergeable: next(mergeable) }));
  say({ number: 1, state: "OPEN", isDraft: false, baseRefName: "main", headRefName: "topic", body: "", author: { login: "me" }, ...gh.pr, headRefOid: head, mergeable: mergeable[0] });
}
if (call.startsWith("pr list")) say([{ number: 1, state: "OPEN", url: "u", body: "", ...gh.pr, headRefOid: gh.heads[0] }]);
if (call === "api user") say({ login: "me" });
if (call.includes("graphql")) say([{ data: { repository: { pullRequest: { reviewThreads: { nodes: gh.threads || [] } } } } }]);
const issue = call.match("issues/([0-9]+)/comments")?.[1];
if (issue && issue !== "1") say(gh.issues?.[issue] || [[]]);
const pages = call.includes("pulls?") ? gh.open : call.includes("/reviews") ? gh.reviews : gh.comments;
say(pages || [[]]);
`, { mode: 0o755 });

const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env, stdio: "pipe" }).trim();
function commit(dir, file) {
  fs.writeFileSync(path.join(dir, file), file);
  git(dir, "add", file);
  git(dir, "commit", "-qm", file);
  return git(dir, "rev-parse", "HEAD");
}

let runs = 0;
// A workspace with a clone of o/r, whose branch `topic` is PR 1 and sits in `where`.
function setup(where = "env") {
  const ws = path.join(tmp, `ws-${runs++}`);
  const origin = path.join(ws, "github.com", "o", "r.git");
  const main = path.join(ws, "r");
  fs.mkdirSync(ws);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin], { env });
  execFileSync("git", ["clone", "-q", origin, main], { env, stdio: "pipe" });
  git(main, "checkout", "-qB", "main");
  commit(main, "a");
  git(main, "push", "-qu", "origin", "main");
  const wt = { env: path.join(ws, ".tasks", "1-x", "worktrees", "r"), plain: path.join(ws, "plain"), main }[where];
  if (where === "main") git(main, "checkout", "-qb", "topic");
  else git(main, "worktree", "add", "-qb", "topic", wt);
  if (where === "env") fs.writeFileSync(path.join(ws, ".tasks", "1-x", "manifest.json"), JSON.stringify({ id: "1-x", language: null, packages: { r: { branch: "topic" } } }));
  const head = commit(wt, "b");
  push(wt);
  return { ws, main, wt, head };
}
const push = (wt) => git(wt, "push", "-q", "origin", "+HEAD:refs/heads/topic", "+HEAD:refs/pull/1/head");
// Merges PR 1 on the remote, and deletes its branch there.
function land(s) {
  const other = path.join(s.ws, "other");
  execFileSync("git", ["clone", "-q", path.join(s.ws, "github.com", "o", "r.git"), other], { env });
  git(other, "merge", "-q", "--no-ff", "-m", "merge", s.head);
  git(other, "push", "-q", "origin", "main", ":topic");
  return git(other, "rev-parse", "HEAD");
}
function python(s, gh, code, script, args, cwd) {
  const file = path.join(s.ws, "gh.json");
  fs.writeFileSync(file, JSON.stringify({ heads: [s.head], ...gh }));
  const argv = code ? ["-c", code, path.dirname(script), ...args] : [script, ...args];
  const r = spawnSync("python3", argv, { cwd, encoding: "utf8", timeout: 60000, env: { ...env, PYTHONDONTWRITEBYTECODE: "1", GH: file, WORK_WORKSPACE: s.ws } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
// Runs merge.py without its pauses between two reads of the PR.
const merge = (s, gh, ...args) => python(s, gh, "import sys, time; sys.path.insert(0, sys.argv[1]); time.sleep = lambda n: None; import merge; sys.exit(merge.main(sys.argv[2:]))", path.join(skills, "merge", "scripts", "merge.py"), args, s.main);
const clean = (s, gh) => python(s, gh, "", path.join(skills, "work", "scripts", "work.py"), ["clean", "1-x"], s.main);
const merged = { pr: { state: "MERGED" } };

test("check prints the facts and a line for each check that passes", () => {
  const s = setup();
  const r = merge(s, {}, "check", "#1");
  assert.equal(r.code, 0, r.err);
  for (const line of ["PR=1", "REPO=o/r", "BASE=main", "BRANCH=topic", `PKG_DIR=${s.main}`, `WT=${s.wt}`, "ID=1-x", "state: open"]) assert.ok(r.out.split("\n").includes(line), line);
  assert.match(r.out, /^head: \w{40} holds every commit/m);
  assert.match(r.out, /^riders: none of the 0 other/m);
  assert.match(r.out, /^approval: not needed/m);
  assert.match(r.out, /^discussion: 0 comments, 0 reviews .*, 0 unresolved threads$/m);
});

test("check stops on a closed PR and on missing rights", () => {
  const s = setup();
  for (const gh of [merged, { permission: "READ" }, { permission: "TRIAGE" }]) {
    const r = merge(s, gh, "check", "1");
    assert.equal(r.code, 1);
    assert.match(r.out, /^STOP: /m);
  }
});

test("check waits for a push to show, and stops on a commit that was not pushed", () => {
  const s = setup();
  const head = commit(s.wt, "c");
  assert.match(merge(s, {}, "check", "1").out, /^STOP: the PR's head is .* has commits that it lacks/m);
  push(s.wt);
  const r = merge(s, { heads: [s.head, s.head, head] }, "check", "1");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`^head: ${head} holds`, "m"));
});

test("check stops on a conflict with the base, and still prints the discussion", () => {
  const s = setup();
  for (const mergeable of [["CONFLICTING"], ["UNKNOWN", "UNKNOWN", "CONFLICTING"]]) {
    const r = merge(s, { mergeable }, "check", "1");
    assert.equal(r.code, 1, r.err);
    assert.deepEqual(r.out.match(/^STOP: .*$/gm), ["STOP: the PR conflicts with its base branch main."]);
    assert.match(r.out, /^discussion: /m);
  }
});

test("check asks again until GitHub knows whether the PR conflicts, and never passes without an answer", () => {
  const s = setup();
  const known = merge(s, { mergeable: ["UNKNOWN", "UNKNOWN", "MERGEABLE"] }, "check", "1");
  assert.equal(known.code, 0, known.err);
  assert.match(known.out, /^conflicts: none with main$/m);
  const unknown = merge(s, { mergeable: ["UNKNOWN"] }, "check", "1");
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /^UNKNOWN: GitHub has not worked out whether the PR conflicts with main/m);
  assert.doesNotMatch(unknown.out, /^conflicts:/m);
});

test("a local branch behind the PR's head does not stop the check", () => {
  const s = setup();
  const head = commit(s.wt, "c");
  push(s.wt);
  git(s.wt, "reset", "-q", "--hard", s.head);
  assert.equal(merge(s, { heads: [head] }, "check", "1").code, 0);
});

test("check names each open PR that rides along, on any page, and no other", () => {
  const s = setup();
  const base = git(s.main, "rev-parse", "main");
  const head = commit(s.wt, "c");
  push(s.wt);
  const open = (number, sha) => ({ number, title: `t${number}`, head: { sha } });
  const r = merge(s, { heads: [head], open: [[open(1, head), open(2, "f".repeat(40)), open(3, base)], [open(4, s.head)]] }, "check", "1");
  assert.equal(r.code, 1);
  assert.deepEqual(r.out.match(/^STOP: .*$/gm), ["STOP: #4 rides along: t4"]);
});

test("check asks for an approval of someone else's PR until the user gave one", () => {
  const s = setup();
  const pr = { author: { login: "you" } };
  const review = (login, ...states) => [states.map((state) => ({ user: { login }, state, body: "", submitted_at: "t" }))];
  const approval = (reviews) => merge(s, { pr, reviews }, "check", "1").out.match(/^approval: (\w+)/m)[1];
  assert.equal(approval([[]]), "needed");
  assert.equal(approval(review("you", "APPROVED")), "needed");
  assert.equal(approval(review("me", "DISMISSED")), "needed");
  assert.equal(approval(review("me", "APPROVED", "CHANGES_REQUESTED")), "needed");
  assert.equal(approval(review("me", "CHANGES_REQUESTED", "APPROVED", "COMMENTED")), "given");
});

test("check prints the whole discussion, without what is resolved or says nothing", () => {
  const s = setup();
  const user = { login: "you" };
  const thread = (isResolved, ...bodies) => ({ isResolved, path: "a.R", line: 3, comments: { nodes: bodies.map((body) => ({ createdAt: "t", author: null, body })) } });
  const r = merge(s, {
    comments: [[{ user, created_at: "t", body: "first" }], [{ user, created_at: "t", body: "second page" }]],
    reviews: [[{ user, state: "CHANGES_REQUESTED", body: "", submitted_at: "t" }, { user, state: "COMMENTED", body: "", submitted_at: "t" }, { user, state: "PENDING", body: "my draft" }]],
    threads: [thread(false, "why?", "because"), thread(true, "settled")],
  }, "check", "1");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^discussion: 2 comments, 2 reviews .*, 1 unresolved threads$/m);
  for (const text of ["first", "second page", "review CHANGES_REQUESTED", "my draft", "why?", "because", "ghost"]) assert.ok(r.out.includes(text), text);
  assert.ok(!r.out.includes("settled") && !r.out.includes("COMMENTED"));
});

test("merge and work clean take GitHub's closing keywords for trailers, and no other word", () => {
  const s = setup();
  const bodies = {
    "Fixes #7": ["7"], "closes: #7": ["7"], "RESOLVED  #7": ["7"], "Fix #7\nclose #8\nfixes #7": ["7", "8"],
    "a fixture #3": [], "Fixing #3": [], "the resolver #4": [], "prefix #5": [], "Part of #9": [], "fix\n#6": [],
  };
  for (const skill of ["merge", "work"]) {
    const code = `import sys, json; sys.path.insert(0, sys.argv[1]); import ${skill}; print(json.dumps([${skill}.closing_issues(b) for b in json.loads(sys.argv[2])]))`;
    const r = python(s, {}, code, path.join(skills, skill, "scripts", `${skill}.py`), [JSON.stringify(Object.keys(bodies))], s.main);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(JSON.parse(r.out), Object.values(bodies), skill);
  }
});

test("check prints the comments of each issue that the PR's body closes", () => {
  const s = setup();
  const comment = (body) => ({ user: { login: "you" }, created_at: "t", body });
  const issues = { 7: [[comment("one more step")], [comment("second page")]], 8: [[comment("also this")]], 9: [[comment("only mentioned")]] };
  const check = (body) => merge(s, { pr: { body }, issues, comments: [[comment("on the PR")]] }, "check", "1");
  const r = check("Part of #9.\n\nFixes #7\ncloses #8\nFixes #7\n");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^ISSUES='7 8'$/m);
  assert.match(r.out, /^discussion: 1 comments, /m);
  assert.deepEqual(r.out.match(/^issue: .*$/gm), ["issue: #7, which the PR closes, has 2 comments", "issue: #8, which the PR closes, has 1 comments"]);
  assert.deepEqual(r.out.match(/^--- .*$/gm), ["--- comment, t, you:", "--- comment on issue #7, t, you:", "--- comment on issue #7, t, you:", "--- comment on issue #8, t, you:"]);
  for (const text of ["one more step", "second page", "also this", "on the PR"]) assert.ok(r.out.includes(text), text);
  assert.ok(!r.out.includes("only mentioned"));
  for (const body of ["", null, "Part of #9."]) {
    const none = check(body);
    assert.equal(none.code, 0, none.err);
    assert.match(none.out, /^ISSUES=$/m);
    assert.match(none.out, /^issues: the PR's body does not name any issue of this repo that it closes$/m);
  }
});

test("a read that fails is never reported as a pass", () => {
  const s = setup();
  for (const fail of ["repo view", "pr view", "pulls?", "/reviews", "/comments", "graphql", "api user"]) {
    const r = merge(s, { fail }, "check", "1");
    assert.equal(r.code, 2, fail);
    assert.match(r.err, /^UNKNOWN: .*HTTP 502/m);
  }
  assert.equal(merge(s, { pr: { body: "Fixes #7" }, fail: "issues/7/comments" }, "check", "1").code, 2);
  const r = merge(s, { comments: [[{ body: "no date" }]] }, "check", "1");
  assert.equal(r.code, 2);
  assert.match(r.err, /^UNKNOWN: /m);
});

test("after updates the main checkout and leaves an env to /work clean", () => {
  const s = setup();
  assert.equal(merge(s, {}, "after", "1").code, 1);
  const tip = land(s);
  const r = merge(s, merged, "after", "1");
  assert.equal(r.code, 0, r.err);
  assert.equal(git(s.main, "rev-parse", "HEAD"), tip);
  assert.ok(fs.existsSync(s.wt));
  assert.equal(git(s.main, "rev-parse", "topic"), s.head);
});

test("after fails when the main checkout cannot be updated", () => {
  const s = setup();
  land(s);
  commit(s.main, "diverged");
  const r = merge(s, merged, "after", "1");
  assert.equal(r.code, 2);
  assert.doesNotMatch(r.out, /^checkout:/m);
});

test("after leaves the main checkout for a PR into another branch", () => {
  const s = setup();
  const before = git(s.main, "rev-parse", "HEAD");
  land(s);
  const r = merge(s, { pr: { state: "MERGED", baseRefName: "next" } }, "after", "1");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^checkout: left as it is/m);
  assert.equal(git(s.main, "rev-parse", "HEAD"), before);
});

test("after deletes a branch that the main checkout held, unless work would be lost", () => {
  const branches = (s) => git(s.main, "branch", "--format=%(refname:short)");
  const held = setup("main");
  land(held);
  fs.writeFileSync(path.join(held.main, "b"), "edited");
  assert.match(merge(held, merged, "after", "1").out, /^STOP: .*uncommitted/m);
  git(held.main, "checkout", "-q", "b");
  assert.equal(merge(held, merged, "after", "1").code, 0);
  assert.equal(branches(held), "main");

  const extra = setup("main");
  land(extra);
  commit(extra.main, "c");
  const r = merge(extra, merged, "after", "1");
  assert.equal(r.code, 1);
  assert.match(r.out, /^STOP: the local branch topic has commits/m);
  assert.match(branches(extra), /topic/);
});

test("after prints the removal of a worktree outside an env", () => {
  const s = setup("plain");
  land(s);
  const r = merge(s, merged, "after", "1");
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(`worktree remove ${s.wt}`));
  assert.ok(fs.existsSync(s.wt));
});

test("after does not take the default branch for a fork's branch of the same name", () => {
  const s = setup();
  land(s);
  const r = merge(s, { pr: { state: "MERGED", headRefName: "main" } }, "after", "1");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^branch: no local branch/m);
  assert.equal(git(s.main, "branch", "--show-current"), "main");
});

test("work clean deletes a merged PR's branch after its worktree", () => {
  const s = setup();
  land(s);
  git(s.main, "fetch", "-q", "--prune", "origin");
  const r = clean(s, merged);
  assert.equal(r.code, 0, r.err);
  const commands = r.out.split("Removal commands:")[1].trim().split("\n").map((l) => l.trim());
  assert.deepEqual(commands, [`git -C ${s.main} worktree remove ${s.wt}`, `git -C ${s.main} branch -D topic`, `find ${path.join(s.ws, ".tasks", "1-x")} -type d -exec chmod u+w {} +`, `rm -rf ${path.join(s.ws, ".tasks", "1-x")}`]);
  execFileSync("bash", ["-ec", commands.join("\n")], { env, stdio: "pipe" });
  assert.equal(git(s.main, "branch", "--format=%(refname:short)"), "main");
});

test("work clean names the cd to the workspace before every other command", () => {
  const s = setup();
  land(s);
  const r = clean(s, merged);
  assert.equal(r.code, 0, r.err);
  const commands = r.out.split("\n").filter((l) => /^  (cd|git|find|rm) /.test(l));
  assert.equal(commands[0], `  cd ${s.ws}`);
  assert.match(r.out, /in a call of its own[^]*  cd /);
});

test("work clean removes an env with a read-only directory, and leaves a linked one alone", () => {
  const s = setup();
  land(s);
  git(s.main, "fetch", "-q", "--prune", "origin");
  const task = path.join(s.ws, ".tasks", "1-x");
  const cache = path.join(task, "scratch", "cache", "module");
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, "file"), "", { mode: 0o444 });
  const outside = path.join(s.ws, "outside");
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(task, "scratch", "link"));
  for (const dir of [cache, path.dirname(cache), outside]) fs.chmodSync(dir, 0o555);
  execFileSync("bash", ["-ec", clean(s, merged).out.split("Removal commands:")[1]], { env, stdio: "pipe" });
  assert.ok(!fs.existsSync(task));
  assert.equal(fs.statSync(outside).mode & 0o777, 0o555);
});

test("work clean keeps a branch with commits that its merged PR lacks, or without a merged PR", () => {
  const s = setup();
  assert.doesNotMatch(clean(s, {}).out, /branch -D/);
  land(s);
  assert.match(clean(s, { ...merged, heads: ["f".repeat(40)] }).out, /cannot check unpushed commits: run .* refs\/pull\/1\/head/);
  commit(s.wt, "c");
  const r = clean(s, merged);
  assert.match(r.out, /1 unpushed commit\(s\), which the merged PR lacks/);
  assert.doesNotMatch(r.out, /branch -D/);
});
