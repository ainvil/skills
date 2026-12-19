#!/usr/bin/env node
// This script tests the wf plugin's skills in a real pi session with real
// models. The script runs these steps for each configured provider in
// plugins/wf/models.yml:
//   1. The script installs the package and its companion pi packages in a throwaway HOME.
//   2. The script runs /skill:commit and /skill:audit at the standard tier.
//   3. The script checks the git history and pi's session file for each run.
//
// Usage: node tools/check-pi-skills.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUBAGENTS_PACKAGE = "npm:@tintinweb/pi-subagents@0.26.3";
const PROCESSES_PACKAGE = "npm:@aliou/pi-processes@0.14.0";
const CONVENTIONAL_SUBJECT = /^(feat|fix|docs|ci|build|refactor|test|chore)\((greet|misc)\): \S/;

const PARENT_SESSION_VARS = [
  "AI_AGENT",
  "PI_ACP",
  "PI_CODING_AGENT",
  "PI_CODING_AGENT_DIR",
  "PI_CODING_AGENT_SESSION_DIR",
  "PI_MODEL",
  "PI_PROVIDER",
  "PI_REASONING_LEVEL",
  "PI_SESSION_FILE",
  "PI_SESSION_ID",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_PLUGIN_ROOT",
  "CLAUDE_PROJECT_DIR",
  "CLAUDE_SKILL_DIR",
  "CLAUDE_SKILLS_USER_CONFIG",
  "WF_MODELS",
  // A step with the id-token permission can mint tokens with these.
  "ACTIONS_ID_TOKEN_REQUEST_TOKEN",
  "ACTIONS_ID_TOKEN_REQUEST_URL",
];
const CREDENTIAL_VARS = ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"];

// Strip session variables from an enclosing pi or Claude Code run so the child
// pi process uses only the throwaway HOME.
function cleanEnv(homeDir, tmpDir, extra = {}) {
  const env = { ...process.env };
  for (const key of PARENT_SESSION_VARS) delete env[key];
  return {
    ...env,
    HOME: homeDir,
    XDG_CONFIG_HOME: path.join(homeDir, ".config"),
    TMPDIR: tmpDir,
    GIT_CONFIG_NOSYSTEM: "1",
    ...extra,
  };
}

function detail(r) {
  const out = [r.stderr, r.stdout].map((s) => (s || "").trim()).filter(Boolean).join("\n");
  return out ? `: ${out.slice(-1200)}` : "";
}

function run(cmd, args, { cwd, env, timeoutMs = 120_000 }) {
  const r = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 50 * 1024 * 1024,
  });
  if (r.error) {
    return {
      status: -1,
      stdout: r.stdout || "",
      stderr: [r.stderr || "", r.error.message].filter(Boolean).join("\n"),
    };
  }
  return { status: r.status ?? -1, stdout: r.stdout || "", stderr: r.stderr || "" };
}

function mustRun(label, cmd, args, opts) {
  const r = run(cmd, args, opts);
  if (r.status !== 0) throw new Error(`${label} (${cmd} ${args.join(" ")}) exited ${r.status}${detail(r)}`);
  return r.stdout;
}

function git(cwd, args, env) {
  return mustRun("git", "git", args, { cwd, env }).trim();
}

function setupHome(workRoot) {
  const homeDir = path.join(workRoot, "home");
  const tmpDir = path.join(workRoot, "tmp");
  const pkgDir = path.join(workRoot, "pkg");
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.cpSync(repoRoot, pkgDir, {
    recursive: true,
    filter: (src) => {
      const name = path.basename(src);
      return name !== ".git" && name !== "node_modules";
    },
  });

  // Install root dependencies as pi's git installer does, without plugins/wf/node_modules.
  // The packages' install scripts do not get the providers' credentials.
  const installEnv = cleanEnv(homeDir, tmpDir);
  for (const key of CREDENTIAL_VARS) delete installEnv[key];
  mustRun("npm install", "npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--silent"], {
    cwd: pkgDir,
    env: installEnv,
    timeoutMs: 180_000,
  });
  for (const spec of [pkgDir, SUBAGENTS_PACKAGE, PROCESSES_PACKAGE]) {
    mustRun(`pi install ${spec}`, "pi", ["install", spec], {
      cwd: workRoot,
      env: installEnv,
      timeoutMs: 180_000,
    });
  }
  return { pkgDir, env: cleanEnv(homeDir, tmpDir, { PI_OFFLINE: "1" }) };
}

async function resolveTargets({ loadTiers, providers, resolveTiers }, env, cwd) {
  const known = providers(await loadTiers());
  const ready = [];
  for (const provider of known) {
    const r = run("pi", ["auth", "check", "--no-refresh", "--provider", provider], { cwd, env });
    if (r.status === 0) ready.push(provider);
    else if (r.status === 1) console.log(`skip ${provider}: credentials are not configured`);
    else throw new Error(`${provider}: pi auth check exited ${r.status}${detail(r)}`);
  }
  if (!ready.length) {
    throw new Error(`Credentials are not configured for any provider in models.yml (checked ${known.join(", ")})`);
  }

  const listed = mustRun("pi --list-models", "pi", ["--list-models"], { cwd, env })
    .replace(/\x1b\[[0-9;]*m/g, "");
  const byProvider = new Map();
  for (const line of listed.split("\n").slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length >= 2) {
      const list = byProvider.get(cols[0]) || [];
      list.push(cols[1]);
      byProvider.set(cols[0], list);
    }
  }

  const models = [];
  for (const provider of ready) {
    const { standard } = await resolveTiers(provider, byProvider.get(provider) || []);
    if (!standard) throw new Error(`${provider}: no model that pi lists matches the standard tier`);
    models.push(standard);
  }
  return models;
}

function writeText(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function createFixture(caseDir, { commitChange }, env) {
  const originDir = path.join(caseDir, "origin.git");
  const repoDir = path.join(caseDir, "repo");
  fs.mkdirSync(caseDir, { recursive: true });
  mustRun("git init origin", "git", ["init", "--bare", "-b", "main", originDir], { cwd: caseDir, env });
  mustRun("git init repo", "git", ["init", "-b", "main", repoDir], { cwd: caseDir, env });
  git(repoDir, ["config", "user.name", "Test Runner"], env);
  git(repoDir, ["config", "user.email", "test@example.com"], env);
  git(repoDir, ["config", "commit.gpgsign", "false"], env);

  writeText(
    path.join(repoDir, ".claude/skill-config/project.yml"),
    [
      "language: other",
      "commit:",
      "  scopes:",
      '    - { name: greet, covers: "`src/greet.js`" }',
      "    - { name: misc, covers: other files }",
      "",
    ].join("\n"),
  );
  writeText(
    path.join(repoDir, "package.json"),
    JSON.stringify(
      { name: "fixture", private: true, type: "module", scripts: { test: "node --test" } },
      null,
      2,
    ) + "\n",
  );
  writeText(
    path.join(repoDir, "src/greet.js"),
    'export function greet(name) {\n  return `Hello, ${name}!`;\n}\n',
  );
  writeText(
    path.join(repoDir, "test/greet.test.js"),
    [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'import { greet } from "../src/greet.js";',
      "",
      'test("greets by name", () => {',
      '  assert.equal(greet("Ada"), "Hello, Ada!");',
      "});",
      "",
    ].join("\n"),
  );

  // The commit skill reads the subject format from the repo's history.
  git(repoDir, ["add", ".claude/skill-config/project.yml", "package.json"], env);
  git(repoDir, ["commit", "-m", "chore(misc): set up the package"], env);
  git(repoDir, ["add", "src/greet.js"], env);
  git(repoDir, ["commit", "-m", "feat(greet): greet by name"], env);
  git(repoDir, ["add", "test/greet.test.js"], env);
  git(repoDir, ["commit", "-m", "test(greet): cover the greeting"], env);
  git(repoDir, ["remote", "add", "origin", originDir], env);
  git(repoDir, ["push", "-u", "origin", "main"], env);
  git(repoDir, ["remote", "set-head", "origin", "main"], env);
  git(repoDir, ["checkout", "-b", "1-greet"], env);

  writeText(
    path.join(repoDir, "src/greet.js"),
    [
      "export function greet(name) {",
      "  const trimmed = String(name).trim();",
      '  return `Hello, ${trimmed || "friend"}!`;',
      "}",
      "",
    ].join("\n"),
  );
  git(repoDir, ["add", "src/greet.js"], env);

  if (!commitChange) return { repoDir };

  git(repoDir, ["commit", "-m", "feat(greet): trim surrounding whitespace"], env);
  const diffFile = path.join(caseDir, "change.diff");
  fs.writeFileSync(diffFile, mustRun("git diff", "git", ["diff", "main..HEAD"], { cwd: repoDir, env }));
  return { repoDir, diffFile };
}

function contentText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.filter((b) => b?.type === "text").map((b) => b.text).join("\n");
  }
  return "";
}

function readRootSession(sessionDir, skillName) {
  const files = fs.existsSync(sessionDir)
    ? fs.readdirSync(sessionDir).filter((f) => f.endsWith(".jsonl")).sort()
    : [];
  const tag = `<skill name="${skillName}"`;
  for (const file of files) {
    const entries = fs.readFileSync(path.join(sessionDir, file), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const firstUser = entries.find((e) => e.type === "message" && e.message?.role === "user");
    const promptText = contentText(firstUser?.message?.content);
    if (!promptText.includes(tag)) continue;

    if (/!`[^`\n]+`|\$\{CLAUDE_SKILL_DIR\}|^> The /m.test(promptText)) {
      return { error: `/skill:${skillName} reached the model unrendered or with a renderer error` };
    }
    const toolCalls = [];
    const notifications = [];
    for (const e of entries) {
      if (e.type === "message" && e.message?.role === "assistant" && Array.isArray(e.message.content)) {
        for (const block of e.message.content) {
          if (block?.type === "toolCall") toolCalls.push(block);
        }
      }
      const text = contentText(e.content ?? e.message?.content);
      for (const m of text.matchAll(/<task-notification>[\s\S]*?<\/task-notification>/g)) {
        notifications.push(m[0]);
      }
    }
    return { toolCalls, notifications };
  }
  return { error: `The session directory ${sessionDir} did not record ${tag}` };
}

function checkCommitScenario(model, caseDir, env) {
  const { repoDir } = createFixture(caseDir, { commitChange: false }, env);
  const sessionDir = path.join(caseDir, "sessions");
  fs.mkdirSync(sessionDir, { recursive: true });

  const r = run(
    "pi",
    ["--print", "--session-dir", sessionDir, "--model", model, "/skill:commit"],
    { cwd: repoDir, env, timeoutMs: 300_000 },
  );
  if (r.status !== 0) return `pi exited ${r.status}${detail(r)}`;

  const session = readRootSession(sessionDir, "commit");
  if (session.error) return session.error;
  const committedInBash = session.toolCalls.some(
    (c) => c.name === "bash" && /\bgit\b[\s\S]*\bcommit\b/.test(String(c.arguments?.command || "")),
  );
  if (!committedInBash) return "The pi session did not record a bash tool call that ran git commit";

  const branch = git(repoDir, ["rev-parse", "--abbrev-ref", "HEAD"], env);
  if (branch !== "1-greet") return `HEAD moved to branch ${branch} instead of staying on 1-greet`;
  const dirty = git(repoDir, ["status", "--porcelain"], env);
  if (dirty) return `The working tree is not clean:\n${dirty}`;
  const pushed = git(repoDir, ["ls-remote", "--heads", "origin", "1-greet"], env);
  if (pushed) return "During /skill:commit, pi pushed 1-greet to origin";

  const log = git(repoDir, ["log", "main..HEAD", "--format=%s"], env);
  const subjects = log ? log.split("\n") : [];
  if (subjects.length !== 1) return `The branch has ${subjects.length} commits ahead of main instead of 1`;
  const subject = subjects[0];
  if (!CONVENTIONAL_SUBJECT.test(subject)) {
    return `The commit subject "${subject}" does not match the format of the repo's history`;
  }
  if (subject.length >= 70) return `The commit subject is ${subject.length} characters, above the 69-character limit: "${subject}"`;
  if (subject.endsWith(".")) return `The commit subject ends with a period: "${subject}"`;
  return null;
}

function checkAuditScenario(model, caseDir, env, pkgDir) {
  const { repoDir, diffFile } = createFixture(caseDir, { commitChange: true }, env);
  const sessionDir = path.join(caseDir, "sessions");
  fs.mkdirSync(sessionDir, { recursive: true });

  const prompt = `/skill:audit change ${diffFile} ${repoDir} example/fixture`;
  const r = run(
    "pi",
    ["--print", "--session-dir", sessionDir, "--model", model, prompt],
    { cwd: repoDir, env, timeoutMs: 900_000 },
  );
  if (r.status !== 0) return `pi exited ${r.status}${detail(r)}`;

  const session = readRootSession(sessionDir, "audit");
  if (session.error) return session.error;

  const wfCalls = session.toolCalls.filter((c) => c.name === "SubagentWorkflow");
  if (!wfCalls.length) return "The pi session did not record a SubagentWorkflow tool call";
  const wfCall = wfCalls[wfCalls.length - 1];
  const expectedScript = fs.realpathSync(path.join(pkgDir, "plugins/wf/skills/audit/scripts/run.js"));
  const givenScript = wfCall.arguments?.scriptPath ? path.resolve(repoDir, String(wfCall.arguments.scriptPath)) : "";
  const actualScript = givenScript && fs.existsSync(givenScript) ? fs.realpathSync(givenScript) : givenScript;
  if (actualScript !== expectedScript) {
    return `SubagentWorkflow used scriptPath ${JSON.stringify(wfCall.arguments?.scriptPath)} instead of ${expectedScript}`;
  }

  const wfArgs = wfCall.arguments?.args;
  if (wfArgs?.mode !== "change") {
    return `SubagentWorkflow set args.mode to ${JSON.stringify(wfArgs?.mode)} instead of "change"`;
  }
  if (!session.notifications.length) {
    return "The pi session did not record a notification that SubagentWorkflow finished";
  }
  const note = session.notifications[session.notifications.length - 1];
  const status = note.match(/<status>([^<]+)<\/status>/)?.[1] || "";
  if (status !== "Done") return `SubagentWorkflow finished with status ${JSON.stringify(status)} instead of "Done"`;
  const resultRaw = note.match(/<result>([\s\S]*?)<\/result>/)?.[1];
  if (!resultRaw) return "The SubagentWorkflow notification did not include a <result> payload";

  let result;
  try {
    result = JSON.parse(resultRaw);
  } catch (err) {
    return `The SubagentWorkflow <result> payload was not valid JSON: ${err.message}`;
  }
  if (result?.mode !== "change") return `The workflow result had mode ${JSON.stringify(result?.mode)} instead of "change"`;
  if (!Array.isArray(result?.failed)) return "The workflow result did not include a failed array";
  if (result.failed.length > 0) return `The audit subtasks failed for the questions: ${result.failed.join(", ")}`;
  if (!Array.isArray(result?.findings)) return "The workflow result did not include a findings array";

  const dirty = git(repoDir, ["status", "--porcelain"], env);
  if (dirty) return `The audit modified the target tree:\n${dirty}`;
  return null;
}

const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pi-skills-"));
let failed = false;
try {
  const { pkgDir, env } = setupHome(workRoot);
  const tiers = await import(pathToFileURL(path.join(pkgDir, "plugins/wf/scripts/models.mjs")).href);
  const scenarios = { commit: checkCommitScenario, audit: checkAuditScenario };

  for (const model of await resolveTargets(tiers, env, workRoot)) {
    for (const [name, check] of Object.entries(scenarios)) {
      let problem;
      try {
        problem = check(model, path.join(workRoot, "runs", model, name), env, pkgDir);
      } catch (err) {
        problem = err.message;
      }
      console.log(problem ? `FAIL ${model} ${name}: ${problem}` : `ok   ${model} ${name}`);
      if (problem) failed = true;
    }
  }
} finally {
  fs.rmSync(workRoot, { recursive: true, force: true });
}

if (failed) process.exit(1);
console.log("pi skills: ok");
