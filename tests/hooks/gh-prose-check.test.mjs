// Tests of the hook that checks text for GitHub. Each test runs the hook as
// Claude Code does, with a Bash call on stdin. A stand-in for the claude CLI
// records what the judge gets, and gives the answer that the test sets.
// Run with `node --test tests/hooks/gh-prose-check.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const plugin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../plugins/wf");
const finding = { habit: "event-actor", sentence: "The upload's failure removes the draft.", rewrite: "If the upload fails, the chat removes the draft." };
const verdict = (...findings) => ({ is_error: false, structured_output: { findings } });
const comment = 'gh issue comment 3 --body "The parser now reads empty files."';

// Runs the hook on a command, with a judge that gives this answer. The field
// judged is the text that the judge got, or null if it did not run.
function run(command, answer = verdict()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-prose-test-"));
  const read = (name) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), "utf8") : null);
  fs.writeFileSync(path.join(dir, "answer"), JSON.stringify(answer));
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh
cat > '${dir}/text'
printf '%s' "$CLAUDE_CODE_EFFORT_LEVEL" > '${dir}/effort'
printf '%s\\0' "$@" > '${dir}/args'
cat '${dir}/answer'
`, { mode: 0o755 });
  const env = { ...process.env, GH_PROSE_CLAUDE: path.join(dir, "claude"), CLAUDE_CODE_EFFORT_LEVEL: "max" };
  delete env.PI_CODING_AGENT;
  delete env.GH_PROSE_MODEL;
  const r = spawnSync("python3", [path.join(plugin, "scripts/gh-prose-check.py")], {
    input: JSON.stringify({ tool_name: "Bash", cwd: "/work", tool_input: { command } }), env, encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : {};
  const args = (read("args") ?? "").split("\0");
  return {
    denied: out.permissionDecision === "deny" ? out.permissionDecisionReason : null,
    note: out.additionalContext ?? null,
    judged: read("text"),
    effort: read("effort"),
    arg: (name) => args[args.indexOf(name) + 1],
  };
}

test("the judge runs on Sonnet at low effort, whatever effort the user set for their sessions", () => {
  const r = run(comment);
  assert.equal(r.effort, "low");
  assert.equal(r.arg("--model"), "sonnet");
});

test("the judge gets the whole command and its directory, and may read files", () => {
  const command = 'S=/texts\ngh pr edit 3 --body-file "$S/body.md"';
  const r = run(command);
  assert.equal(r.judged, `<command directory="/work">\n${command}\n</command>`);
  assert.equal(r.arg("--tools"), "Read");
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

test("the hook refuses the call when the judge reports a finding, and shows the rewrite", () => {
  assert.match(run(comment, verdict(finding)).denied, /If the upload fails, the chat removes the draft\./);
});

test("the call goes through with a note if the judge fails", () => {
  const r = run(comment, { is_error: true, result: "overloaded" });
  assert.equal(r.denied, null);
  assert.match(r.note, /could not run.*overloaded/);
});

test("the judge runs only on a command that may post a text", () => {
  const posts = [
    "gh pr create \\\n  --draft --title 'The title'",
    "cat > b.md <<'EOF'\nThe body.\nEOF\ngh issue edit 3 --body-file b.md",
    "gh release create v1 --notes 'The notes.'",
    "gh api repos/o/r/issues/3/comments -f body='The comment.'",
    "gh api repos/o/r/pulls/3/reviews --input review.json",
  ];
  const others = [
    "gh pr view 3 --json title,body",
    "gh issue create --help | grep -n body",
    "gh issue edit 3 --add-label bug",
    "gh api graphql -f query='query { viewer { login } }'",
    "git commit -F message.txt && gh pr checks 3",
  ];
  for (const command of posts) assert.notEqual(run(command).judged, null, command);
  for (const command of others) assert.equal(run(command).judged, null, command);
});

// Runs the check of a change in a repo with one commit that adds this text.
// The judge gives the answers in turn, one per call, and the last one to
// every call after them.
function runDiff(text, ...answers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-prose-diff-"));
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
  const r = spawnSync("python3", [path.join(plugin, "scripts/gh-prose-check.py"), "--diff", repo, "main"], { env, encoding: "utf8" });
  return { ...r, calls: Number(fs.readFileSync(path.join(dir, "calls"), "utf8")) };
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
