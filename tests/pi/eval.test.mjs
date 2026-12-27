// Runs tools/pi-eval.mjs with a stand-in for pi that records its environment.
//
// Usage: node --test tests/pi/eval.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("pi's runs and judges tell Claude Code not to save a transcript", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-eval-test-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const write = (rel, text, mode) => {
    const file = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode });
  };
  const log = path.join(tmp, "calls");
  write("bin/pi", `#!/usr/bin/env node
const kind = process.argv.at(-1).startsWith("You grade") ? "judge" : "run";
require("node:fs").appendFileSync(${JSON.stringify(log)}, kind + " " + process.env.CLAUDE_CODE_SKIP_PROMPT_HISTORY + "\\n");
const message = { role: "assistant", provider: "p", model: "m", content: [{ type: "text", text: "PASS" }] };
console.log(JSON.stringify({ type: "message_end", message }));
`, 0o755);
  write("evals/case/prompt.md", "Say PASS.\n");
  write("evals/case/graders/judged.md", "---\ntype: llm\n---\n\nThe output says PASS.\n");

  const env = { ...process.env, PATH: `${path.join(tmp, "bin")}${path.delimiter}${process.env.PATH}` };
  delete env.CLAUDE_CODE_SKIP_PROMPT_HISTORY;
  const r = spawnSync(process.execPath, [path.join(root, "tools", "pi-eval.mjs"), "--eval-dir", path.join(tmp, "evals"),
    "--runs", "1", "--ablation", "none", "--judge-model", "p/m", "--json", path.join(tmp, "result.json")],
  { env, encoding: "utf8" });

  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readFileSync(log, "utf8").trim().split("\n"), ["run 1", "judge 1", "judge 1", "judge 1"]);
});
