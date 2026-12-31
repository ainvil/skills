// The script that finds and pushes the roadmaps and specs on a GitHub wiki,
// run against a local git repo in place of the wiki's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dirname, "../../plugins/nvl/scripts/planning-wiki.py");
const REAL_GIT = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();

// A machine whose git reads https://github.com/ from a folder, and whose gh knows one repo.
function machine({ hasWiki = true, pages = null, wikiError = "", repoError = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "planning-wiki-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const exe = (name, text) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  exe("gh", `echo '{"has_wiki": ${hasWiki}}'`);
  const fail = (url, error) => (error ? `case "$*" in "ls-remote ${url} HEAD") echo "${error}" >&2; exit 128;; esac\n` : "");
  exe("git", fail("https://github.com/acme/app.wiki.git", wikiError)
    + fail("https://github.com/acme/app.git", repoError) + `exec ${REAL_GIT} "$@"`);
  const config = join(dir, "gitconfig");
  writeFileSync(config, `[url "${dir}/hub/"]\n  insteadOf = https://github.com/\n`
    + "[user]\n  name = Test\n  email = test@example.com\n[init]\n  defaultBranch = master\n");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => execFileSync(REAL_GIT, args, { env, encoding: "utf8" });
  git("init", "-q", "--bare", join(dir, "hub/acme/app.git"));
  if (pages) {
    const hub = join(dir, "hub/acme/app.wiki.git");
    git("init", "-q", "--bare", hub);
    commit(git, hub, join(dir, "seed"), pages);
  }
  const run = (...args) => spawnSync("python3", [SCRIPT, ...args], { env, encoding: "utf8" });
  return { dir, git, run, hub: join(dir, "hub/acme/app.wiki.git") };
}

function commit(git, hub, clone, files) {
  git("clone", "-q", hub, clone);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(clone, name), text);
  git("-C", clone, "add", "-A");
  git("-C", clone, "commit", "-q", "-m", "Pages");
  git("-C", clone, "push", "-q", "origin", "HEAD");
}

const PAGES = {
  "Home.md": "Status: open.\n",
  "Rewrite-1.md": "# Store\nStatus: draft.\n",
  "Specification.md": "How the format works.\n",
  "Roadmap.md": "## Goal\n\nMoved here by hand.\n",
  "Spec-Lazy-evaluation.md": "Status: open.\n\n## Problem\n",
  "Spec-Old.md": "Status: dropped on 2026-11-02, because it was not needed.\n",
};

test("lists the roadmaps and specs, and no other page", () => {
  const { run } = machine({ pages: PAGES });
  const out = run("list", "acme/app");
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.stdout.trim().split("\n"), [
    "wiki: pages",
    "roadmap\tnone\tRoadmap.md\thttps://github.com/acme/app/wiki/Roadmap",
    "spec\topen\tSpec-Lazy-evaluation.md\thttps://github.com/acme/app/wiki/Spec-Lazy-evaluation",
    "spec\tdropped\tSpec-Old.md\thttps://github.com/acme/app/wiki/Spec-Old",
  ]);
});

test("tells a wiki that is off from one without a page", () => {
  assert.equal(machine({ hasWiki: false }).run("list", "acme/app").stdout, "wiki: off\n");
  const empty = machine({ wikiError: "remote: Repository not found." }).run("list", "acme/app");
  assert.equal(empty.stdout, "wiki: empty\n");
});

test("does not take a failure for a missing wiki", () => {
  for (const errors of [
    { wikiError: "fatal: Could not resolve host: github.com" },
    { wikiError: "remote: Repository not found.", repoError: "remote: Repository not found." },
  ]) {
    const out = machine(errors).run("list", "acme/app");
    assert.equal(out.status, 1);
    assert.equal(out.stdout, "");
  }
});

test("pushes a page on top of what another session pushed", () => {
  const { dir, git, run, hub } = machine({ pages: PAGES });
  const clone = join(dir, "clone");
  run("list", "acme/app", clone);
  commit(git, hub, join(dir, "other"), { "Spec-Other.md": "Status: open.\n" });
  writeFileSync(join(clone, "Spec-New.md"), "Status: open.\n");
  const out = run("push", clone, "Spec-New.md", "Add the spec");
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, "https://github.com/acme/app/wiki/Spec-New\n");
  const files = git("-C", hub, "ls-tree", "--name-only", "HEAD");
  assert.match(files, /Spec-New\.md/);
  assert.match(files, /Spec-Other\.md/);
});

test("reports a conflict and keeps the other session's text on the wiki", () => {
  const { dir, git, run, hub } = machine({ pages: PAGES });
  const clone = join(dir, "clone");
  run("list", "acme/app", clone);
  commit(git, hub, join(dir, "other"), { "Roadmap.md": "Status: open.\n\nTheirs.\n" });
  writeFileSync(join(clone, "Roadmap.md"), "Status: open.\n\nOurs.\n");
  const out = run("push", clone, "Roadmap.md", "Change the roadmap");
  assert.equal(out.status, 1);
  assert.match(git("-C", hub, "show", "HEAD:Roadmap.md"), /Theirs/);
  assert.match(readFileSync(join(clone, "Roadmap.md"), "utf8"), /Ours/);
});

test("finishes a push once its conflict is resolved, and never publishes the markers", () => {
  const { dir, git, run, hub } = machine({ pages: PAGES });
  const clone = join(dir, "clone");
  run("list", "acme/app", clone);
  commit(git, hub, join(dir, "other"), { "Roadmap.md": "Status: open.\n\nTheirs.\n" });
  writeFileSync(join(clone, "Roadmap.md"), "Status: open.\n\nOurs.\n");
  run("push", clone, "Roadmap.md", "Change the roadmap");
  const again = run("push", clone, "Roadmap.md", "Change the roadmap");
  assert.equal(again.status, 1);
  assert.match(again.stderr, /conflict markers/);
  writeFileSync(join(clone, "Roadmap.md"), "Status: open.\n\nTheirs.\nOurs.\n");
  const out = run("push", clone, "Roadmap.md", "Change the roadmap");
  assert.equal(out.status, 0, out.stderr);
  assert.equal(git("-C", hub, "show", "HEAD:Roadmap.md"), "Status: open.\n\nTheirs.\nOurs.\n");
});

test("lists and pushes beside an edit to another page that is not pushed yet", () => {
  const { dir, git, run, hub } = machine({ pages: PAGES });
  const clone = join(dir, "clone");
  run("list", "acme/app", clone);
  commit(git, hub, join(dir, "other"), { "Spec-Other.md": "Status: open.\n" });
  writeFileSync(join(clone, "Roadmap.md"), "Status: open.\n\nOurs.\n");
  assert.match(run("list", "acme/app", clone).stdout, /Spec-Other/);
  writeFileSync(join(clone, "Spec-Old.md"), "Status: open.\n");
  const out = run("push", clone, "Spec-Old.md", "Reopen the spec");
  assert.equal(out.status, 0, out.stderr);
  assert.match(git("-C", hub, "show", "HEAD:Roadmap.md"), /Moved here by hand/);
  assert.match(readFileSync(join(clone, "Roadmap.md"), "utf8"), /Ours/);
});

test("gives a URL that opens a page with a special character in its name", () => {
  const { run } = machine({ pages: { "Spec-C#-bindings.md": "Status: open.\n" } });
  assert.match(run("list", "acme/app").stdout, /wiki\/Spec-C%23-bindings\n/);
});

test("refuses a page that the list would not find or could not give a state", () => {
  const { dir, run } = machine({ pages: PAGES });
  const clone = join(dir, "clone");
  run("list", "acme/app", clone);
  writeFileSync(join(clone, "Lazy.md"), "Status: open.\n");
  assert.equal(run("push", clone, "Lazy.md", "Add").status, 1);
  assert.match(run("push", clone, "Roadmap.md", "Change").stderr, /no status line/);
});
