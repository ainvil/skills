// Tests of the audit skill's scripts/split-diff.py and scripts/parts.py: which files they take for code.
// Run with `node --test tests/hooks/audit-files.test.mjs`.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const scripts = path.join(root, "plugins", "nvl", "skills", "audit", "scripts");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-audit-files-"));
const repo = path.join(tmp, "repo");
const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
const write = (name, content) => {
  fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
  fs.writeFileSync(path.join(repo, name), content);
};
// Long enough that a change to the last line gives a hunk without the first one.
const body = (last) => Array.from({ length: 20 }, (_, i) => `line ${i}\n`).join("") + `${last}\n`;

fs.mkdirSync(repo);
git("init", "-q");
write("bin/edited", `#!/usr/bin/env bash\n${body("old")}`);
write("bin/deleted", `#!/bin/sh\n${body("old")}`);
write("bin/renamed-from", `#!/bin/sh\n${body("renamed")}`);
write("src/app.py", "x = 1\n");
write("LICENSE", body("old"));
write("bin/notes.txt", `#!/bin/sh\n${body("old")}`);
write("bin/data", Buffer.from([0, 255, 254, 10]));
write("tests/run", `#!/bin/sh\n${body("old")}`);
fs.symlinkSync("edited", path.join(repo, "bin/link"));
git("add", "-A");
git("commit", "-qm", "base");
write("bin/edited", `#!/usr/bin/env bash\n${body("new")}`);
fs.rmSync(path.join(repo, "bin/deleted"));
git("mv", "bin/renamed-from", "bin/renamed-to");
write("bin/new", "#!/bin/sh\necho new\n");
write("src/app.py", "x = 2\n");
write("LICENSE", body("new"));
write("bin/notes.txt", `#!/bin/sh\n${body("new")}`);
write("bin/data", Buffer.from([0, 255, 253, 10]));
fs.rmSync(path.join(repo, "bin/link"));
fs.symlinkSync("new", path.join(repo, "bin/link"));
write("tests/run", `#!/bin/sh\n${body("new")}`);
git("add", "-A");
git("commit", "-qm", "head");

const diff = path.join(tmp, "change.diff");
fs.writeFileSync(diff, git("diff", "-M", "HEAD~1", "HEAD"));

const run = (script, ...args) => spawnSync("python3", [path.join(scripts, script), ...args], { encoding: "utf8" });

function split(tree, ...flags) {
  const out = path.join(tmp, "code.diff");
  const r = run("split-diff.py", diff, tree, out, ...flags);
  if (r.status !== 0) return { status: r.status, stderr: r.stderr };
  const code = [...fs.readFileSync(out, "utf8").matchAll(/^diff --git a\/.* b\/(.*)$/gm)].map((m) => m[1]);
  return { status: 0, code: code.sort(), other: r.stdout.trim().split("\n").sort() };
}

function parts(...args) {
  const r = run("parts.py", repo, ...args);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).flatMap((p) => p.files).sort();
}

test("split-diff.py keeps each script without an extension: edited, deleted, new or renamed", () => {
  const r = split(repo);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(fs.readFileSync(diff, "utf8"), /^.#!\/usr\/bin\/env bash/m, "the hunk does not show line 1");
  assert.deepEqual(r.code, ["bin/deleted", "bin/edited", "bin/new", "bin/renamed-to", "src/app.py", "tests/run"]);
  assert.deepEqual(r.other, ["LICENSE", "bin/data", "bin/link", "bin/notes.txt"]);
});

test("split-diff.py with --ext keeps the files with that extension alone", () => {
  const r = split(repo, "--ext", "txt");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.code, ["bin/notes.txt"]);
});

test("split-diff.py counts a file without an extension as code if the tree lacks it", () => {
  const tree = path.join(tmp, "tree");
  fs.cpSync(repo, tree, { recursive: true, verbatimSymlinks: true });
  fs.rmSync(path.join(tree, "LICENSE"));
  const r = split(tree);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.code, ["LICENSE", "bin/deleted", "bin/edited", "bin/new", "bin/renamed-to", "src/app.py", "tests/run"]);
  assert.deepEqual(r.other, ["bin/data", "bin/link", "bin/notes.txt"]);
});

// The names that Git quotes in a diff: a character outside ASCII, a double quote, a backslash and a control character.
// The directory `d b` puts a second " b/" in the header.
const quoted = ["é", 'd b/é"', 'q"t', "b\\s", "t\tb", "日本 b"];

for (const quotePath of ["true", "false"]) {
  test(`split-diff.py reads the paths that Git quotes with core.quotePath=${quotePath}`, () => {
    const dir = path.join(tmp, `quoted-${quotePath}`);
    const at = (...args) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", `core.quotePath=${quotePath}`, ...args], { encoding: "utf8" });
    const put = (name, content) => {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), content);
    };
    fs.mkdirSync(dir);
    at("init", "-q");
    put("a.md", "old\n");
    put("plain.py", body("renamed"));
    put("ü.py", body("renamed back"));
    at("add", "-A");
    at("commit", "-qm", "base");
    put("a.md", "new\n");
    at("mv", "plain.py", "ö.py");
    at("mv", "ü.py", "unquoted.py");
    for (const name of quoted) {
      put(`${name}.py`, "x = 1\n");
      put(`${name}.md`, "Text.\n");
      put(name, "#!/bin/sh\n");
      put(`${name}-data`, "data\n");
    }
    at("add", "-A");
    const change = path.join(tmp, "quoted.diff");
    const out = path.join(tmp, "quoted-code.diff");
    fs.writeFileSync(change, at("diff", "-M", "--cached"));
    const r = run("split-diff.py", change, dir, out);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trimEnd().split("\n").sort(), ["a.md", ...quoted.flatMap((n) => [`${n}.md`, `${n}-data`])].sort());
    assert.match(r.stderr, new RegExp(`^${2 * quoted.length + 2} code files`));
    assert.equal(fs.readFileSync(out, "utf8").match(/^diff --git /gm).length, 2 * quoted.length + 2);
  });
}

test("parts.py lists the scripts without an extension at the ref", () => {
  assert.deepEqual(parts("HEAD", "bin", "src"), ["bin/edited", "bin/new", "bin/renamed-to", "src/app.py"]);
  assert.deepEqual(parts("HEAD~1", "bin"), ["bin/deleted", "bin/edited", "bin/renamed-from"]);
  assert.deepEqual(parts("HEAD", "tests", "--tests"), ["tests/run"]);
});

test("parts.py with --ext lists the files with that extension alone", () => {
  assert.deepEqual(parts("HEAD", "bin", "--ext", "txt"), ["bin/notes.txt"]);
});

after(() => fs.rmSync(tmp, { recursive: true, force: true }));
