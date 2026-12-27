// Tests of the profile's `language` as a map from a repo's name to its
// language: which text the skills get, and what a wrong map reports.
// The test needs the renderer's packages: run `npm ci` in plugins/nvl first.
// Then run `node --test tests/render/languages.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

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
const env = { ...process.env, TMPDIR: tmp, CLAUDE_SKILLS_CEILING_DIR: tmp, CLAUDE_SKILLS_USER_CONFIG: path.join(tmp, "no-user.yml") };
const renderer = path.join(plugin, "scripts", "render.mjs");
function node(cwd, args, input = "") {
  const r = spawnSync("node", [renderer, ...args], { cwd, input, encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const skill = (cwd, name) => node(cwd, [path.join(plugin, "skills", name)]);
const MAP = "language:\n  models: r\n  api: other\n";

const R = "testthat::test_local", OTHER = "Take them from the first of these places";
const forModels = (cwd) => {
  const text = skill(cwd, "check");
  assert.ok(text.includes(R) && !text.includes(OTHER) && !text.includes("**For "), text);
};
const forApi = (cwd) => {
  const text = skill(cwd, "check");
  assert.ok(text.includes(OTHER) && !text.includes(R) && !text.includes("**For "), text);
  assert.match(text, /The repo's language does not have a layer/);
};

test("outside a repo, a skill holds the text of each language after the names of its repos", () => {
  const ws = workspace(MAP);
  fs.mkdirSync(path.join(ws, "notes"));
  for (const cwd of [ws, path.join(ws, "notes")]) {
    const text = skill(cwd, "check");
    const at = ["**For `models`:**\n\n## The gates", R, "**For every other repo:**\n\n## The gates", OTHER].map((s) => text.indexOf(s));
    assert.ok(at[0] > 0 && at.every((x, i) => i === 0 || x > at[i - 1]), `${cwd}: ${at}`);
  }
});

test("inside a repo, a skill holds only the text of its language", () => {
  const ws = workspace(MAP);
  for (const dir of ["models/R", "api/src", "unlisted/.git"]) fs.mkdirSync(path.join(ws, dir), { recursive: true });
  for (const dir of ["models", "models/R"]) forModels(path.join(ws, dir));
  for (const dir of ["api", "api/src", "unlisted"]) forApi(path.join(ws, dir));
});

test("in a worktree, the repo is the one of the main checkout", () => {
  const ws = workspace(MAP);
  const git = (...args) => { const r = spawnSync("git", args, { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
  for (const [repo, check] of [["models", forModels], ["api", forApi]]) {
    const main = path.join(ws, repo), tree = path.join(ws, ".tasks", "1-x", "worktrees", `tree-of-${repo}`);
    fs.rmSync(path.join(main, ".git"), { recursive: true });
    git("init", "-q", main);
    git("-C", main, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "Start");
    git("-C", main, "worktree", "add", "-q", tree);
    check(tree);
  }
});

test("a workspace root that is a repo itself counts as a repo only if the map lists it", () => {
  const ws = workspace(MAP);
  fs.mkdirSync(path.join(ws, ".git"));
  assert.match(skill(ws, "check"), /\*\*For `models`:\*\*/);
  const listed = workspace(`language: { "${n + 1}": r }\n`);
  fs.mkdirSync(path.join(listed, ".git"));
  forModels(listed);
});

test("inside a repo, every skill holds the text that it has for a project of that language", async () => {
  const ws = workspace(MAP);
  const names = fs.readdirSync(path.join(plugin, "skills")).filter((s) => fs.existsSync(path.join(plugin, "skills", s, "template.md.njk")));
  // These differ on purpose: the map in work.py's --lang, the repos of the
  // release target, a phrase or two on the project's language, and the
  // workspace's path.
  const same = (text, dir) => text.replaceAll(dir, "WS").replaceAll(/ --lang \S+/g, "")
    .replace(/The `cran` target is only for[^]*?and stop\./, "Every package here goes to the `cran` target.")
    .replace("The repo's language does not have a layer", "The project does not name a language that has a layer")
    .replace("Each repo is an R package", "Each repo is a repo")
    .replace(/, and the package's tools run as the `check` skill describes/, "");
  const text = async (dir, repo, name) =>
    same((await promisify(execFile)("node", [renderer, path.join(plugin, "skills", name)], { cwd: path.join(dir, repo), env })).stdout, dir);
  const todo = [["models", "r"], ["api", "other"]].flatMap(([repo, language]) => {
    const one = workspace(`language: ${language}\n`);
    return names.map((name) => async () => assert.equal(await text(ws, repo, name), await text(one, repo, name), `${name} in ${repo}`));
  });
  // Four renders at a time, since each starts a process.
  await Promise.all([1, 2, 3, 4].map(async () => { while (todo.length) await todo.shift()(); }));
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
  assert.match(skill(path.join(workspace(MAP), "api"), "work"), /work\.py --lang models=r add /);
  assert.match(skill(workspace("language: r\n"), "work"), /work\.py --lang r add /);
  assert.match(skill(workspace("language: { x: other }\n"), "work"), /work\.py add /);
});

test("the default release target is only for the repos whose language has it", () => {
  const ws = workspace(MAP);
  const text = skill(ws, "release");
  assert.match(skill(path.join(ws, "models"), "release"), /The `cran` target is only for `models`\./);
  assert.match(skill(path.join(ws, "api"), "release"), /does not name a release target/);
  assert.match(text, /The `cran` target is only for `models`\./);
  assert.doesNotMatch(text, /Every package here/);
  assert.match(skill(workspace(`${MAP}release: { target: cran }\n`), "release"), /Every package here goes to the `cran` target/);
  assert.match(skill(workspace(`${MAP}release: { target: none }\n`), "release"), /does not name a release target/);
});

test("languages with different default release targets each get the steps of their own", () => {
  const CRAN = "## 0. Resolve the target", TAG = "## 3. Push the tag", RENDER = "render-skill.sh";
  const parts = (text) => [CRAN, TAG, RENDER].map((s) => text.includes(s));
  // The order of the map does not matter.
  for (const map of ["{ models: r, api: go }", "{ api: go, models: r }"]) {
    const ws = workspace(`language: ${map}\n`);
    const root = skill(ws, "release");
    assert.deepEqual(parts(root), [false, false, true], map);
    assert.match(root, /The `cran` target is only for `models`\.\n/);
    assert.match(root, /The `tag` target is only for `api`\.\n/);
    assert.deepEqual(parts(skill(path.join(ws, "models"), "release")), [true, false, true], map);
    assert.deepEqual(parts(skill(path.join(ws, "api"), "release")), [false, true, true], map);
  }
  const one = skill(workspace("language: { api: go, web: other }\n"), "release");
  assert.deepEqual(parts(one), [false, true, false]);
  assert.match(one, /The `tag` target is only for `api`\.\nNo other repo has a release target/);
});

test("the tag target holds none of the steps that only CRAN has", () => {
  const text = skill(workspace("language: go\n"), "release");
  assert.match(text, /Every package here goes to the `tag` target/);
  assert.doesNotMatch(text, /CRAN|tracking issue|prep PR|`\/work`|upload(?!\.)|\/5\]/);
});

test("a map gets the path-scoped rules of every language that it names", () => {
  const rStyle = /^path part \d+: .*\br-style\b/m;
  const rules = (map) => node(workspace(`language: ${map}\n`), ["--rules", "0"]);
  for (const map of ["{ models: r, api: other }", "{ models: r, api: go }", "{ api: other }"]) assert.match(rules(map), rStyle, map);
  assert.doesNotMatch(rules("{ api: go }"), rStyle);
});

test("a map can name every language layer, and each repo gets the text of its own", () => {
  const ws = workspace("language: { models: r, api: go }\n");
  const GO = "Run the repo's one entry point for its checks";
  const parts = (cwd) => [R, GO, OTHER].map((s) => skill(cwd, "check").includes(s));
  assert.deepEqual(parts(ws), [true, true, true]);
  assert.deepEqual(parts(path.join(ws, "models")), [true, false, false]);
  assert.deepEqual(parts(path.join(ws, "api")), [false, true, false]);
});

test("a wrong language is reported with its repo, and only that repo takes the default", () => {
  const text = skill(workspace("language: { models: r, api: cobol }\n"), "work");
  assert.match(text, /project\.language\.api should be one of r, go, other; its default is used/);
  assert.match(text, /--lang models=r add/);
  // A repo has one language, so a list is wrong too.
  assert.match(skill(workspace("language: { api: [r, other] }\n"), "work"), /project\.language\.api should be one of/);
  assert.match(skill(workspace("language: [r, other]\n"), "work"), /project\.language should be one of r, go, other, or a map from a repo/);
});
