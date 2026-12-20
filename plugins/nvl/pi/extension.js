// The nvl plugin in pi. The Claude Code plugin is the source. This extension
// reads the plugin's hooks/hooks.json and runs the same commands on pi's
// events, with the JSON that Claude Code would pass them. It also treats the
// plugin's skills as Claude Code does. Neither the hooks' logic nor the
// skills exist twice.
//
//   Claude Code             pi
//   SessionStart            session_start (startup, resume, fork, reload as
//                           startup; new as clear) and session_compact
//                           (compact); the text goes into the system prompt
//                           at before_agent_start, so it outlasts compaction
//   PreToolUse              tool_call: a deny, or exit code 2, blocks the
//                           call; an ask asks the user, or blocks without a UI
//   PostToolUse             tool_result: additionalContext is added to the
//                           tool's result, as is a PreToolUse hook's
//   PreCompact              session_before_compact: its output joins the
//                           summary's instructions
//   CLAUDE_ENV_FILE         a file per session. SessionStart hooks may
//                           write shell lines to it. The extension reads the
//                           file once the hooks have run. Each bash call runs
//                           those lines first, after the PreToolUse hooks
//                           have let the call through
//   skill loading           input (/skill:<name> args) and tool_result (a
//                           read of a SKILL.md): ${CLAUDE_SKILL_DIR} and the
//                           arguments are substituted, and each !`command`
//                           runs and is replaced by its output
//
// Every command also gets two variables. PI_CODING_AGENT=true makes the
// renderer pick the pi harness. NVL_MODELS holds the model of each tier
// for the subagents, which run on another provider than the session's if
// the user has one (see subagentModels in ../scripts/models.mjs).
//
// Under pi-claude-bridge's provider, a Claude Code process answers the
// model's calls, and the plugin's own SessionStart hooks in that process
// inject the same rules, if Claude Code's user settings enable the plugin.
// So in that case the extension leaves the rules out of its system-prompt
// section while the session's model comes from the bridge. The hooks still
// run, for their other effects, such as the gh stand-in's line in CLAUDE_ENV_FILE. The
// bridge's process gets pi's tools under mcp__ names. Its tool hooks'
// matchers do not name these tools, and pi compacts by itself. So the
// other hooks run only in this extension.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compact } from "@earendil-works/pi-coding-agent";
import { loadUserConfig, pluginRoot, subagentModels } from "../scripts/models.mjs";
import { TOOLS } from "./tools.mjs";

const SKILLS_DIR = path.join(pluginRoot, "skills");
// The provider id of pi-claude-bridge.
const BRIDGE_PROVIDER = "claude-bridge";

// Whether Claude Code's user settings enable this plugin, from any
// marketplace. The bridge's Claude Code process reads only the user's
// settings, so only then do its hooks inject the rules.
function claudeLoadsPlugin() {
  try {
    const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
    const name = JSON.parse(fs.readFileSync(path.join(pluginRoot, ".claude-plugin", "plugin.json"), "utf8")).name;
    const enabled = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")).enabledPlugins || {};
    return Object.entries(enabled).some(([key, on]) => on === true && key.startsWith(`${name}@`));
  } catch { return false; }
}

function loadHooks() {
  try { return JSON.parse(fs.readFileSync(path.join(pluginRoot, "hooks", "hooks.json"), "utf8")).hooks || {}; }
  catch { return {}; }
}

// A matcher is a regular expression on the tool's name, or on the source or
// trigger of a session event; an empty one or * matches all.
const matches = (matcher, value) => {
  if (!matcher || matcher === "*") return true;
  try { return new RegExp(`^(?:${matcher})$`).test(value); } catch { return false; }
};

const textOf = (content) => (content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");

function parseJson(s) {
  const t = s.trim();
  if (!t.startsWith("{")) return null;
  try { return JSON.parse(t); } catch { return null; }
}

// What a hook's run means, as Claude Code reads it: exit code 2 blocks with
// stderr as the reason; JSON carries a decision, a reason and context for
// the model; any other stdout is plain text.
export function outcome(r) {
  if (r.code === 2) return { context: [], deny: r.stderr.trim() || "A hook of the nvl plugin blocked this call.", ask: null, text: "" };
  const j = parseJson(r.stdout);
  if (!j) return { context: [], deny: null, ask: null, text: r.code === 0 ? r.stdout.trim() : "" };
  const h = j.hookSpecificOutput || {};
  const decision = h.permissionDecision || (j.decision === "block" ? "deny" : null);
  const reason = h.permissionDecisionReason || j.reason || "";
  return {
    context: h.additionalContext ? [h.additionalContext] : [],
    deny: decision === "deny" ? reason || "A hook of the nvl plugin blocked this call." : null,
    ask: decision === "ask" ? reason : null,
    text: "",
  };
}

// Processes a skill's text as Claude Code does. It drops the frontmatter and
// replaces each !`command` with the command's output. In the rest, it
// substitutes ${CLAUDE_SKILL_DIR} and the arguments ($ARGUMENTS,
// $ARGUMENTS[n], $n). The
// output of a command is not scanned again, and the arguments never reach a
// command. Arguments that no placeholder takes are appended.
export async function expandSkill(file, args, runCommand) {
  const dir = path.dirname(file);
  const body = fs.readFileSync(file, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
  const argv = [...args.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  let used = false;
  const substitute = (s) => s.replace(/\$\{CLAUDE_SKILL_DIR\}/g, dir)
    .replace(/\$ARGUMENTS\[(\d+)\]|\$ARGUMENTS|\$(\d+)/g, (m, i, j) => {
      used = true;
      return m === "$ARGUMENTS" ? args : argv[Number(i ?? j)] ?? "";
    });
  const out = [];
  let last = 0;
  for (const m of body.matchAll(/!`([^`\n]+)`/g)) {
    out.push(substitute(body.slice(last, m.index)));
    const cmd = m[1].replace(/\$\{CLAUDE_SKILL_DIR\}/g, dir);
    const r = await runCommand(cmd, { CLAUDE_SKILL_DIR: dir });
    out.push(r.code === 0 ? r.stdout.replace(/\n+$/, "") : `(the command failed: ${cmd}${r.stderr.trim() ? `: ${r.stderr.trim()}` : ""})`);
    last = m.index + m[0].length;
  }
  out.push(substitute(body.slice(last)));
  let text = out.join("").trim();
  if (args && !used) text += `\n\nARGUMENTS: ${args}`;
  return text;
}

// The skill's SKILL.md if file is one of the plugin's, else "".
function ownSkill(file) {
  if (path.basename(file) !== "SKILL.md") return "";
  try {
    const real = fs.realpathSync(file);
    return path.dirname(path.dirname(real)) === fs.realpathSync(SKILLS_DIR) ? real : "";
  } catch { return ""; }
}

export default function nvl(pi) {
  pi.registerTool({
    name: "set_session_title",
    label: "Set session title",
    description: "Set the current pi session's display title.",
    parameters: {
      type: "object",
      properties: { title: { type: "string", minLength: 1 } },
      required: ["title"],
      additionalProperties: false,
    },
    async execute(_toolCallId, { title }) {
      const name = title.trim();
      if (!name) throw new Error("The session title must not be blank.");
      pi.setSessionName(name);
      return { content: [{ type: "text", text: "Session title set." }], details: undefined };
    },
  });

  const hooks = loadHooks();
  const state = { context: "", models: {}, notes: new Map(), env: "" };

  const commands = (event, value) => (hooks[event] || [])
    .filter((m) => matches(m.matcher, value))
    .flatMap((m) => (m.hooks || []).filter((h) => h.type === "command"));

  function run(command, input, ctx, { timeout = 60, env = {} } = {}) {
    return new Promise((resolve) => {
      let stdout = "", stderr = "", done = false;
      const finish = (code) => { if (!done) { done = true; clearTimeout(timer); resolve({ code, stdout, stderr }); } };
      let child;
      try {
        child = spawn("bash", ["-c", command], {
          cwd: ctx.cwd,
          env: { ...process.env, CLAUDE_PLUGIN_ROOT: pluginRoot, CLAUDE_PROJECT_DIR: ctx.cwd,
            PI_CODING_AGENT: "true", NVL_MODELS: JSON.stringify(state.models), ...env },
        });
      } catch (e) { resolve({ code: -1, stdout: "", stderr: String(e) }); return; }
      const timer = setTimeout(() => { child.kill("SIGTERM"); finish(-1); }, timeout * 1000);
      child.stdout.on("data", (d) => { stdout += d; });
      child.stderr.on("data", (d) => { stderr += d; });
      child.on("error", (e) => { stderr += String(e); finish(-1); });
      child.on("close", (code) => finish(code ?? -1));
      child.stdin.on("error", () => {});
      child.stdin.end(input === null ? "" : JSON.stringify(input));
    });
  }

  const base = (ctx, event) => ({
    session_id: ctx.sessionManager.getSessionId(),
    transcript_path: ctx.sessionManager.getSessionFile?.() ?? "",
    cwd: ctx.cwd,
    hook_event_name: event,
  });
  const runHook = (h, input, ctx, env = {}) => run(h.command, input, ctx, { timeout: h.timeout || 60, env });
  const runSkillCommand = (ctx) => (cmd, env) => run(cmd, null, ctx, { env });

  async function resolveModels(ctx) {
    const provider = ctx.model?.provider;
    if (!provider) { state.models = {}; return; }
    const signedIn = (p) => Boolean(ctx.modelRegistry.isUsingOAuth?.({ provider: p }));
    state.models = await subagentModels(provider, ctx.modelRegistry.getAvailable(),
      { signedIn, user: await loadUserConfig() });
  }

  // Runs Claude Code's SessionStart hooks for source. Their output becomes
  // the system-prompt section that before_agent_start sets on every run.
  async function sessionStart(source, ctx) {
    await resolveModels(ctx);
    const dir = path.join(os.tmpdir(), "nvl-pi-env");
    fs.mkdirSync(dir, { recursive: true });
    const envFile = path.join(dir, `${ctx.sessionManager.getSessionId()}.sh`);
    fs.writeFileSync(envFile, "");
    const texts = [];
    for (const h of commands("SessionStart", source)) {
      const o = outcome(await runHook(h, { ...base(ctx, "SessionStart"), source }, ctx, { CLAUDE_ENV_FILE: envFile }));
      texts.push(...o.context, ...(o.text ? [o.text] : []));
    }
    state.context = texts.join("\n\n---\n\n");
    state.env = fs.readFileSync(envFile, "utf8").trim();
    fs.rmSync(envFile);
  }

  // Pi rebuilds the system prompt from the extensions on every start, so a
  // resumed or forked session needs the rules again. Claude Code still has
  // them in the conversation.
  pi.on("session_start", (event, ctx) => sessionStart(event.reason === "new" ? "clear" : "startup", ctx));
  pi.on("session_compact", (_event, ctx) => sessionStart("compact", ctx));
  pi.on("model_select", (_event, ctx) => resolveModels(ctx));

  // The extension reads the model at the start of each run. After the user
  // switches the model, the next run uses the new one.
  pi.on("before_agent_start", (event, ctx) => {
    const sections = event.systemPromptOptions.sections;
    if (ctx?.model?.provider === BRIDGE_PROVIDER && claudeLoadsPlugin()) delete sections["nvl-plugin"];
    else if (state.context) sections["nvl-plugin"] = state.context;
  });

  pi.on("input", async (event, ctx) => {
    const m = event.text.match(/^\/skill:([\w-]+)(?:\s+([\s\S]*))?$/);
    if (!m) return { action: "continue" };
    const file = ownSkill(path.join(SKILLS_DIR, m[1], "SKILL.md"));
    if (!file) return { action: "continue" };
    const text = await expandSkill(file, (m[2] || "").trim(), runSkillCommand(ctx));
    return { action: "transform", text: `<skill name="${m[1]}" location="${file}">\nReferences are relative to ${path.dirname(file)}.\n\n${text}\n</skill>` };
  });

  pi.on("tool_call", async (event, ctx) => {
    const tool = TOOLS[event.toolName];
    if (!tool) return;
    const { name, input } = tool(event.input || {}, ctx.cwd);
    const notes = [];
    for (const h of commands("PreToolUse", name)) {
      const o = outcome(await runHook(h, { ...base(ctx, "PreToolUse"), tool_name: name, tool_input: input, tool_use_id: event.toolCallId }, ctx));
      notes.push(...o.context);
      if (o.deny) return { block: true, reason: o.deny };
      if (o.ask !== null) {
        const ok = ctx.hasUI && await ctx.ui.confirm("The nvl plugin asks before this call", o.ask || `${name}: ${input.command || input.file_path}`);
        if (!ok) return { block: true, reason: o.ask || "A hook of the nvl plugin asks for the user's approval, which this call did not get." };
      }
    }
    if (notes.length) state.notes.set(event.toolCallId, notes);
    if (name === "Bash" && state.env) event.input.command = `${state.env}\n${event.input.command}`;
  });

  pi.on("tool_result", async (event, ctx) => {
    const tool = TOOLS[event.toolName];
    if (!tool) return;
    const { name, input } = tool(event.input || {}, ctx.cwd);
    let content = event.content || [];
    let changed = false;
    const skill = name === "Read" && !event.isError ? ownSkill(input.file_path) : "";
    if (skill) { content = [{ type: "text", text: await expandSkill(skill, "", runSkillCommand(ctx)) }]; changed = true; }
    const notes = state.notes.get(event.toolCallId) || [];
    state.notes.delete(event.toolCallId);
    for (const h of commands("PostToolUse", name)) {
      const o = outcome(await runHook(h, { ...base(ctx, "PostToolUse"), tool_name: name, tool_input: input,
        tool_response: textOf(event.content), tool_use_id: event.toolCallId }, ctx));
      notes.push(...o.context, ...(o.deny ? [o.deny] : []));
    }
    if (notes.length) { content = [...content, { type: "text", text: notes.join("\n\n") }]; changed = true; }
    if (changed) return { content };
  });

  // An extension cannot add instructions to pi's summary; it can only
  // replace the summary. So when a PreCompact hook prints instructions,
  // build the summary with pi's own compact() and those instructions. If
  // that fails, pi builds its summary as usual. The import of compact() at
  // the top must stay static: pi does not resolve its own package for a
  // dynamic import here.
  pi.on("session_before_compact", async (event, ctx) => {
    const trigger = event.reason === "manual" ? "manual" : "auto";
    const texts = [];
    for (const h of commands("PreCompact", trigger)) {
      const o = outcome(await runHook(h, { ...base(ctx, "PreCompact"), trigger, custom_instructions: event.customInstructions || "" }, ctx));
      if (o.text) texts.push(o.text);
    }
    if (!texts.length || !ctx.model) return;
    try {
      const instructions = [event.customInstructions, ...texts].filter(Boolean).join("\n\n");
      const stream = (m, c, o) => ctx.modelRegistry.streamSimple(m, c, o);
      return { compaction: await compact(event.preparation, ctx.model, undefined, undefined, instructions, event.signal, ctx.thinkingLevel, stream) };
    } catch {
      return;
    }
  });
}
