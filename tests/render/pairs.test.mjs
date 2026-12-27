// The test renders every skill, reference and rule of the nvl plugin for each
// harness, alone or with a frontend. It checks that the text names only the
// mechanisms of the pair. The test refuses a tool of the other harness, `hc`
// outside herdr, and the Claude desktop app's tools outside that app.
// It also checks how a user config of each era names the pair.
// The test needs the renderer's packages: run `npm ci` in plugins/nvl first.
// Then run `node --test tests/render/pairs.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const plugin = path.join(root, "plugins", "nvl");
const render = path.join(plugin, "scripts", "render.mjs");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-pairs-")));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

// The tools of each harness, as the text names them.
const TOOLS = {
  claude: [/`Monitor`/, /run_in_background/, /`TaskStop`/, /\bWorkflow tool/, /`Explore`/, /task-notification/],
  pi: [/SubagentWorkflow/, /`process` tool/, /`process (?:stop|list)`/, /notify\.onKilled/, /(?<!_)set_session_title/, /ask_closing_question/],
};
// The mechanisms of a frontend that has its own: the Claude desktop app's
// tools, and herdr's commands. The commands of herdr reach every session in
// herdr, whichever harness runs the session.
const FRONTEND_TOOLS = {
  claude: [/mcp__ccd_/],
  herdr: [/`hc (?:ls|read|send|wait)\b/],
};
const PI_MODELS = JSON.stringify({ light: "openai/l", standard: "openai/s", strong: "openai/x" });
// Each pair, with the environment and the user config that give it.
const PAIRS = {
  "claude × claude": { env: { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" } },
  "claude": { env: { CLAUDE_CODE_ENTRYPOINT: "cli" } },
  "claude × zed": { env: { CLAUDE_CODE_ENTRYPOINT: "sdk-ts" }, user: "frontend: zed\nstage_command: ~/bin/session-stage\n" },
  "pi": { env: { PI_CODING_AGENT: "true", NVL_MODELS: PI_MODELS } },
  "pi × herdr": { env: { PI_CODING_AGENT: "true", NVL_MODELS: PI_MODELS, HC_TERMINAL_SOCKET: "/run/herdr.sock" } },
  "claude × herdr": { env: { CLAUDE_CODE_ENTRYPOINT: "cli", HC_TERMINAL_SOCKET: "/run/herdr.sock" } },
};

const skills = fs.readdirSync(path.join(plugin, "skills")).map((s) => path.join(plugin, "skills", s))
  .filter((d) => fs.existsSync(path.join(d, "template.md.njk")));
const references = (sk) => {
  const d = path.join(sk, "references");
  return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".njk")).map((f) => `references/${f}`) : [];
};
const PROBES = ["gh issue create --title t --body-file b.md", "gh pr checks 1 --watch", "git commit -m message"];

let n = 0;
// A place to render from, with the pair's user config and no project.
function setup({ env = {}, user = "" }) {
  const cwd = path.join(tmp, String(++n));
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, "user.yml"), user);
  const full = { ...process.env, CLAUDE_SKILLS_CEILING_DIR: tmp, CLAUDE_SKILLS_USER_CONFIG: path.join(cwd, "user.yml"),
    CLAUDE_CODE_ENTRYPOINT: "", PI_CODING_AGENT: "", NVL_MODELS: "", HC_TERMINAL_SOCKET: "", TMPDIR: tmp, ...env };
  return { cwd, env: full };
}
const hookText = (out) => {
  if (!out.trim()) return "";
  const h = JSON.parse(out).hookSpecificOutput;
  return h.additionalContext || h.permissionDecisionReason || "";
};
// Every text that a session of the pair can get, by name.
async function renderAll(pair) {
  const { cwd, env } = setup(pair);
  const node = (args, input) => {
    const p = run("node", [render, ...args], { cwd, env, maxBuffer: 1 << 24 });
    if (input !== undefined) p.child.stdin.end(input);
    return p.then((r) => r.stdout);
  };
  const jobs = [
    ...skills.flatMap((sk) => ["", ...references(sk)].map((ref) =>
      [`${path.basename(sk)}${ref ? "/" + ref : ""}`, node([sk, ...(ref ? [ref] : [])])])),
    ...[1, 2, 3, 4, 5].map((i) => [`rules part ${i}`, node(["--rules", String(i)]).then(hookText)]),
    ...PROBES.map((c, i) => [`command rules for ${c}`,
      node(["--command-rules"], JSON.stringify({ session_id: `pairs-${n}-${i}`, tool_input: { command: c } })).then(hookText)]),
  ];
  return Object.fromEntries(await Promise.all(jobs.map(async ([k, p]) => [k, await p])));
}
const named = (texts, patterns) => Object.entries(texts).flatMap(([k, t]) =>
  patterns.filter((re) => re.test(t)).map((re) => `${k}: ${re}`));

// The test renders each pair once, and the pair's tests share the result.
const cache = {};
const rendered = (name) => cache[name] ||= renderAll(PAIRS[name]);

for (const name of Object.keys(PAIRS)) {
  test(`${name} names only the tools of its harness`, async () => {
    const texts = await rendered(name);
    assert.ok(Object.values(texts).some((t) => /Rule `writing`/.test(t)), "the rules render");
    const other = name.split(" × ")[0] === "pi" ? TOOLS.claude : TOOLS.pi;
    assert.deepEqual(named(texts, other), []);
  });
  if (name.split(" × ")[0] === "pi") {
    test(`${name} offers answers and the end of the chat with ask_closing_question`, async () => {
      const rules = Object.entries(await rendered(name)).filter(([k]) => k.startsWith("rules part")).map(([, t]) => t).join("\n");
      const asking = rules.split("Rule `asking`:")[1].split("\nRule `")[0];
      assert.match(asking, /If you have the tool `ask_closing_question`/);
      assert.match(asking, /offer to close the chat/);
    });
  }
  const frontend = name.split(" × ")[1];
  test(`${name} does not name another frontend's tools`, async () => {
    const texts = await rendered(name);
    const other = Object.entries(FRONTEND_TOOLS).filter(([f]) => f !== frontend).flatMap(([, res]) => res);
    assert.deepEqual(named(texts, other), []);
    for (const re of FRONTEND_TOOLS[frontend] || []) assert.ok(named(texts, [re]).length, `${re} names the frontend's own tool`);
  });
  const herdr = frontend === "herdr";
  test(`${name} ${herdr ? "lists, reads and messages sessions with hc" : "has no sessions rule"}`, async () => {
    const texts = await rendered(name);
    const rules = Object.entries(texts).filter(([k]) => k.startsWith("rules part")).map(([, t]) => t).join("\n");
    if (herdr) {
      assert.match(rules, /Rule `sessions`/);
      for (const c of ["ls", "read", "send", "wait"]) assert.match(rules, new RegExp(`\`hc ${c}\\b`));
    } else {
      assert.doesNotMatch(rules, /Rule `sessions`/);
    }
  });
}

// The harness, the frontend and whether the session can set its title,
// as the rules show them: the session-titles rule names the title's tool.
async function titleOf(pair) {
  const { cwd, env } = setup(pair);
  const parts = await Promise.all([1, 2, 3, 4, 5].map((i) => run("node", [render, "--rules", String(i)], { cwd, env }).then((r) => hookText(r.stdout))));
  const text = parts.join("\n");
  return { text, title: text.match(/^Set the title .*$/m)?.[0] || "" };
}

test("an older user config still names the pair", async () => {
  const desktop = await titleOf({ user: "frontend: desktop\n" });
  assert.match(desktop.title, /mcp__ccd_session_mgmt__set_session_title/, "frontend desktop reads as claude");
  const pi = await titleOf({ user: "frontend: pi\n" });
  assert.match(pi.title, /the tool `set_session_title`/, "frontend pi reads as harness pi");
  const cli = await titleOf({ user: "frontend: cli\n" });
  assert.equal(cli.title, "", "frontend cli reads as no frontend");
  const other = await titleOf({ user: "frontend: other\n", env: { PI_CODING_AGENT: "true" } });
  assert.match(other.title, /the tool `set_session_title`/, "frontend other leaves the harness's layer");
  const detected = await titleOf({ user: "frontend: cli\n", env: { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" } });
  assert.match(detected.title, /mcp__ccd_session_mgmt__set_session_title/, "with frontend cli in the config, the renderer still detects the frontend");
  for (const t of [desktop, pi, cli, other, detected]) assert.doesNotMatch(t.text, /has problems/);
});

test("the frontend's layer comes before the harness's", async () => {
  const both = await titleOf({ user: "harness: pi\nfrontend: claude\n" });
  assert.match(both.title, /mcp__ccd_session_mgmt__set_session_title/);
  const zed = await titleOf({ user: "frontend: zed\n" });
  assert.equal(zed.title, "", "zed has no title tool of its own, and no stage_command is set");
});
