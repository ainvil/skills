// Tests of work.py's --lang: which repo provisions an env for which language,
// on real git repos, with a stand-in for Rscript that runs the R layer's hook.
// Run with `node --test tests/hooks/work-languages.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(root, "plugins", "nvl", "skills", "work", "scripts", "work.py");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-work-languages-")));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const bin = path.join(tmp, "bin");
fs.mkdirSync(bin);
// Called as `Rscript env.R <action> <task dir>`. A second setup fails, since the library exists.
fs.writeFileSync(path.join(bin, "Rscript"), `#!/bin/sh
[ "$(basename "$1")" = env.R ] || exit 9
case $2 in
  setup) [ -z "$SETUP_FAILS" ] && mkdir "$3/library" ;;
  describe) echo "Library: $3/library" ;;
  clean) echo "  rm /tmp/tk-x" ;;
esac
`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, "gh"), "#!/bin/sh\necho '[]'\n", { mode: 0o755 });
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, PYTHONDONTWRITEBYTECODE: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { env, stdio: "pipe" });

// A workspace with the repos models, stats and api, each with a remote. Its
// path names github.com, so that work.py reads a GitHub repo from it.
let n = 0;
function workspace() {
  const ws = path.join(tmp, String(++n));
  for (const repo of ["models", "stats", "api"]) {
    const remote = path.join(ws, "github.com", "o", repo);
    fs.mkdirSync(remote, { recursive: true });
    git(remote, "init", "-q", "-b", "main");
    git(remote, "commit", "-q", "--allow-empty", "-m", "a");
    git(ws, "clone", "-q", remote, path.join(ws, repo));
  }
  const work = (lang, ...args) => {
    const r = spawnSync("python3", [script, ...(lang ? ["--lang", lang] : []), ...args], { encoding: "utf8", timeout: 60000, env: { ...env, WORK_WORKSPACE: ws } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const failing = (lang, ...args) => spawnSync("python3", [script, "--lang", lang, ...args], { encoding: "utf8", timeout: 60000, env: { ...env, WORK_WORKSPACE: ws, SETUP_FAILS: "1" } });
  const dir = path.join(ws, ".tasks", "1-x");
  const file = path.join(dir, "manifest.json");
  return { work, failing, dir, file, library: () => fs.existsSync(path.join(dir, "library")), manifest: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}
const MAP = "models=r,stats=r";

test("with a map, an R repo gives the env its library once, in any order of the repos", () => {
  for (const order of [["models", "stats", "api"], ["api", "models", "stats"], ["stats", "api", "models"]]) {
    const w = workspace();
    w.work(MAP, "create", "1-x");
    let r = false;
    assert.equal(w.library(), r);
    for (const repo of order) {
      w.work(MAP, "add", "1-x", repo, "1-x");
      r ||= repo !== "api";
      assert.equal(w.library(), r, `${order}: ${repo}`);
      assert.deepEqual(w.manifest().languages, r ? ["r"] : []);
      for (const command of ["info", "continue"]) assert.equal(/^Library: /m.test(w.work(MAP, command, "1-x")), r);
      assert.equal(/rm \/tmp\/tk-x/.test(w.work(MAP, "clean", "1-x")), r);
    }
  }
});

test("a setup that fails is tried again when the next repo of its language is added", () => {
  const w = workspace();
  w.work(MAP, "create", "1-x");
  const r = w.failing(MAP, "add", "1-x", "models", "1-x");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /could not provision the env; 'models' is added without it/);
  assert.deepEqual([w.manifest().languages, Object.keys(w.manifest().packages)], [[], ["models"]]);
  w.work(MAP, "add", "1-x", "stats", "1-x");
  assert.ok(w.library());
  assert.deepEqual(w.manifest().languages, ["r"]);
});

test("with one language, create provisions the env, and add does not do it again", () => {
  const w = workspace();
  w.work("r", "create", "1-x");
  assert.ok(w.library());
  w.work("r", "add", "1-x", "api", "1-x");
  assert.deepEqual(w.manifest().languages, ["r"]);
});

test("an env from before the change keeps its language", () => {
  const cases = [
    { old: { language: "r" }, library: true, described: true },
    { old: { language: null }, library: false, described: false },
    { old: {}, library: true, described: true },
  ];
  for (const { old, library, described } of cases) for (const lang of [MAP, "r"]) {
    const w = workspace();
    fs.mkdirSync(path.join(w.dir, "worktrees"), { recursive: true });
    if (library) fs.mkdirSync(path.join(w.dir, "library"));
    fs.writeFileSync(w.file, JSON.stringify({ id: "1-x", status: "active", ...old, packages: {} }));
    assert.equal(/^Library: /m.test(w.work(lang, "info", "1-x")), described);
    w.work(lang, "add", "1-x", "models", "1-x");
    assert.ok(w.library());
    assert.match(w.work(lang, "info", "1-x"), /^Library: /m);
  }
});
