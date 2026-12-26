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

const plugin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../plugins/nvl");
const script = path.join(plugin, "scripts/gh-prose-check.py");
const finding = { habit: "event-actor", sentence: "The upload's failure removes the draft.", rewrite: "If the upload fails, the chat removes the draft." };
const verdict = (...findings) => ({ is_error: false, structured_output: { findings } });
const comment = 'gh issue comment 3 --body "The parser now reads empty files."';

// Runs a shell command with the stand-in first on PATH, and a judge that gives
// this answer. The field judged is the text that the judge got, and posted
// what the fake gh got, each null if it did not run.
function run(command, answer = verdict(), { files = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-prose-test-"));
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

test("the check reads a flag grouped after switches, and does not read a letter of another flag's value as a flag", () => {
  assert.equal(run("gh pr create -dt 'make it work'").status, 1);
  const r = run("gh release create v1 -Rowner/repo --notes 'The notes.'");
  assert.equal(r.judged, '<body n="1">\nThe notes.\n</body>');
});

test("the hard-wrap check flags what GitHub would break, as join-lines.py reads it", () => {
  const body = (text) => run("gh issue comment 3 --body-file body.md", verdict(), { files: { "body.md": text } });
  assert.equal(body("- It reads empty files\n  and keeps the cache.\n").status, 1, "a wrapped list item");
  assert.equal(body("Signed off by the team.\\\nTested on Linux.\n").status, 0, "a hard break");
  assert.equal(body("<details>\nThe log.\nMore of the log.\n</details>\n").status, 0, "text in HTML");
});

test("the comment that close posts is checked", () => {
  const r = run("gh issue close 3 --comment 'the parser now reads empty files.'");
  assert.equal(r.status, 1);
  assert.equal(r.posted, null);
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

test("the draft check judges the text that gh would post, as the stand-in does, and does not run gh", () => {
  const draft = `python3 '${script}' --draft`;
  const files = { "body.md": "The body.\n" };
  const clean = run(`${draft} pr create --title 'The title' --body-file body.md`, verdict(), { files });
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.judged, '<title n="1">\nThe title\n</title>\n\n<body n="1">\nThe body.\n</body>');
  assert.equal(clean.posted, null);
  const hook = run("gh pr create --title 'The title' --body-file body.md", verdict(), { files });
  assert.equal(clean.judged, hook.judged);
  assert.equal(clean.arg("--system-prompt"), hook.arg("--system-prompt"));

  const found = run(`${draft} issue create --title 'The title' --body-file body.md`, verdict(finding), { files });
  assert.equal(found.status, 1);
  assert.equal(found.posted, null);
});

test("the draft check stops on a mechanical finding without a model", () => {
  const r = run(`python3 '${script}' --draft issue create --title 'make it work' --body 'The body.'`);
  assert.equal(r.status, 1);
  assert.equal(r.judged, null);
  assert.equal(r.posted, null);
});

test("the draft check exits 2 when the judge fails or the arguments post no text", () => {
  const failed = run(`python3 '${script}' --draft ${comment.slice(3)}`, { is_error: true, result: "overloaded" });
  assert.equal(failed.status, 2);
  assert.equal(failed.posted, null);
  const none = run(`python3 '${script}' --draft pr view 3`);
  assert.equal(none.status, 2);
  assert.equal(none.judged, null);
});

test("the draft check exits 2 on a file that it cannot read, and does not read stdin", () => {
  const missing = run(`python3 '${script}' --draft pr create --title 'The title' --body-file missing.md`);
  assert.equal(missing.status, 2);
  assert.equal(missing.judged, null);
  const stdin = run(`printf 'The body.\\n' | python3 '${script}' --draft issue comment 3 --body-file -`);
  assert.equal(stdin.status, 2);
  assert.equal(stdin.judged, null);
  const review = run(`python3 '${script}' --draft api repos/o/r/pulls/3/reviews --input missing.json`);
  assert.equal(review.status, 2);
});

test("the SessionStart hook puts the stand-in first on PATH once", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-prose-path-"));
  const envFile = path.join(dir, "env.sh");
  for (let i = 0; i < 2; i++) spawnSync("python3", [script, "--path"], { env: { ...process.env, CLAUDE_ENV_FILE: envFile } });
  const r = spawnSync("bash", ["-c", `. '${envFile}'; . '${envFile}'; printf '%s' "$PATH"`], { encoding: "utf8" });
  const entries = r.stdout.split(":");
  assert.equal(entries[0], path.join(plugin, "shims"));
  assert.equal(entries.filter((e) => e === path.join(plugin, "shims")).length, 1);
});

test("the real gh runs if PATH holds the stand-ins of two copies of the plugin", () => {
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-prose-copy-")), "nvl");
  fs.cpSync(plugin, copy, { recursive: true, filter: (f) => path.basename(f) !== "node_modules" });
  // Without a timeout, two stand-ins that call each other would hang the test.
  const r = run(`PATH='${copy}/shims':"$PATH" timeout 20 ${comment}`);
  assert.equal(r.status, 0);
  assert.deepEqual(r.posted, ["issue", "comment", "3", "--body", "The parser now reads empty files."]);
});

test("the diff check stops before the judge when the case check finds something", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-prose-diff-"));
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

// Runs the check of a change in a repo with one commit that adds this text.
// The judge gives the answers in turn, one per call, and the last one to
// every call after them.
function runDiff(text, ...answers) {
  return runCheck({}, text, ...answers);
}

// Does the same in the mode that the caller gives, --diff or
// --diff-mechanical. In --diff mode the caller can also give a commit message.
function runCheck({ mode = "--diff", message }, text, ...answers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-prose-diff-"));
  const repo = path.join(dir, "repo");
  const git = (...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  fs.mkdirSync(repo);
  git("init", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
  fs.writeFileSync(path.join(repo, "notes.md"), text);
  answers.forEach((a, i) => fs.writeFileSync(path.join(dir, `answer${i}`), JSON.stringify(a)));
  // The calls run at once, so the stand-in takes its turn under a lock.
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh
cat > /dev/null
n=$(flock '${dir}/lock' sh -c 'n=$(cat "${dir}/calls" 2>/dev/null || echo 0); echo $((n + 1)) > "${dir}/calls"; echo $n')
[ "$n" -lt ${answers.length} ] || n=${answers.length - 1}
cat "${dir}/answer$n"
`, { mode: 0o755 });
  const env = { ...process.env, GH_PROSE_CLAUDE: path.join(dir, "claude") };
  delete env.PI_CODING_AGENT;
  const args = [path.join(plugin, "scripts/gh-prose-check.py"), mode, repo, "main"];
  if (message) {
    fs.writeFileSync(path.join(dir, "message"), message);
    args.push(path.join(dir, "message"));
  }
  const r = spawnSync("python3", args, { env, encoding: "utf8" });
  const calls = path.join(dir, "calls");
  return { ...r, calls: fs.existsSync(calls) ? Number(fs.readFileSync(calls, "utf8")) : 0 };
}

const draft = "The upload's failure removes the draft.\n";

test("the check of a change asks the judge three times", () => {
  assert.equal(runDiff(draft, verdict()).calls, 3);
});

test("the check of a change drops a finding that only one of the three runs reports", () => {
  const r = runDiff(draft, verdict(finding), verdict(), verdict());
  assert.equal(r.stdout.trim(), "clean", r.stderr);
  assert.equal(r.status, 0);
});

test("the check of a change reports once a finding that two runs report, even if one quotes only a part", () => {
  const part = { ...finding, sentence: "removes the draft" };
  const r = runDiff(draft, verdict(finding), verdict(), verdict(part));
  assert.equal(r.stdout.match(/event-actor/g)?.length, 1, r.stdout);
  assert.equal(r.status, 1);
});

test("the check of a change drops a finding whose sentence the change does not hold", () => {
  const quoted = { habit: "noun-negation", sentence: "Take no ask of an issue as a need", rewrite: "Do not treat a request as a need." };
  const r = runDiff(draft, verdict(quoted));
  assert.equal(r.stdout.trim(), "clean", r.stderr);
  assert.equal(r.status, 0);
});

test("the check of a change keeps a finding on a sentence that spans lines of a comment", () => {
  const r = runDiff("// The upload's failure\n// removes the draft.\n", verdict(finding));
  assert.match(r.stdout, /event-actor/);
  assert.equal(r.status, 1);
});

test("the check of a change cannot run when two of the three runs fail", () => {
  const failed = { is_error: true, result: "overloaded" };
  const r = runDiff(draft, failed, failed, verdict(finding));
  assert.match(r.stdout, /could not be judged/);
  assert.equal(r.status, 2);
});

test("the check of a change passes a conventional commit subject", () => {
  for (const subject of ["feat(parser): read empty files", "fix: read empty files", "feat(api)!: drop the old call"]) {
    const r = runCheck({ message: `${subject}\n\nThe parser failed on them.\n` }, "The parser reads empty files.\n", verdict());
    assert.equal(r.stdout.trim(), "clean", r.stdout + r.stderr);
    assert.equal(r.status, 0);
  }
});

test("the check of a change still flags the case of other subjects and of a conventional commit's body", () => {
  for (const message of ["read empty files\n", "fix: read empty files\n\nthe parser failed on them.\n"]) {
    const r = runCheck({ message }, "The parser reads empty files.\n", verdict());
    assert.match(r.stdout, /commit message: opens on a lower-case word/);
    assert.equal(r.status, 1);
    assert.equal(r.calls, 0);
  }
});

test("the mechanical check of a change passes a text that the judge would flag, and does not ask the judge", () => {
  const r = runCheck({ mode: "--diff-mechanical" }, draft, verdict(finding));
  assert.equal(r.stdout.trim(), "clean", r.stderr);
  assert.equal(r.status, 0);
  assert.equal(r.calls, 0);
});

test("the mechanical check of a change fails on a sentence that opens on inline code", () => {
  const r = runCheck({ mode: "--diff-mechanical" }, "`foo()` reads the file.\n", verdict());
  assert.match(r.stdout, /notes\.md: opens on a lower-case word or inline code/);
  assert.equal(r.status, 1);
  assert.equal(r.calls, 0);
});

for (const tracked of [true, false]) {
  test(`the check of a change reads ${tracked ? "tracked" : "untracked"} files whose paths Git quotes`, () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-prose-diff-"));
    const git = (...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    git("init", "-q");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
    const names = ["é.md", 'q"t.md', "b\\s.md", "t\tb.md", "with space.md"];
    for (const name of names) fs.writeFileSync(path.join(repo, name), "`foo()` reads the file.\n");
    if (tracked) git("add", "-A");
    const r = spawnSync("python3", [script, "--diff-mechanical", repo, "HEAD"], { encoding: "utf8" });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    for (const name of names) assert.ok(r.stdout.includes(`- ${name}: opens on`), `${name} in ${r.stdout}`);
  });
}

test("the check of a change reads a file whose path is not UTF-8", { skip: process.platform === "darwin" && "macOS refuses such a name" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-prose-diff-"));
  const repo = path.join(dir, "repo");
  const git = (...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  const judge = path.join(dir, "judge");
  fs.mkdirSync(repo);
  git("init", "-q");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
  fs.writeFileSync(judge, `#!/bin/sh\ncat > /dev/null\necho '${JSON.stringify(verdict())}'\n`, { mode: 0o755 });
  const env = { ...process.env, GH_PROSE_CLAUDE: judge };
  delete env.PI_CODING_AGENT;
  const file = Buffer.concat([Buffer.from(`${repo}/caf`), Buffer.from([0xe9]), Buffer.from(".md")]);
  const check = () => spawnSync("python3", [script, "--diff", repo, "HEAD"], { encoding: "latin1", env });
  for (const track of [() => git("reset", "-q"), () => git("add", "-A")]) {
    fs.writeFileSync(file, "`foo()` reads the file.\n");
    track();
    assert.match(check().stdout, /^- caf\xe9\.md: opens on/);
    fs.writeFileSync(file, "The parser reads the file.\n");
    track();
    const r = check();
    assert.equal(r.stdout, "clean\n", r.stderr);
  }
});
