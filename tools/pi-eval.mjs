#!/usr/bin/env node
// Runs the nvl plugin's eval cases in pi, as `claude plugin eval` runs them in
// Claude Code. The cases are the same files (plugins/nvl/evals/<case>/prompt.md
// and graders/*.md), so a case is written once and run in both harnesses.
//
// Usage: node tools/pi-eval.mjs [options] [-- <pi args>]
//
//   --case <glob>         only the cases whose name matches
//   --tag <tag>           only the cases with this tag (repeatable)
//   --runs <n>            runs per case and arm (default: the case's runs, else 3)
//   --model <model>       the model of every run (default: the case's, else pi's)
//   --judge-model <model> the model of the llm graders (default: the light tier
//                         of models.yml for the run's provider, else the
//                         run's own model)
//   --ablation <mode>     with-without (default) also runs each case without
//                         the plugin; none runs it only with the plugin
//   --allow-tools <list>  comma-separated gated tools (Bash, Edit, Write) to
//                         grant to every case, as in Claude Code
//   --threshold <0..1>    exit 1 if a case scores below it (default: 1)
//   -j <n>                runs at once (default: 1)
//   --json <path>         where to write the result (default:
//                         plugins/nvl/evals/results/pi-<time>/aggregate-result.json)
//   --eval-dir <dir>      the cases (default: plugins/nvl/evals)
//
// Arguments after `--` go to every pi call, runs and judges alike, such as
// `-e <path>` for an extension that provides the model's provider.
//
// What each run gets, and how it maps Claude Code's terms to pi's:
// - A fresh empty workspace in $TMPDIR, holding an empty .claude/skill-config
//   so that the skills render with the defaults, as in Claude Code's runs;
// - No discovered extensions, skills, context files or prompt templates; with
//   the plugin, its extension and its skills;
// - The non-gated tools of the case's allowed_tools: Read, Grep, Glob and LS
//   as read, grep, find and ls. Bash, Edit and Write come only from
//   --allow-tools, which grants them to every case;
// - The case's max_turns and timeout_seconds, which the runner enforces by
//   stopping pi.
//
// The graders see pi's tool calls as Claude Code's. The file pi/tools.mjs
// gives the names and inputs of read, bash, edit and write, as the hooks see
// them; grep, find and ls keep pi's inputs. Pi loads a skill by reading its
// SKILL.md, so Skill grants read, and a read of skills/<name>/SKILL.md is a
// call of Skill with that name, not of Read.
//
// Graders: regex, tool_used, tool_order, file_exists and llm, with the
// targets last_message, trace, files and a file's contents. A grader of
// another type or target errs, and so does a judge that cannot run. A case
// with a case.yaml or without graders stops the whole run before it starts.
// Scores follow Claude Code's. A run scores the weighted share of its graders
// that pass. A run that errs scores 0, whatever its graders say: pi failed,
// stopped at max_turns or timeout_seconds, or a grader erred. A case scores
// the mean of its runs with the plugin. When both arms run, the runner
// reports but does not score the graders that only show whether the plugin
// fired (tool_used of Skill, arm: with-only).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { TOOLS } from "../plugins/nvl/pi/tools.mjs";
import { resolveTiers } from "../plugins/nvl/scripts/models.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const plugin = path.join(root, "plugins", "nvl");
const YAML = createRequire(path.join(plugin, "package.json"))("yaml");

// Options.
const argv = process.argv.slice(2);
const sep = argv.indexOf("--");
const piArgs = sep < 0 ? [] : argv.slice(sep + 1);
const opts = { tags: [], allow: [], ablation: "with-without", threshold: 1, j: 1,
  evalDir: path.join(plugin, "evals") };
for (let i = 0, a = sep < 0 ? argv : argv.slice(0, sep); i < a.length; i++) {
  const v = () => a[++i];
  switch (a[i]) {
    case "--case": opts.case = v(); break;
    case "--tag": opts.tags.push(v()); break;
    case "--runs": opts.runs = Number(v()); break;
    case "--model": opts.model = v(); break;
    case "--judge-model": opts.judge = v(); break;
    case "--ablation": opts.ablation = v(); break;
    case "--allow-tools": opts.allow.push(...v().split(",")); break;
    case "--threshold": opts.threshold = Number(v()); break;
    case "-j": opts.j = Math.max(1, Number(v())); break;
    case "--json": opts.json = path.resolve(v()); break;
    case "--eval-dir": opts.evalDir = path.resolve(v()); break;
    default: console.error(`Unknown option: ${a[i]}`); process.exit(1);
  }
}
if (!["with-without", "none"].includes(opts.ablation)) {
  console.error("--ablation is with-without or none"); process.exit(1);
}

// Cases.
function frontmatter(file) {
  const text = fs.readFileSync(file, "utf8");
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return m ? { meta: YAML.parse(m[1]) || {}, body: m[2].trim() } : { meta: {}, body: text.trim() };
}

function findCases(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || ["results", "mocks"].includes(e.name)) continue;
    const d = path.join(dir, e.name);
    if (fs.existsSync(path.join(d, "prompt.md")) || fs.existsSync(path.join(d, "case.yaml"))) out.push(loadCase(d));
    else out.push(...findCases(d));
  }
  return out;
}

function loadCase(dir) {
  const name = path.basename(dir);
  if (fs.existsSync(path.join(dir, "case.yaml"))) return { name, dir, error: "case.yaml is not supported by this runner" };
  const { meta, body } = frontmatter(path.join(dir, "prompt.md"));
  const gdir = path.join(dir, "graders");
  const graders = fs.existsSync(gdir) ? fs.readdirSync(gdir).filter((f) => f.endsWith(".md")).sort().map((f) => {
    const g = frontmatter(path.join(gdir, f));
    return { name: f.replace(/\.md$/, ""), ...g.meta, body: g.body };
  }) : [];
  if (!graders.length) return { name, dir, error: "the case has no graders" };
  return { ...meta, name: meta.name || name, dir, prompt: body, graders };
}

// Tools: Claude Code's names and pi's.
const TO_PI = { Read: "read", Grep: "grep", Glob: "find", LS: "ls", Bash: "bash", Edit: "edit", Write: "write", Skill: "read" };
const GATED = new Set(["Bash", "Edit", "Write"]);
const OTHER = { grep: "Grep", find: "Glob", ls: "LS" };

function piTools(c) {
  const names = new Set();
  for (const t of c.allowed_tools || []) if (TO_PI[t] && !GATED.has(t)) names.add(TO_PI[t]);
  for (const t of opts.allow) if (TO_PI[t]) names.add(TO_PI[t]);
  for (const t of c.disallowed_tools || []) if (TO_PI[t] && t !== "Skill") names.delete(TO_PI[t]);
  return [...names];
}

function claudeCall(call, cwd) {
  const args = call.arguments || {};
  const c = TOOLS[call.name]?.(args, cwd) || { name: OTHER[call.name] || call.name, input: args };
  const skill = c.name === "Read" && String(c.input.file_path).match(/skills\/([^/]+)\/SKILL\.md$/);
  return skill ? { tool: "Skill", input: { skill: skill[1] } } : { tool: c.name, input: c.input };
}

// Pi. The flag --no-session keeps pi from saving a session. If the model comes
// from pi-claude-bridge, Claude Code runs underneath and saves a transcript of
// its own, unless CLAUDE_CODE_SKIP_PROMPT_HISTORY is set.
function runPi(args, { cwd, env, timeout, maxTurns }) {
  return new Promise((resolve) => {
    const child = spawn("pi", args, { cwd, env: { ...env, CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1" }, stdio: ["ignore", "pipe", "pipe"] });
    const events = [];
    let buf = "", turns = 0, stopped = null, stderr = "";
    const stop = (why) => { if (!stopped) { stopped = why; child.kill("SIGTERM"); } };
    const timer = setTimeout(() => stop(`timed out after ${timeout}s`), timeout * 1000);
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let e; try { e = JSON.parse(line); } catch { continue; }
        events.push(e);
        if (e.type === "turn_start" && ++turns > maxTurns) stop(`reached max_turns (${maxTurns})`);
      }
    });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => {
      clearTimeout(timer);
      const error = stopped || (code ? `exit ${code}: ${stderr.trim().split("\n").pop()}` : null);
      resolve({ events, turns: Math.min(turns, maxTurns), error });
    });
  });
}

function summarize(events, cwd) {
  const messages = events.filter((e) => e.type === "message_end").map((e) => e.message);
  const assistant = messages.filter((m) => m.role === "assistant");
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, total: 0 };
  let costUsd = 0;
  for (const m of assistant) {
    const u = m.usage || {};
    for (const k of ["input", "output", "cacheRead", "cacheWrite", "reasoning"]) tokens[k] += u[k] || 0;
    tokens.total += u.totalTokens || 0;
    costUsd += u.cost?.total || 0;
  }
  const last = assistant.at(-1);
  const lastMessage = (last?.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  const calls = assistant.flatMap((m) => (m.content || []).filter((c) => c.type === "toolCall")).map((c) => claudeCall(c, cwd));
  return { messages, tokens, costUsd, lastMessage, calls, model: last?.model, provider: last?.provider };
}

function listFiles(dir, rel = "") {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    const p = path.join(rel, e.name);
    return e.isDirectory() ? listFiles(dir, p) : [p];
  });
}

// Graders.
function target(spec, run) {
  if (!spec || spec === "last_message") return run.lastMessage;
  if (spec === "trace") return run.messages.map((m) => JSON.stringify(m)).join("\n");
  if (spec === "files") return run.created.join("\n");
  if (spec.source === "file") {
    const p = path.join(run.workspace, spec.path);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
  }
  throw new Error(`target ${JSON.stringify(spec)} is not supported by this runner`);
}

function callMatches(call, want) {
  if (!want) throw new Error("tool_order needs both before and after");
  const w = typeof want === "string" ? { tool: want } : want;
  return call.tool === w.tool && (!w.input_match || new RegExp(w.input_match).test(JSON.stringify(call.input)));
}

// The judge uses the light tier for the run's provider, chosen among the
// models that pi lists, in the way the extension resolves a tier. If the
// provider has no light tier, the judge uses the run's own model.
const judges = new Map();
function judgeModel(run) {
  if (opts.judge) return opts.judge;
  if (!run.provider) throw new Error("the run reports no model to pick a judge by; pass --judge-model");
  if (!judges.has(run.provider)) judges.set(run.provider, new Promise((resolve) => {
    const child = spawn("pi", ["--list-models", ...piArgs], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.on("close", async () => {
      const ids = out.split("\n").map((l) => l.trim().split(/\s+/)).filter((c) => c[0] === run.provider).map((c) => c[1]);
      resolve((await resolveTiers(run.provider, ids)).light || `${run.provider}/${run.model}`);
    });
  }));
  return judges.get(run.provider);
}

async function judge(criteria, text, run) {
  const prompt = `You grade the output of an AI agent against criteria.\n\n<criteria>\n${criteria}\n</criteria>\n\n<output>\n${text}\n</output>\n\nThink briefly, then end with one line that holds only PASS or FAIL.`;
  const args = ["-p", "--mode", "json", "--no-session", "--no-extensions", "--no-skills", "--no-context-files",
    "--no-prompt-templates", "--no-tools", "--model", await judgeModel(run), ...piArgs, "--", prompt];
  const votes = await Promise.all([0, 1, 2].map(() => runPi(args, { cwd: run.workspace, env: process.env, timeout: 300, maxTurns: 2 })));
  const failed = votes.find((v) => v.error);
  if (failed) throw new Error(`judge failed: ${failed.error}`);
  let pass = 0, costUsd = 0;
  const reasons = [];
  for (const v of votes) {
    const s = summarize(v.events);
    costUsd += s.costUsd;
    const verdict = s.lastMessage.trim().split("\n").pop().replace(/[^A-Z]/g, "");
    if (verdict === "PASS") pass++;
    reasons.push(s.lastMessage.trim().split("\n").slice(-3).join(" "));
  }
  return { passed: pass >= 2, explanation: `${pass} of 3 votes PASS. ${reasons[0]}`.slice(0, 600), costUsd };
}

async function grade(g, run) {
  switch (g.type) {
    case "regex": {
      const text = target(g.target, run);
      const n = (text.match(new RegExp(g.pattern ?? g.body, `${g.flags || ""}g`)) || []).length;
      const match = g.match || "contains";
      if (match === "contains") return { passed: n > 0, explanation: `${n} matches` };
      if (match === "not_contains") return { passed: n === 0, explanation: `${n} matches` };
      const want = Number(String(match).replace(/^count:/, ""));
      return { passed: n === want, explanation: `${n} matches, expected ${want}` };
    }
    case "tool_used": {
      const n = run.calls.filter((c) => callMatches(c, { tool: g.tool, input_match: g.input_match })).length;
      const min = g.min ?? 1, max = g.max ?? Infinity;
      return { passed: n >= min && n <= max, explanation: `${g.tool} called ${n}x (expected ${min}..${max})` };
    }
    case "tool_order": {
      const a = run.calls.findIndex((c) => callMatches(c, g.before));
      const b = run.calls.findIndex((c) => callMatches(c, g.after));
      return { passed: a >= 0 && b >= 0 && a < b, explanation: `before at ${a}, after at ${b}` };
    }
    case "file_exists": {
      const n = run.created.filter((f) => path.matchesGlob(f, g.path)).length;
      const want = g.exists ?? true;
      return { passed: want ? n > 0 : n === 0, explanation: `${n} created files match ${g.path}` };
    }
    case "llm": {
      let text = target(g.focus, run);
      if (g.focus === "trace") {
        const lines = text.split("\n");
        if (lines.length > 24) text = [...lines.slice(0, 12), "…", ...lines.slice(-12)].join("\n");
      }
      return judge(g.criteria || g.body, text, run);
    }
    default:
      throw new Error(`grader type ${g.type} is not supported by this runner`);
  }
}

async function runCase(c, arm) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-eval-"));
  fs.mkdirSync(path.join(workspace, ".claude", "skill-config"), { recursive: true });
  const before = new Set(listFiles(workspace));
  const tools = piTools(c);
  const args = ["-p", "--mode", "json", "--no-session", "--no-extensions", "--no-skills", "--no-context-files",
    "--no-prompt-templates", "--no-themes"];
  args.push(...(tools.length ? ["--tools", tools.join(",")] : ["--no-tools"]));
  if (arm === "with") args.push("-e", path.join(plugin, "pi", "extension.js"), "--skill", path.join(plugin, "skills"));
  const model = opts.model || c.model;
  if (model) args.push("--model", model);
  if (c.append_system_prompt) args.push("--append-system-prompt", c.append_system_prompt);
  args.push(...piArgs, "--", c.prompt);
  const env = { ...process.env, ...(c.env || {}), TMPDIR: workspace,
    CLAUDE_SKILLS_USER_CONFIG: path.join(workspace, ".no-user-config.yml") };

  const started = Date.now();
  const p = await runPi(args, { cwd: workspace, env, timeout: c.timeout_seconds ?? 300, maxTurns: c.max_turns ?? 10 });
  const durationSeconds = (Date.now() - started) / 1000;
  const s = summarize(p.events, workspace);
  const run = { ...s, workspace, created: listFiles(workspace).filter((f) => !before.has(f)) };

  const both = opts.ablation === "with-without";
  const indicator = (g) => both && g.arm !== "both" && (g.arm === "with-only" || (g.type === "tool_used" && g.tool === "Skill"));
  const allIndicators = c.graders.every(indicator);
  const graders = [];
  let judgeCostUsd = 0, error = p.error;
  for (const g of c.graders) {
    let r;
    try {
      r = await grade(g, run);
    } catch (e) {
      // The runner's own refusals carry their reason; anything else is a bug
      // in the runner, so its stack goes to stderr.
      if (!/not supported|needs both|judge failed|pass --judge-model/.test(e.message)) console.error(`${c.name} [${arm}] ${g.name}:`, e);
      r = { passed: false, explanation: `grader erred: ${e.message}` };
      error ||= `grader ${g.name} erred: ${e.message}`;
    }
    judgeCostUsd += r.costUsd || 0;
    const withOnly = indicator(g) && !allIndicators;
    graders.push({ name: g.name, type: g.type, passed: r.passed, weight: g.weight ?? 1, withOnly, scored: !withOnly,
      explanation: r.explanation });
  }
  const scored = graders.filter((g) => g.scored);
  const total = scored.reduce((a, g) => a + g.weight, 0);
  const score = total ? scored.reduce((a, g) => a + (g.passed ? g.weight : 0), 0) / total : 0;
  fs.rmSync(workspace, { recursive: true, force: true });
  return { arm, score: error ? 0 : score, passed: !error && score === 1, error, model: s.model,
    turns: p.turns, durationSeconds, tokens: s.tokens, costUsd: s.costUsd, judgeCostUsd, graders };
}

async function pool(jobs, n) {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}

// Main.
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sd = (xs) => {
  const m = mean(xs);
  return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : 0;
};

let cases = findCases(opts.evalDir);
if (opts.case) cases = cases.filter((c) => path.matchesGlob(c.name, opts.case));
if (opts.tags.length) cases = cases.filter((c) => (c.tags || []).some((t) => opts.tags.includes(t)));
if (!cases.length) { console.error("No case matches."); process.exit(1); }
const bad = cases.filter((c) => c.error);
for (const c of bad) console.error(`${c.name}: ${c.error}`);
if (bad.length) process.exit(1);

const arms = opts.ablation === "with-without" ? ["with", "without"] : ["with"];
const jobs = [];
for (const c of cases) {
  const n = opts.runs ?? c.runs ?? 3;
  for (const arm of arms) for (let i = 0; i < n; i++) jobs.push({ c, arm });
}
const started = Date.now();
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
console.error(`Running ${plural(cases.length, "case")}, ${plural(jobs.length, "run")} in pi.`);
const results = await pool(jobs.map((j) => async () => {
  const r = await runCase(j.c, j.arm);
  console.error(`${j.c.name} [${j.arm}] score ${r.score.toFixed(2)}, ${r.durationSeconds.toFixed(0)} s, ${r.tokens.total} tokens${r.error ? `, ${r.error}` : ""}`);
  return { case: j.c.name, ...r };
}), opts.j);

const out = { harness: "pi", startedAt: new Date(started).toISOString(), durationSeconds: (Date.now() - started) / 1000,
  suite: { root: plugin, ablation: opts.ablation, caseFilter: opts.case || null, threshold: opts.threshold },
  cases: [] };
for (const c of cases) {
  const of = (arm) => results.filter((r) => r.case === c.name && r.arm === arm).map(({ case: _, arm: __, ...r }) => r);
  const w = of("with"), wo = of("without");
  const agg = (runs) => runs.length ? {
    score: mean(runs.map((r) => r.score)), scoreSd: sd(runs.map((r) => r.score)),
    durationSeconds: mean(runs.map((r) => r.durationSeconds)), tokens: mean(runs.map((r) => r.tokens.total)),
    costUsd: mean(runs.map((r) => r.costUsd)), errors: runs.filter((r) => r.error).length,
  } : null;
  const aw = agg(w), awo = agg(wo);
  out.cases.push({ name: c.name, aggregates: { ...aw, delta: awo ? aw.score - awo.score : undefined, without: awo },
    arms: { with: w, ...(wo.length ? { without: wo } : {}) } });
}
out.aggregates = { casesTotal: out.cases.length, casesPassed: out.cases.filter((c) => c.aggregates.score >= opts.threshold).length,
  overallScore: mean(out.cases.map((c) => c.aggregates.score)) };
out.costUsd = results.reduce((a, r) => a + r.costUsd + r.judgeCostUsd, 0);

const file = opts.json || path.join(opts.evalDir, "results", `pi-${out.startedAt.replace(/[:.]/g, "-")}`, "aggregate-result.json");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 2));

const f = (x, d = 2) => (x == null ? "-" : x.toFixed(d));
console.log(["case", "score", "sd", "without", "delta", "seconds", "tokens", "errors"].join("\t"));
for (const c of out.cases) {
  const a = c.aggregates;
  console.log([c.name, f(a.score), f(a.scoreSd), f(a.without?.score), f(a.delta), f(a.durationSeconds, 0), f(a.tokens, 0), a.errors + (a.without?.errors || 0)].join("\t"));
}
console.log(`Wrote ${file}`);
process.exit(out.aggregates.casesPassed === out.aggregates.casesTotal ? 0 : 1);
