// Tests of the once-per-agent markers that the rule hooks keep: the command
// trigger (PreToolUse on Bash) and the path trigger (PostToolUse), run as
// Claude Code runs them, with the hook's JSON on stdin. Run with
// `node --test tests/hooks/rule-markers.test.mjs`; it needs the renderer's
// packages (npm ci in plugins/nvl).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const render = path.join(root, "plugins", "nvl", "scripts", "render.mjs");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-markers-test-"));
const env = { ...process.env, TMPDIR: scratch, CLAUDE_SKILLS_USER_CONFIG: path.join(scratch, "no-user.yml") };

const hook = (args, event) => execFileSync("node", [render, ...args], { cwd: scratch, env, encoding: "utf8", input: JSON.stringify(event) }).trim();
// The rules that a call loads: their names, or none.
function loaded(event) {
  const out = event.tool_input.command !== undefined ? hook(["--command-rules"], event) : hook(["--path-rules", "1"], event);
  if (!out) return [];
  const j = JSON.parse(out).hookSpecificOutput;
  return [...(j.permissionDecisionReason || j.additionalContext).matchAll(/^Rule `([^`]+)`/gm)].map((m) => m[1]);
}
const watch = (session, agent) => ({ session_id: session, ...(agent ? { agent_id: agent } : {}), tool_input: { command: "gh run watch 5" } });
const draft = (session, agent) => ({ session_id: session, ...(agent ? { agent_id: agent } : {}), tool_input: { file_path: path.join(scratch, "draft.md") } });

test("each agent of a session loads a rule once, in any order of calls", () => {
  const agents = [null, "sub-1", "sub-2"];
  // Every order of three agents' first and second calls, with both triggers.
  for (const order of [[0, 1, 2, 0, 1, 2], [1, 1, 0, 2, 0, 2], [2, 0, 2, 1, 0, 1]]) {
    const session = `order-${order.join("")}`;
    const seen = new Map();
    for (const i of order) {
      const n = (seen.get(i) || 0) + 1;
      seen.set(i, n);
      assert.deepEqual(loaded(watch(session, agents[i])).includes("ci-monitoring"), n === 1, `${session}: agent ${i}, call ${n}`);
      assert.deepEqual(loaded(draft(session, agents[i])).includes("line-breaks"), n === 1, `${session}: agent ${i}, file ${n}`);
    }
  }
});

test("a reset after compaction loads the rules again for every agent", () => {
  const session = "reset";
  for (const agent of [null, "sub-1"]) assert.ok(loaded(watch(session, agent)).includes("ci-monitoring"));
  hook(["--path-rules-reset"], { session_id: session });
  for (const agent of [null, "sub-1"]) assert.ok(loaded(watch(session, agent)).includes("ci-monitoring"), String(agent));
});

test("a rule with both triggers loads on the path when that comes first", () => {
  const session = "path-first";
  assert.ok(loaded(draft(session)).includes("line-breaks"));
  assert.ok(!loaded({ session_id: session, tool_input: { command: "gh pr comment 1 --body x" } }).includes("line-breaks"));
});

test("the scripts that wait for CI load the rule on watching it", () => {
  for (const script of ["scripts/wait-checks.sh", "layers/release/tag/wait-runs.sh", "skills/merge/scripts/watch-queue.sh"]) {
    assert.ok(loaded({ session_id: script.replace(/\W/g, "-"), tool_input: { command: `"/plugin/${script}" o/r 1 x` } }).includes("ci-monitoring"), script);
  }
});

test("a command that matches no rule runs", () => {
  assert.deepEqual(loaded({ session_id: "plain", tool_input: { command: "ls -la" } }), []);
});

test("a pattern that does not compile is reported once, naming the rule", () => {
  const project = fs.mkdtempSync(path.join(scratch, "project-"));
  fs.mkdirSync(path.join(project, ".claude", "skill-config", "rules"), { recursive: true });
  fs.writeFileSync(path.join(project, ".claude", "skill-config", "rules", "bad.md"), "---\ncommands:\n  - 'git (commit'\n---\n\nText.\n");
  const run = () => execFileSync("node", [render, "--command-rules", "--project"], { cwd: project, env, encoding: "utf8",
    input: JSON.stringify({ session_id: "bad", tool_input: { command: "ls" } }) }).trim();
  const first = JSON.parse(run()).hookSpecificOutput;
  assert.equal(first.permissionDecision, "deny");
  assert.match(first.permissionDecisionReason, /did not render \(rule bad: pattern git \(commit does not compile/);
  assert.equal(run(), "", "the second call runs");
});

test("a project loads the path rules of its own language only, and with other all of them", () => {
  const rules = (language) => {
    const cwd = path.join(scratch, `lang-${language}`);
    fs.mkdirSync(path.join(cwd, ".claude", "skill-config"), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".claude", "skill-config", "project.yml"), `language: ${language}\n`);
    const input = JSON.stringify({ session_id: `lang-${language}`, tool_input: { file_path: path.join(cwd, "R", "a.R") } });
    return execFileSync("node", [render, "--path-rules", "1"], { cwd, env, encoding: "utf8", input });
  };
  assert.match(rules("r"), /Rule `r-docs-tests`/);
  assert.match(rules("other"), /Rule `r-docs-tests`/);
  assert.doesNotMatch(rules("go"), /Rule `r-docs-tests`/);
});
