// Tests of the nvl plugin's pi extension, through a stand-in for pi's API.
// The tests call the extension's handlers as pi would call them, and the
// hooks run for real from hooks.json. Run with
// `node --test tests/pi/extension.test.mjs`; it needs the renderer's
// packages (npm ci in plugins/nvl).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Stub pi's host-provided module so this unit test runs under plain Node
// without pi installed.
register(`data:text/javascript,${encodeURIComponent(`
  const stub = "data:text/javascript,export async function compact(_p,model,_k,_h,instructions,_s,_t,stream){const s=await stream(model,{messages:[]},{});return {summary:instructions+'\\\\n'+s};}";
  export function resolve(specifier, context, next) {
    if (specifier === "@earendil-works/pi-coding-agent") return { shortCircuit: true, url: stub };
    return next(specifier, context);
  }
`)}`);

const { default: nvl, expandSkill, outcome } = await import("../../plugins/nvl/pi/extension.js");
const { newest, resolveTiers, subagentModels } = await import("../../plugins/nvl/scripts/models.mjs");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-pi-test-")));
// Hooks keep per-session markers under $TMPDIR; the user's config stays out.
process.env.TMPDIR = scratch;
process.env.CLAUDE_SKILLS_CEILING_DIR = scratch;
process.env.CLAUDE_SKILLS_USER_CONFIG = path.join(scratch, "no-user.yml");
delete process.env.CLAUDE_CODE_ENTRYPOINT;

// The list available holds the models that the user can use, as
// provider/id, and signedIn the providers that the user signed in to rather
// than gave an API key for.
function fakePi({ available = [], signedIn = [], provider = "openai" } = {}) {
  const handlers = {};
  const tools = {};
  const names = [];
  const pi = {
    on: (event, h) => { (handlers[event] ||= []).push(h); },
    registerTool: (tool) => { tools[tool.name] = tool; },
    setSessionName: (name) => { names.push(name); },
  };
  nvl(pi);
  let n = 0;
  const ctx = {
    cwd: scratch,
    hasUI: false,
    model: { provider, id: "gpt-6.2-sol" },
    sessionManager: { getSessionId: () => `test-${process.pid}-${++n}`, getSessionFile: () => "" },
    modelRegistry: {
      getAvailable: () => available.map((m) => ({ provider: m.split("/")[0], id: m.slice(m.indexOf("/") + 1) })),
      isUsingOAuth: (m) => signedIn.includes(m.provider),
      streamSimple: () => Promise.resolve("streamed"),
    },
  };
  const sid = ctx.sessionManager.getSessionId();
  ctx.sessionManager.getSessionId = () => sid;
  const emit = async (event, payload) => {
    let result;
    for (const h of handlers[event] || []) result = (await h(payload, ctx)) ?? result;
    return result;
  };
  return { handlers, ctx, emit, tools, names };
}

test("the title tool sets the pi session name as the stage changes", async () => {
  const { tools, names } = fakePi();
  const { execute } = tools.set_session_title;
  await execute("title-1", { title: "Fix pkg#42: [1/8] exploring" });
  await execute("title-2", { title: "Fix pkg#42: [2/8] building" });
  await assert.rejects(execute("title-3", { title: " " }), /must not be blank/);
  assert.deepEqual(names, ["Fix pkg#42: [1/8] exploring", "Fix pkg#42: [2/8] building"]);
});

test("the extension handles the events that hooks.json needs", () => {
  const { handlers } = fakePi();
  for (const e of ["session_start", "session_compact", "before_agent_start", "tool_call", "tool_result", "session_before_compact", "input"]) {
    assert.ok(handlers[e], e);
  }
});

test("SessionStart's rules go into the system prompt", async () => {
  const { emit } = fakePi();
  await emit("session_start", { reason: "startup" });
  const event = { systemPromptOptions: { sections: {} } };
  await emit("before_agent_start", event);
  const text = event.systemPromptOptions.sections["nvl-plugin"] || "";
  assert.match(text, /Rule `writing`/);
  assert.doesNotMatch(text, /Rule `ci-monitoring`/, "a rule with commands waits for its command");
});

test("a rule's command is refused once with the rule, then runs", async () => {
  const { emit } = fakePi();
  const watch = { toolName: "bash", input: { command: "gh pr checks 1 --watch" } };
  const first = await emit("tool_call", { ...watch, toolCallId: "w1" });
  assert.equal(first?.block, true);
  assert.match(first.reason, /Rule `ci-monitoring`/);
  assert.match(first.reason, /process` tool/, "the rule renders for the pi harness");
  const again = await emit("tool_call", { ...watch, toolCallId: "w2" });
  assert.equal(again?.block, undefined);
});

test("a guard blocks a force push, and lets an ordinary command pass", async () => {
  const { emit } = fakePi();
  const blocked = await emit("tool_call", { toolName: "bash", toolCallId: "1", input: { command: "git push --force origin x" } });
  assert.equal(blocked?.block, true);
  assert.match(blocked.reason, /force/i);
  const passed = await emit("tool_call", { toolName: "bash", toolCallId: "2", input: { command: "ls" } });
  assert.equal(passed?.block, undefined);
});

test("a guard that asks blocks the call when there is no UI to ask in", async () => {
  const { emit } = fakePi();
  const r = await emit("tool_call", { toolName: "bash", toolCallId: "3", input: { command: "git push --force-with-lease origin x" } });
  assert.equal(r?.block, true);
});

test("an edit of a file that roxygen generated is refused", async () => {
  const man = path.join(scratch, "pkg", "man");
  fs.mkdirSync(man, { recursive: true });
  fs.writeFileSync(path.join(man, "f.Rd"), "% Generated by roxygen2: do not edit by hand\n");
  const { emit } = fakePi();
  const r = await emit("tool_call", { toolName: "edit", toolCallId: "4", input: { path: "pkg/man/f.Rd", edits: [{ oldText: "a", newText: "b" }] } });
  assert.equal(r?.block, true);
  assert.match(r.reason, /roxygen/);
});

test("a path-scoped rule joins the first result for a matching file, once", async () => {
  const file = path.join(scratch, "pkg", "R", "f.R");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "f <- function() 1\n");
  const { emit } = fakePi();
  const read = (id) => emit("tool_result", { toolName: "read", toolCallId: id, input: { path: file }, content: [{ type: "text", text: "f <- function() 1" }], isError: false });
  const first = await read("5");
  assert.ok(first?.content?.length === 2, "the rule is added to the result");
  assert.equal((await read("6")), undefined, "and not again");
});

test("/skill:<name> renders the skill as Claude Code would", async () => {
  const { emit } = fakePi();
  const r = await emit("input", { text: "/skill:commit fix the parser" });
  assert.equal(r.action, "transform");
  assert.match(r.text, /^<skill name="commit" location="[^"]+SKILL.md">/);
  assert.doesNotMatch(r.text, /!`/);
  assert.doesNotMatch(r.text, /\$\{CLAUDE_SKILL_DIR\}|\{\{|\{%/);
  assert.match(r.text, /This skill commits only/);
});

test("a skill of another package and other input pass through", async () => {
  const { emit } = fakePi();
  assert.deepEqual(await emit("input", { text: "/skill:not-ours x" }), { action: "continue" });
  assert.deepEqual(await emit("input", { text: "hello" }), { action: "continue" });
});

test("a read of one of the plugin's SKILL.md files returns it rendered", async () => {
  const { emit } = fakePi();
  const file = path.join(root, "plugins/nvl/skills/commit/SKILL.md");
  const r = await emit("tool_result", { toolName: "read", toolCallId: "7", input: { path: file }, content: [{ type: "text", text: fs.readFileSync(file, "utf8") }], isError: false });
  assert.match(r.content[0].text, /This skill commits only/);
  assert.doesNotMatch(r.content[0].text, /render-skill\.sh/);
});

test("expandSkill substitutes the arguments and runs each command", async () => {
  const dir = path.join(scratch, "skill");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: x\n---\n# X $0\n\nAll: $ARGUMENTS\n\n!`echo dir=$CLAUDE_SKILL_DIR $ARGUMENTS`\n");
  const runs = [];
  const run = async (cmd, env) => { runs.push({ cmd, env }); return { code: 0, stdout: "ran\n", stderr: "" }; };
  const text = await expandSkill(path.join(dir, "SKILL.md"), 'one "two three"', run);
  assert.equal(text, "# X one\n\nAll: one \"two three\"\n\nran");
  assert.equal(runs[0].env.CLAUDE_SKILL_DIR, dir);
  assert.doesNotMatch(runs[0].cmd, /one/, "the arguments never reach a command");
});

test("expandSkill appends arguments that no placeholder takes", async () => {
  const dir = path.join(scratch, "skill2");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), "# Y\n");
  const text = await expandSkill(path.join(dir, "SKILL.md"), "a b", async () => ({ code: 0, stdout: "", stderr: "" }));
  assert.equal(text, "# Y\n\nARGUMENTS: a b");
});

test("outcome reads hook output as Claude Code does", () => {
  assert.equal(outcome({ code: 2, stdout: "", stderr: "no\n" }).deny, "no");
  assert.equal(outcome({ code: 0, stdout: JSON.stringify({ hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: "r" } }), stderr: "" }).deny, "r");
  assert.equal(outcome({ code: 0, stdout: JSON.stringify({ hookSpecificOutput: { permissionDecision: "ask", permissionDecisionReason: "q" } }), stderr: "" }).ask, "q");
  assert.deepEqual(outcome({ code: 0, stdout: JSON.stringify({ hookSpecificOutput: { additionalContext: "c" } }), stderr: "" }).context, ["c"]);
  assert.equal(outcome({ code: 0, stdout: "plain\n", stderr: "" }).text, "plain");
  assert.equal(outcome({ code: 1, stdout: "", stderr: "x" }).deny, null, "a failing hook fails open");
});

test("each tier takes the newest version of its family, without variants or snapshots", async () => {
  assert.equal(newest("gpt-*-sol", ["gpt-6-sol", "gpt-6.2-sol", "gpt-6.10-sol", "gpt-6.2-sol-cyber"]), "gpt-6.10-sol");
  assert.equal(newest("claude-haiku-*", ["claude-haiku-4-5", "claude-haiku-5-5", "claude-haiku-4-5-20251001"]), "claude-haiku-5-5");
  assert.deepEqual(await resolveTiers("google", ["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-argon"]),
    { light: "google/gemini-4-hydrogen", standard: "google/gemini-4-neon", strong: "" });
});

const ANTHROPIC = ["anthropic/claude-haiku-5-5", "anthropic/claude-sonnet-5-5", "anthropic/claude-opus-5-5"];
const CODEX = ["openai-codex/gpt-6.1-terra", "openai-codex/gpt-6.2-sol", "openai-codex/gpt-6.3-astra"];
const GOOGLE = ["google/gemini-4-hydrogen", "google/gemini-4-neon", "google/gemini-4-carbon"];
const available = (...lists) => lists.flat().map((m) => ({ provider: m.split("/")[0], id: m.slice(m.indexOf("/") + 1) }));
const signedIn = (...ps) => (p) => ps.includes(p);

test("the subagents run on another provider that the user signed in to", async () => {
  const all = available(ANTHROPIC, CODEX, GOOGLE);
  const codex = { light: "openai-codex/gpt-6.1-terra", standard: "openai-codex/gpt-6.2-sol", strong: "openai-codex/gpt-6.3-astra" };
  const anthropic = { light: "anthropic/claude-haiku-5-5", standard: "anthropic/claude-sonnet-5-5", strong: "anthropic/claude-opus-5-5" };
  assert.deepEqual(await subagentModels("anthropic", all, { signedIn: signedIn("anthropic", "openai-codex") }), codex);
  assert.deepEqual(await subagentModels("openai-codex", all, { signedIn: signedIn("anthropic", "openai-codex") }), anthropic,
    "the file's order puts anthropic first");
  assert.deepEqual(await subagentModels("anthropic", all, { signedIn: signedIn("anthropic") }), anthropic,
    "a provider with only an API key is no candidate");
  assert.deepEqual(await subagentModels("anthropic", available(ANTHROPIC, CODEX.slice(0, 2), GOOGLE),
    { signedIn: signedIn("anthropic", "openai-codex", "google") }),
  { light: "google/gemini-4-hydrogen", standard: "google/gemini-4-neon", strong: "google/gemini-4-carbon" },
  "a provider without a model for every tier is skipped");
  assert.deepEqual(await subagentModels("anthropic", available(ANTHROPIC)), anthropic);
});

test("the user's list of providers replaces the file's order, and a pin wins", async () => {
  const all = available(ANTHROPIC, CODEX, GOOGLE);
  const user = (u) => ({ signedIn: signedIn("anthropic", "openai-codex"), user: u });
  assert.equal((await subagentModels("anthropic", all, user({ subagents: { providers: ["google", "openai-codex"] } }))).standard,
    "google/gemini-4-neon", "a listed provider qualifies with an API key");
  assert.equal((await subagentModels("anthropic", all, user({ subagents: { providers: ["anthropic", "openai-codex"] } }))).standard,
    "openai-codex/gpt-6.2-sol", "the session's provider is skipped");
  assert.equal((await subagentModels("anthropic", all, user({ subagents: { providers: ["anthropic"] } }))).standard,
    "anthropic/claude-sonnet-5-5", "a list of the session's provider alone keeps the subagents there");
  assert.deepEqual(await subagentModels("anthropic", available(ANTHROPIC, CODEX.slice(1)), user({ models: { light: "anthropic/claude-haiku-5-5" } })),
    { light: "anthropic/claude-haiku-5-5", standard: "openai-codex/gpt-6.2-sol", strong: "openai-codex/gpt-6.3-astra" },
    "a pinned tier does not need a model in the provider");
  assert.equal((await subagentModels("anthropic", all, user({ subagents: { providers: "google" }, models: "x" }))).standard,
    "openai-codex/gpt-6.2-sol", "a value of the wrong type counts as unset, as the renderer treats it");
});

test("the extension hands the skills the models of the other provider", async () => {
  const { emit } = fakePi({ provider: "anthropic", available: [...ANTHROPIC, ...CODEX, ...GOOGLE], signedIn: ["anthropic", "openai-codex"] });
  await emit("model_select", {});
  const r = await emit("input", { text: "/skill:writing check draft.md" });
  assert.match(r.text, /openai-codex\/gpt-6\.2-sol/);
});

test("the audit renders pi's workflow tool, without Claude Code's monitoring", async () => {
  const { emit } = fakePi();
  const r = await emit("input", { text: "/skill:audit" });
  assert.match(r.text, /SubagentWorkflow/);
  assert.doesNotMatch(r.text, /status\.py/);
});

test("each bash call runs the lines that SessionStart hooks write to CLAUDE_ENV_FILE, after the guards", async () => {
  const { emit } = fakePi();
  await emit("session_start", { reason: "startup" });
  const event = { toolName: "bash", toolCallId: "env-1", input: { command: "gh pr view 3" } };
  assert.equal((await emit("tool_call", event))?.block, undefined);
  const lines = event.input.command.split("\n");
  assert.equal(lines.at(-1), "gh pr view 3");
  assert.match(lines.slice(0, -1).join("\n"), /plugins\/nvl\/shims/, "the prose check's stand-in for gh goes on PATH");
  const blocked = { toolName: "bash", toolCallId: "env-2", input: { command: "git push --force origin x" } };
  assert.equal((await emit("tool_call", blocked))?.block, true);
  assert.equal(blocked.input.command, "git push --force origin x");
});

// Under pi-claude-bridge, the bridge's Claude Code process injects the rules
// with its own SessionStart hooks, if Claude Code's user settings enable the
// plugin, so the section must not repeat them then.
const claudeSettings = (enabledPlugins) => {
  const dir = fs.mkdtempSync(path.join(scratch, "claude-config-"));
  if (enabledPlugins) fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ enabledPlugins }));
  return dir;
};
const withClaudeConfig = async (dir, f) => {
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  try { await f(); } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
  }
};

test("under pi-claude-bridge's provider the extension leaves the rules out of its section, and the hooks still run", () => withClaudeConfig(claudeSettings({ "nvl@ainvil": true }), async () => {
  const { emit, ctx } = fakePi({ provider: "claude-bridge" });
  await emit("session_start", { reason: "startup" });
  const section = async () => {
    const event = { systemPromptOptions: { sections: {} } };
    await emit("before_agent_start", event);
    return event.systemPromptOptions.sections["nvl-plugin"] || "";
  };
  assert.equal(await section(), "", "no rule text under the bridge");
  const call = { toolName: "bash", toolCallId: "bridge-1", input: { command: "gh pr view 3" } };
  await emit("tool_call", call);
  assert.match(call.input.command, /plugins\/nvl\/shims/, "the SessionStart hooks ran: the gh stand-in is on PATH");
  ctx.model = { provider: "openai", id: "gpt-6.2-sol" };
  assert.match(await section(), /Rule `writing`/, "the extension adds the rules again after a switch to another provider");
  ctx.model = { provider: "claude-bridge", id: "claude-opus" };
  assert.equal(await section(), "", "the extension leaves the rules out again after a switch back");
}));

test("under pi-claude-bridge's provider the extension keeps the rules when Claude Code does not load the plugin", async () => {
  for (const [label, enabled] of [["no settings", null], ["plugin off", { "nvl@ainvil": false }], ["another plugin", { "other@ainvil": true }]]) {
    await withClaudeConfig(claudeSettings(enabled), async () => {
      const { emit } = fakePi({ provider: "claude-bridge" });
      await emit("session_start", { reason: "startup" });
      const event = { systemPromptOptions: { sections: {} } };
      await emit("before_agent_start", event);
      assert.match(event.systemPromptOptions.sections["nvl-plugin"] || "", /Rule `writing`/, label);
    });
  }
});

test("under pi the prose check judges with pi -p and the standard tier", async () => {
  const { spawnSync } = await import("node:child_process");
  const fake = path.join(scratch, "fake-pi");
  const argsFile = path.join(scratch, "fake-pi-args");
  const bin = path.join(scratch, "fake-gh-bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "gh"), "#!/bin/sh\necho posted\n", { mode: 0o755 });
  const answer = (findings) => {
    fs.writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${argsFile}'\ncat > /dev/null\necho 'Verdict:'\necho '${JSON.stringify({ findings })}'\n`);
    fs.chmodSync(fake, 0o755);
  };
  const check = (body) => spawnSync("gh", ["issue", "comment", "1", "--body", body], {
    env: { ...process.env, PATH: `${path.join(root, "plugins/nvl/shims")}:${bin}:${process.env.PATH}`,
      PI_CODING_AGENT: "true", GH_PROSE_PI: fake, NVL_MODELS: JSON.stringify({ standard: "openai/gpt-6.2-sol" }) },
    encoding: "utf8",
  });
  answer([]);
  const clean = check("The parser now reads empty files. Tested on the fixtures in a temporary directory.");
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /posted/);
  const args = fs.readFileSync(argsFile, "utf8").split("\n");
  assert.ok(args.includes("-p") && args.includes("--no-extensions") && args.includes("--no-tools"));
  assert.equal(args[args.indexOf("--model") + 1], "openai/gpt-6.2-sol");
  assert.equal(args[args.indexOf("--thinking") + 1], "low");
  answer([{ habit: "W1", sentence: "It was done by us.", rewrite: "We did it." }]);
  const flagged = check("It was done by us in a different temporary directory.");
  assert.equal(flagged.status, 1);
  assert.doesNotMatch(flagged.stdout, /posted/);
  assert.match(flagged.stderr, /We did it/);
});

test("session_before_compact joins PreCompact instructions and streams through modelRegistry", async () => {
  const { emit } = fakePi();
  const r = await emit("session_before_compact", { reason: "manual", customInstructions: "Keep the branch", preparation: {} });
  assert.match(r.compaction.summary, /Keep the branch/);
  assert.match(r.compaction.summary, /Keep these in the summary, verbatim/);
  assert.match(r.compaction.summary, /streamed/);
});
