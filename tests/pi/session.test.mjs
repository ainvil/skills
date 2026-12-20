// End-to-end tests of the nvl plugin in a real pi session. The setup installs a
// clean copy of this repo and the companion pi packages into a throwaway HOME
// with `pi install`, then drives `pi --mode rpc --offline` against the scripted
// model in scripted-provider.mjs with credentials cleared.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const providerExtension = path.join(here, "scripted-provider.mjs");
const companions = (process.env.PI_PACKAGES || "npm:@tintinweb/pi-subagents npm:@aliou/pi-processes")
  .trim()
  .split(/\s+/)
  .filter(Boolean);

let tmp;
let home;
let pkg;
let runTmp;
let rpc;
let firstTest = true;

function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(ANTHROPIC_|OPENAI_|GEMINI_|GOOGLE_|CLAUDE_CODE_|PI_CODING_AGENT_)/.test(k)) continue;
    if (/(API_KEY|AUTH_TOKEN|OAUTH_TOKEN|BEARER_TOKEN)$/.test(k)) continue;
    env[k] = v;
  }
  return {
    ...env,
    HOME: home,
    TMPDIR: runTmp,
    CLAUDE_SKILLS_USER_CONFIG: path.join(home, "no-user.yml"),
    ...extra,
  };
}

function textOf(message) {
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  return (message.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

function lastOfRole(messages, role) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === role) return messages[i];
  }
  return null;
}

function openSession() {
  const cwd = fs.mkdtempSync(path.join(tmp, "cwd-"));
  const scriptFile = path.join(cwd, "script.json");
  const recordFile = path.join(cwd, "record.jsonl");
  fs.writeFileSync(scriptFile, "[]\n");
  fs.writeFileSync(recordFile, "");

  const child = spawn(
    "pi",
    [
      "--mode", "rpc",
      "--offline",
      "--no-context-files",
      "--provider", "faux",
      "--model", "faux-1",
      "-e", providerExtension,
    ],
    {
      cwd,
      env: cleanEnv({
        PI_OFFLINE: "1",
        NVL_PI_SCRIPT: scriptFile,
        NVL_PI_RECORD: recordFile,
      }),
      stdio: ["pipe", "pipe", "pipe"],
    },
  );

  let stderr = "";
  let buffer = "";
  let seq = 0;
  let seen = 0;
  const pending = new Map();
  let settledWaiters = [];

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => { stderr += chunk; });

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, "");
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const record = JSON.parse(line);
      if (record.type === "response" && record.id && pending.has(record.id)) {
        const resolve = pending.get(record.id);
        pending.delete(record.id);
        resolve(record);
      } else if (record.type === "agent_settled") {
        const waiters = settledWaiters;
        settledWaiters = [];
        for (const w of waiters) w();
      }
    }
  });

  child.on("exit", (code, signal) => {
    const err = new Error(`pi exited early (code=${code}, signal=${signal}): ${stderr}`);
    for (const [, resolve] of pending) resolve({ success: false, error: err.message });
    pending.clear();
    const waiters = settledWaiters;
    settledWaiters = [];
    for (const w of waiters) w(err);
  });

  const queue = (...steps) => {
    const current = JSON.parse(fs.readFileSync(scriptFile, "utf8"));
    current.push(...steps);
    fs.writeFileSync(scriptFile, `${JSON.stringify(current)}\n`);
  };

  const readNewRecords = () => {
    const raw = fs.readFileSync(recordFile, "utf8").trim();
    const lines = raw ? raw.split("\n") : [];
    const slice = lines.slice(seen).map((l) => JSON.parse(l));
    seen = lines.length;
    return slice;
  };

  const command = async (type, payload = {}) => {
    const id = `cmd-${++seq}`;
    const reply = new Promise((resolve) => pending.set(id, resolve));
    child.stdin.write(`${JSON.stringify({ id, type, ...payload })}\n`);
    const res = await reply;
    if (!res.success) throw new Error(`${type} failed: ${res.error || JSON.stringify(res)} (${stderr})`);
    return res;
  };

  const waitSettled = () => new Promise((resolve, reject) => {
    settledWaiters.push((err) => (err ? reject(err) : resolve()));
  });

  return {
    cwd,
    command,
    reset() {
      fs.writeFileSync(scriptFile, "[]\n");
      fs.writeFileSync(recordFile, "");
      seen = 0;
    },
    async prompt(message, ...steps) {
      queue(...steps);
      const settled = waitSettled();
      const res = await command("prompt", { message });
      if (res.data?.disposition !== "handled") await settled;
      return readNewRecords();
    },
    // Waits until a model call has received the text and the session is idle.
    async received(text) {
      for (;;) {
        const { data } = await command("get_state");
        if (!data.isStreaming && fs.readFileSync(recordFile, "utf8").includes(text)) return readNewRecords();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    },
    async compact(customInstructions, summary) {
      queue({ text: summary });
      const res = await command("compact", customInstructions ? { customInstructions } : {});
      const records = readNewRecords();
      return { response: res, record: records[records.length - 1] };
    },
    async close() {
      if (child.exitCode !== null) return;
      const exited = new Promise((resolve) => child.once("close", resolve));
      child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGTERM"), 5000);
      await exited;
      clearTimeout(timer);
    },
  };
}

async function withSession(fn) {
  rpc.reset();
  if (firstTest) firstTest = false;
  else await rpc.command("new_session");
  return fn(rpc);
}

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-pi-session-"));
  home = path.join(tmp, "home");
  pkg = path.join(tmp, "pkg");
  runTmp = path.join(tmp, "tmp");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(runTmp, { recursive: true });

  // Copy the checkout without .git or any nested node_modules so the extension
  // and renderer rely only on what the root package.json installs.
  fs.cpSync(root, pkg, {
    recursive: true,
    filter: (src) => {
      const base = path.basename(src);
      return base !== ".git" && base !== "node_modules";
    },
  });
  execFileSync("npm", ["install", "--legacy-peer-deps", "--no-audit", "--no-fund", "--silent"], {
    cwd: pkg,
    env: cleanEnv(),
    stdio: "pipe",
  });
  for (const source of [pkg, ...companions]) {
    execFileSync("pi", ["install", source], {
      cwd: tmp,
      env: cleanEnv(),
      stdio: "pipe",
    });
  }

  const settingsFile = path.join(home, ".pi", "agent", "settings.json");
  const settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  settings.compaction = { enabled: false, keepRecentTokens: 50 };
  fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);
  rpc = openSession();
});

after(async () => {
  if (rpc) await rpc.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test("pi install loads the skills, the system-prompt rules and the companion tools", async () => {
  await withSession(async (s) => {
    const cmds = await s.command("get_commands");
    const names = cmds.data.commands.map((c) => c.name);
    assert.ok(
      names.includes("skill:commit") || names.includes("commit"),
      `expected commit skill in discovered commands, got: ${names.join(", ")}`,
    );

    const [call] = await s.prompt("hello", { text: "ready" });
    assert.match(call.systemPrompt, /Rule `writing`:/);
    assert.match(call.systemPrompt, /`set_session_title`/);
    for (const tool of ["bash", "read", "edit", "write", "Agent", "SubagentWorkflow", "process"]) {
      assert.ok(call.tools.includes(tool), `expected tool ${tool} in ${call.tools.join(", ")}`);
    }
  });
});

test("bash with git push --force comes back blocked with the guard's reason", async () => {
  await withSession(async (s) => {
    const calls = await s.prompt(
      "push the branch",
      { toolCall: { name: "bash", arguments: { command: "git push --force origin main" } } },
      { text: "stopped" },
    );
    assert.equal(calls.length, 2);
    const result = lastOfRole(calls[1].messages, "toolResult");
    assert.equal(result?.isError, true);
    assert.match(textOf(result), /force/i);
  });
});

test("a read of an R/*.R file includes the path-scoped rule once", async () => {
  await withSession(async (s) => {
    const rFile = path.join(s.cwd, "pkg", "R", "f.R");
    fs.mkdirSync(path.dirname(rFile), { recursive: true });
    fs.writeFileSync(rFile, "f <- function() 1\n");

    const calls = await s.prompt(
      "read it twice",
      { toolCall: { name: "read", arguments: { path: "pkg/R/f.R" } } },
      { toolCall: { name: "read", arguments: { path: "pkg/R/f.R" } } },
      { text: "done" },
    );
    assert.equal(calls.length, 3);
    const first = textOf(lastOfRole(calls[1].messages, "toolResult"));
    const second = textOf(lastOfRole(calls[2].messages, "toolResult"));
    assert.match(first, /f <- function\(\) 1/);
    assert.match(first, /roxygen/i);
    assert.match(second, /f <- function\(\) 1/);
    assert.doesNotMatch(second, /roxygen/i);
  });
});

test("/skill:commit reaches the model rendered with no injection syntax left", async () => {
  await withSession(async (s) => {
    const [call] = await s.prompt("/skill:commit fix the parser", { text: "done" });
    const prompt = textOf(lastOfRole(call.messages, "user"));
    assert.match(prompt, /<skill name="commit" location="[^"]+SKILL\.md">/);
    assert.match(prompt, /This skill commits only/);
    assert.match(prompt, /fix the parser/);
    assert.doesNotMatch(prompt, /!`|\$\{CLAUDE_SKILL_DIR\}|\{\{|\{%|nunjucks/);
  });
});

test("a read of one of the plugin's SKILL.md files comes back rendered", async () => {
  await withSession(async (s) => {
    const skillFile = path.join(pkg, "plugins", "nvl", "skills", "commit", "SKILL.md");
    const calls = await s.prompt(
      "read the commit skill",
      { toolCall: { name: "read", arguments: { path: skillFile } } },
      { text: "done" },
    );
    assert.equal(calls.length, 2);
    const result = textOf(lastOfRole(calls[1].messages, "toolResult"));
    assert.match(result, /This skill commits only/);
    assert.doesNotMatch(result, /render-skill\.sh|!`|\$\{CLAUDE_SKILL_DIR\}|\{\{|\{%|nunjucks/);
  });
});

test("compaction passes hooks/compact.md to the summary and resets path-scoped rules", async () => {
  await withSession(async (s) => {
    const rFile = path.join(s.cwd, "pkg", "R", "f.R");
    fs.mkdirSync(path.dirname(rFile), { recursive: true });
    fs.writeFileSync(rFile, "f <- function() 1\n");

    await s.prompt(
      "first turn",
      { toolCall: { name: "read", arguments: { path: "pkg/R/f.R" } } },
      { text: "read once" },
    );
    await s.prompt("second turn", { text: "ready to compact" });

    const { response, record } = await s.compact("Keep the active branch", "## Goal\nCompacted summary");
    assert.match(response.data.summary, /Compacted summary/);
    const summaryRequest = textOf(lastOfRole(record.messages, "user"));
    assert.match(summaryRequest, /Keep the active branch/);
    assert.match(summaryRequest, /Keep these in the summary, verbatim/);
    assert.match(summaryRequest, /The task env this session created/);

    const afterCompact = await s.prompt(
      "read after compact",
      { toolCall: { name: "read", arguments: { path: "pkg/R/f.R" } } },
      { text: "done" },
    );
    assert.match(afterCompact[0].systemPrompt, /Rule `writing`:/);
    assert.match(textOf(lastOfRole(afterCompact[1].messages, "toolResult")), /roxygen/i);
  });
});

test("the audit's workflow runs both questions of a change and reports their findings", { timeout: 60_000 }, async () => {
  await withSession(async (s) => {
    const skill = path.join(pkg, "plugins", "nvl", "skills", "audit");
    const finding = (id) => ({ id, site: "src/a.js:1", problem: "p", evidence: "e", instead: "i" });
    const answer = (id) => ({ name: "StructuredOutput", arguments: { findings: [finding(id)] } });
    await s.prompt(
      "audit the change",
      {
        toolCall: {
          name: "SubagentWorkflow",
          arguments: {
            scriptPath: path.join(skill, "scripts", "run.js"),
            args: {
              mode: "change",
              repo: "owner/pkg",
              tree: s.cwd,
              diff: path.join(s.cwd, "code.diff"),
              catalogues: [path.join(skill, "references")],
              models: { light: "", standard: "", strong: "" },
            },
          },
        },
      },
      { text: "started" },
      { when: "Your question: Does the change do what its issue asks for", toolCall: answer("scope") },
      { when: "Your question: What goes wrong with the change?", toolCall: answer("wrong") },
      // Each subtask ends with a turn of its own after its answer.
      { when: "Structured output provided successfully", text: "done" },
      { when: "Structured output provided successfully", text: "done" },
      { when: "<task-notification>", text: "reported" },
    );
    const calls = await s.received("<task-notification>");
    const notice = textOf(lastOfRole(calls.at(-1).messages, "user"));
    assert.match(notice, /<status>Done<\/status>/);
    const result = JSON.parse(notice.match(/<result>([\s\S]*?)<\/result>/)[1]);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.findings, [
      { question: "scope", ...finding("scope") },
      { question: "cases", ...finding("wrong") },
    ]);
  });
});
