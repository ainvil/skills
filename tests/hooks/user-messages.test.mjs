// Tests of the retro skill's user-messages.py on small transcripts of Claude Code and pi.
// Run with `node --test tests/hooks/user-messages.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(root, "plugins", "ainvil", "skills", "retro", "scripts", "user-messages.py");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ainvil-user-messages-"));
const at = "2026-01-02T03:04:05.000Z";

let files = 0;
function transcript(...records) {
  const file = path.join(dir, `${files++}.jsonl`);
  fs.writeFileSync(file, records.map((r) => (typeof r === "string" ? r : JSON.stringify({ timestamp: at, ...r }))).join("\n"));
  return file;
}
function run(...paths) {
  const r = spawnSync("python3", [script, ...paths], { encoding: "utf8" });
  const messages = r.stdout.split(/^## /m).slice(1).map((m) => {
    const [head, ...body] = m.split("\n");
    return [head, body.join("\n").trim()];
  });
  return { code: r.status, err: r.stderr, messages };
}
const user = (content, more = {}) => ({ type: "user", message: { role: "user", content }, ...more });
const queued = (prompt, more = {}) => ({ type: "attachment", attachment: { type: "queued_command", prompt, commandMode: "prompt", ...more } });
const result = (content, is_error = false) => user([{ type: "tool_result", tool_use_id: "t", content, is_error }]);

test("prints what the user wrote in Claude Code, with its line and time", () => {
  const file = transcript(
    user("fix it", { origin: { kind: "human" } }),
    { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "done" }] } },
    user([{ type: "text", text: "no, the other one" }, { type: "image" }]),
    queued("still there?", { origin: { kind: "human" } }),
  );
  assert.deepEqual(run(file).messages, [
    [`${file}:1 ${at}`, "fix it"],
    [`${file}:3 ${at}`, "no, the other one\n[image]"],
    [`${file}:4 ${at}`, "still there?"],
  ]);
});

test("leaves out what the harness files under the user", () => {
  const file = transcript(
    result("tool output"),
    user("a skill's text", { isMeta: true }),
    user("a summary", { isCompactSummary: true }),
    user("a subagent's prompt", { isSidechain: true }),
    user("<task-notification>x</task-notification>", { origin: { kind: "task-notification" } }),
    queued("<task-notification>x</task-notification>", { commandMode: "task-notification" }),
    queued("another session", { origin: { kind: "peer" }, isMeta: true }),
    user("<system-reminder>\nonly this\n</system-reminder>"),
    user("<system-reminder>\nnot this\n</system-reminder>\nbut this"),
  );
  assert.deepEqual(run(file).messages, [[`${file}:9 ${at}`, "but this"]]);
});

test("shows a tool call that the user stopped, with the reason if there is one", () => {
  const declined = "The user doesn't want to proceed with this tool use. STOP.";
  const file = transcript(
    result(declined, true),
    result(`${declined} To tell you how to proceed, the user said:\nuse the script`, true),
    result("exit code 1", true),
  );
  assert.deepEqual(run(file).messages.map((m) => m[1]), ["[stopped a tool call]", "[stopped a tool call] use the script"]);
});

test("reads pi's sessions, and several transcripts in the order given", () => {
  const pi = transcript(
    { type: "session", version: 3 },
    { type: "message", message: { role: "user", content: [{ type: "text", text: "from pi" }] } },
    { type: "message", message: { role: "toolResult", content: [{ type: "text", text: "output" }] } },
  );
  const claude = transcript(user("from Claude Code"));
  assert.deepEqual(run(pi, claude).messages, [[`${pi}:2 ${at}`, "from pi"], [`${claude}:1 ${at}`, "from Claude Code"]]);
});

test("keeps the start and the end of a long message", () => {
  const [[, text]] = run(transcript(user(`START${"x".repeat(50000)}END`))).messages;
  assert.ok(text.length < 2100);
  assert.match(text, /^START[^]*characters left out[^]*END$/);
});

test("names a line that it cannot parse, and prints the messages after it", () => {
  const file = transcript(user("half an emoji \ud83d"), '{"type":"us', user("later"));
  const r = run(file);
  assert.deepEqual(r.messages.map((m) => m[1]), ["half an emoji ?", "later"]);
  assert.equal(r.err.trim(), `${file}:2: skipped, not valid JSON`);
});

test("fails if it finds no message", () => {
  const none = run(transcript(result("output")));
  assert.equal(none.code, 1);
  assert.match(none.err, /No message of the user/);
});
