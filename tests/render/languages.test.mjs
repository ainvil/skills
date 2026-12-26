// Tests of the profile's `language` as a map from a repo's name to its
// language: which text the skills get, and what a wrong map reports.
// The test needs the renderer's packages: run `npm ci` in plugins/nvl first.
// Then run `node --test tests/render/languages.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const plugin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../plugins/nvl");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-languages-")));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

// A workspace with the profile, and the repos `models` and `api` in it.
let n = 0;
function workspace(profile) {
  const ws = path.join(tmp, String(++n));
  fs.mkdirSync(path.join(ws, ".claude", "skill-config"), { recursive: true });
  fs.writeFileSync(path.join(ws, ".claude", "skill-config", "project.yml"), profile);
  for (const repo of ["models", "api"]) fs.mkdirSync(path.join(ws, repo, ".git"), { recursive: true });
  return ws;
}
function node(cwd, args, input = "") {
  const r = spawnSync("node", [path.join(plugin, "scripts", "render.mjs"), ...args], { cwd, input, encoding: "utf8",
    env: { ...process.env, TMPDIR: tmp, CLAUDE_SKILLS_CEILING_DIR: tmp, CLAUDE_SKILLS_USER_CONFIG: path.join(tmp, "no-user.yml") } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const skill = (cwd, name) => node(cwd, [path.join(plugin, "skills", name)]);
const MAP = "language:\n  models: r\n  api: other\n";

test("a skill holds the text of each language after the names of its repos, from the root and from each repo", () => {
  const ws = workspace(MAP);
  for (const cwd of [ws, path.join(ws, "models"), path.join(ws, "api")]) {
    const text = skill(cwd, "check");
    const at = ["**For `models`:**\n\n## The gates", "testthat::test_local", "**For every other repo:**\n\n## The gates", "the gates are each repo's own"].map((s) => text.indexOf(s));
    assert.ok(at[0] > 0 && at.every((x, i) => i === 0 || x > at[i - 1]), `${cwd}: ${at}`);
  }
});

test("every skill holds the same text from the root and from inside a repo", () => {
  const ws = workspace(MAP);
  const names = fs.readdirSync(path.join(plugin, "skills")).filter((s) => fs.existsSync(path.join(plugin, "skills", s, "template.md.njk")));
  for (const name of names) assert.equal(skill(path.join(ws, "models"), name), skill(ws, name), name);
});

test("the repos of one language share its text", () => {
  for (const [map, names] of [["{ a: r, b: r }", "`a` and `b`"], ["{ a: r, x: other, b: r, c: r }", "`a`, `b` and `c`"]]) {
    const text = skill(workspace(`language: ${map}\n`), "check");
    assert.equal(text.split(`**For ${names}:**\n\n## The gates`).length, 2, text);
  }
});

test("a map without a language that has a layer gives the text of a project without a language", () => {
  const body = (text) => text.slice(text.indexOf("\n"));
  for (const name of ["check", "work", "release"]) {
    assert.equal(body(skill(workspace("language: { api: other }\n"), name)), body(skill(workspace(""), name)), name);
  }
});

test("the work skill passes the map to work.py, without the repos that need no layer", () => {
  assert.match(skill(workspace("language: { a: r, x: other, b: r }\n"), "work"), /work\.py --lang a=r,b=r add /);
  assert.match(skill(workspace("language: r\n"), "work"), /work\.py --lang r add /);
  assert.match(skill(workspace("language: { x: other }\n"), "work"), /work\.py add /);
});

test("the default release target is only for the repos whose language has it", () => {
  const text = skill(workspace(MAP), "release");
  assert.match(text, /The `cran` target is only for `models`\./);
  assert.doesNotMatch(text, /Every package here/);
  assert.match(skill(workspace(`${MAP}release: { target: cran }\n`), "release"), /Every package here goes to the `cran` target/);
  assert.match(skill(workspace(`${MAP}release: { target: none }\n`), "release"), /does not name a release target/);
});

test("a map keeps the path-scoped rules of every language", () => {
  for (const map of [MAP, "language: { api: other }\n"]) {
    assert.match(node(workspace(map), ["--rules", "0"]), /^path part \d+: .*\br-style\b/m);
  }
});

test("a wrong language is reported with its repo, and only that repo takes the default", () => {
  const text = skill(workspace("language: { models: r, api: cobol }\n"), "work");
  assert.match(text, /project\.language\.api should be one of r, other; its default is used/);
  assert.match(text, /--lang models=r add/);
  // A repo has one language, so a list is wrong too.
  assert.match(skill(workspace("language: { api: [r, other] }\n"), "work"), /project\.language\.api should be one of/);
  assert.match(skill(workspace("language: [r, other]\n"), "work"), /project\.language should be one of r, other, or a map from a repo/);
});
