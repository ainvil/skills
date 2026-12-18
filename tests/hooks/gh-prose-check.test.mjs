// Tests of the prose check for GitHub. Each test runs gh through the plugin's
// stand-in, as a Bash command does once the SessionStart hook has put the
// stand-in first on PATH. Behind it sits a fake gh, which records what it got.
// A stand-in for the claude CLI records what the judge gets, and gives the
// answer that the test sets.
// Run with `node --test tests/hooks/gh-prose-check.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const plugin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../plugins/wf");
const script = path.join(plugin, "scripts/gh-prose-check.py");
const finding = { habit: "event-actor", sentence: "The upload's failure removes the draft.", rewrite: "If the upload fails, the chat removes the draft." };
const verdict = (...findings) => ({ is_error: false, structured_output: { findings } });
const comment = 'gh issue comment 3 --body "The parser now reads empty files."';

// Runs a shell command with the stand-in first on PATH, and a judge that gives
// this answer. The field judged is the text that the judge got, and posted
// what the fake gh got, each null if it did not run.
function run(command, answer = verdict(), { files = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-prose-test-"));
  const read = (name) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), "utf8") : null);
  fs.writeFileSync(path.join(dir, "answer"), JSON.stringify(answer));
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh
cat > '${dir}/text'
printf '%s' "$CLAUDE_CODE_EFFORT_LEVEL" > '${dir}/effort'
printf '%s\\0' "$@" > '${dir}/args'
cat '${dir}/answer'
`, { mode: 0o755 });
  fs.mkdirSync(path.join(dir, "bin"));
  fs.writeFileSync(path.join(dir, "bin/gh"), `#!/bin/sh
printf '%s\\0' "$@" > '${dir}/posted'
cat > '${dir}/stdin'
`, { mode: 0o755 });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const env = { ...process.env, GH_PROSE_CLAUDE: path.join(dir, "claude"), CLAUDE_CODE_EFFORT_LEVEL: "max",
    PATH: `${path.join(plugin, "shims")}:${path.join(dir, "bin")}:${process.env.PATH}` };
  delete env.PI_CODING_AGENT;
  delete env.GH_PROSE_MODEL;
  const r = spawnSync("bash", ["-c", command], { cwd: dir, env, encoding: "utf8", input: "" });
  const args = (read("args") ?? "").split("\0");
  return {
    status: r.status,
    stderr: r.stderr,
    judged: read("text"),
    posted: read("posted")?.split("\0").slice(0, -1) ?? null,
    stdin: read("stdin"),
    effort: read("effort"),
    arg: (name) => args[args.indexOf(name) + 1],
  };
}

test("the judge runs on Sonnet at low effort, with no tools, whatever effort the user set for their sessions", () => {
  const r = run(comment);
  assert.equal(r.effort, "low");
  assert.equal(r.arg("--model"), "sonnet");
  assert.equal(r.arg("--tools"), "");
});

test("the judge gets the text that gh posts, after the shell has expanded it", () => {
  const command = 'T="The title"\ncat > body.md <<EOF\nThe body names $T.\nEOF\ngh pr create --title "$T" --body-file body.md';
  const r = run(command);
  assert.equal(r.judged, '<title n="1">\nThe title\n</title>\n\n<body n="1">\nThe body names The title.\n</body>');
  assert.deepEqual(r.posted, ["pr", "create", "--title", "The title", "--body-file", "body.md"]);
});

test("the judge gets every habit that the text alone can show", () => {
  const rules = run(comment).arg("--system-prompt");
  const entries = rules.slice(rules.indexOf("<catalogue>")).split(/^# /m).slice(1);
  const ids = entries.map((e) => e.match(/\(`([^`]+)`\)/)[1]);
  const all = fs.readdirSync(path.join(plugin, "skills/writing/references/habits")).map((f) => path.basename(f, ".md"));
  assert.deepEqual(all.filter((id) => !ids.includes(id)).sort(), ["borrowed-phrasing", "coined-term"]);
  for (const entry of entries) {
    for (const part of ["What the writer does", "Examples", "Not this habit"]) assert.match(entry, new RegExp(`\\*\\*${part}\\.\\*\\*`));
  }
});

test("gh does not run when the judge reports a finding, and the message shows the rewrite", () => {
  const r = run(comment, verdict(finding));
  assert.equal(r.status, 1);
  assert.equal(r.posted, null);
  assert.match(r.stderr, /If the upload fails, the chat removes the draft\./);
});

test("a mechanical finding stops gh without a model", () => {
  const cases = [
    "gh issue create --title 'make it work' --body 'The body.'",
    "gh pr comment 3 --body 'It works. `foo()` returns early.'",
    "printf 'This paragraph is\\nwrapped over lines.\\n' | gh issue comment 3 --body-file -",
    `gh api repos/o/r/pulls/3/reviews --input review.json`,
  ];
  for (const command of cases) {
    const r = run(command, verdict(), { files: { "review.json": JSON.stringify({ body: "Fine.", comments: [{ path: "a", body: "lower start." }] }) } });
    assert.equal(r.status, 1, command);
    assert.equal(r.judged, null, command);
    assert.equal(r.posted, null, command);
  }
});

test("a conventional title, a list and code in a fence pass the mechanical checks", () => {
  const body = "The change:\n\n- It reads empty files.\n- It keeps the cache.\n\n```r\nx <- 1\ny <- 2\n```\n";
  const r = run(`gh pr create --title 'fix(parser): read empty files' --body-file body.md`, verdict(), { files: { "body.md": body } });
  assert.equal(r.status, 0, r.stderr);
  assert.notEqual(r.judged, null);
});

test("gh gets the stdin that the check read", () => {
  const r = run("printf 'The notes.\\n' | gh release create v1 --notes-file -");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdin, "The notes.\n");
  assert.match(r.judged, /The notes\./);
});

test("gh runs with a note if the judge fails", () => {
  const r = run(comment, { is_error: true, result: "overloaded" });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /could not run.*overloaded/);
  assert.notEqual(r.posted, null);
});

test("the judge runs only on a call that posts a text", () => {
  const posts = [
    "gh pr create --draft --title 'The title'",
    "gh release create v1 --notes 'The notes.'",
    "gh api repos/o/r/issues/3/comments -f body='The comment.'",
    "gh issue edit 3 -t'The title'",
  ];
  const others = [
    "gh pr view 3 --json title,body",
    "gh issue edit 3 --add-label bug",
    "gh api graphql -f query='query { viewer { login } }'",
    "gh pr create --fill",
  ];
  for (const command of posts) assert.notEqual(run(command).judged, null, command);
  for (const command of others) {
    const r = run(command);
    assert.equal(r.judged, null, command);
    assert.notEqual(r.posted, null, command);
  }
});

test("the SessionStart hook puts the stand-in first on PATH once", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-prose-path-"));
  const envFile = path.join(dir, "env.sh");
  for (let i = 0; i < 2; i++) spawnSync("python3", [script, "--path"], { env: { ...process.env, CLAUDE_ENV_FILE: envFile } });
  const r = spawnSync("bash", ["-c", `. '${envFile}'; . '${envFile}'; printf '%s' "$PATH"`], { encoding: "utf8" });
  const entries = r.stdout.split(":");
  assert.equal(entries[0], path.join(plugin, "shims"));
  assert.equal(entries.filter((e) => e === path.join(plugin, "shims")).length, 1);
});

test("the diff check stops before the judge when the case check finds something", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "wf-prose-diff-"));
  const git = (...a) => spawnSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
  fs.writeFileSync(path.join(repo, "note.md"), "`foo()` reads the file.\n");
  const judge = path.join(repo, "..", path.basename(repo) + "-judge");
  fs.writeFileSync(judge, `#!/bin/sh\ntouch '${judge}.ran'\n`, { mode: 0o755 });
  const r = spawnSync("python3", [script, "--diff", repo, "HEAD"], { encoding: "utf8", env: { ...process.env, GH_PROSE_CLAUDE: judge } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /note\.md: opens on a lower-case word or inline code/);
  assert.match(r.stdout, /not judged/);
  assert.equal(fs.existsSync(`${judge}.ran`), false);
});
