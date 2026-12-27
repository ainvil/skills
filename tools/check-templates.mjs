#!/usr/bin/env node
// Renders every templated skill (plugins/*/skills/*/template.md.njk) with the
// defaults, with a profile for each language layer and one with a language
// per repo, in each harness, in
// each frontend that has a layer and without a frontend, and with each project's settings, and fails on what would go wrong
// in a session: an override that is not applied, an unknown block, a leftover
// template tag, a rendered skill at or above the size limit, a renderer that
// does not run. It prints each skill's size in characters, its SKILL.md and
// its rendered text together as the renderer counts them, and the margin
// below the limit, so that a change that grows a skill shows it. It renders
// each skill's references/*.njk the same way, as the skill's steps do. It renders each plugin's rules (plugins/*/rules/) the same way, as
// its hooks do (SessionStart for the rules without paths, PostToolUse for
// those with paths, on a file each glob matches, PreToolUse for those with
// commands, on a probe command each), and each project's own
// rules (rules/ in its settings) as the nvl plugin's hooks do with
// --project, and fails on a part at or
// above the hook's cap, more parts than hooks.json has entries, a leftover
// tag or a profile problem. It also fails on a call to agent() in a skill's
// script that does not name a tier of models.yml.
// With --out, it also writes every skill, with its templates rendered, to
// <dir>/<variant>/<plugin>/<skill>/, which tools/validate-skills.sh reads.
// Usage: node tools/check-templates.mjs [--out <dir>] [<skill-config dir>...]
// e.g. node tools/check-templates.mjs ~/src/*/.claude/skill-config
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
// Bash commands that each rule with `commands:` should match, as a session
// runs them; a new command rule needs a probe here.
const commandProbes = [
  "gh issue create --title t --body-file b.md",
  "gh pr checks 1 --watch --fail-fast",
  "/plugin/scripts/wait-checks.sh o/r 1 0123",
  "git commit -m message",
  "cd ~/projects/.tasks/1-x/worktrees/repo",
  "python3 -m http.server 0",
];
const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const outDir = outAt < 0 ? "" : args.splice(outAt, 2)[1];
if (outAt >= 0 && (!outDir || (fs.existsSync(outDir) && fs.readdirSync(outDir).length))) {
  console.error("--out needs a directory that is empty or does not exist yet");
  process.exit(2);
}
const settings = args.map((d) => path.resolve(d));
// The variants besides each project's settings: the defaults in each harness
// and frontend (for pi, with the environment that its extension gives the renderer),
// and one profile per language layer, with a user config that names a
// stage command, so that every layer renders at least once. The languages
// variants name a language per repo: the first renders at the workspace root,
// where the skills hold the text of each, and the others inside a repo. The workspace
// variant sets $WORK_WORKSPACE, and the check fails if a rendered text still
// names the default root, ~/projects.
const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "check-templates-")));
const userConfig = path.join(tmpRoot, "user.yml");
fs.writeFileSync(userConfig, "stage_command: ~/bin/session-stage\n");
const langs = fs.readdirSync(path.join(root, "plugins")).flatMap((p) => {
  const d = path.join(root, "plugins", p, "layers", "lang");
  return fs.existsSync(d) ? fs.readdirSync(d).filter((l) => l !== "other") : [];
});
const variants = [
  { name: "defaults", entry: "" },
  { name: "desktop", entry: "claude-desktop" },
  { name: "pi", entry: "", pi: true },
  { name: "pi-herdr", entry: "", pi: true, herdr: true },
  ...[...new Set(langs)].map((l) => ({ name: `lang-${l}`, entry: "", profile: `language: ${l}\n`, user: userConfig })),
  ...["", "models", "api"].map((repo) => ({ name: repo ? `languages-${repo}` : "languages", entry: "claude-desktop", profile: "language:\n  models: r\n  api: go\n", repo })),
  { name: "workspace", entry: "", profile: "language: r\n", workspace: "/srv/code" },
  ...settings.map((dir, i) => ({ name: `project-${i + 1}-${dir.split(path.sep).filter((c) => !["", "skill-config", ".claude", "claude", "files"].includes(c)).pop()}`, entry: "", dir })),
];
const allSkills = fs.readdirSync(path.join(root, "plugins")).flatMap((p) => {
  const sk = path.join(root, "plugins", p, "skills");
  return fs.existsSync(sk) ? fs.readdirSync(sk).map((s) => path.join(sk, s)) : [];
});
const skills = allSkills.filter((d) => fs.existsSync(path.join(d, "template.md.njk")));
// Where --out puts a skill of a variant.
const outSkill = (variant, sk) => path.join(outDir, variant, path.basename(path.resolve(sk, "..", "..")), path.basename(sk));
// The line of a SKILL.md that the rendered template replaces.
const injection = /^!`"\$\{CLAUDE_SKILL_DIR\}\/\.\.\/\.\.\/scripts\/render-skill\.sh" "\$\{CLAUDE_SKILL_DIR\}"`$/m;

const references = (sk) => {
  const d = path.join(sk, "references");
  return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".njk")).map((f) => `references/${f}`) : [];
};

const rulePlugins = fs.readdirSync(path.join(root, "plugins")).filter((p) => fs.existsSync(path.join(root, "plugins", p, "rules")));

// These are the notes that render.mjs prints when it cannot render. The check
// matches how each note starts, because a skill's prose may use the same words.
const renderError = /^> The (renderer's dependency \(|renderer failed \(|template failed to render \(|reference \S+ failed to render \(|skill "[^"]+" has no reference )/m;
const defaultRoot = /(?<!WORK_WORKSPACE:-)(~|\$HOME)\/projects\b/;
let failed = 0;
// The plain Markdown files are not rendered, so their shell commands read the
// variable, as ${WORK_WORKSPACE:-$HOME/projects}.
for (const f of fs.readdirSync(path.join(root, "plugins"), { recursive: true })) {
  if (!f.endsWith(".md") || f.split(path.sep).includes("node_modules")) continue;
  if (!defaultRoot.test(fs.readFileSync(path.join(root, "plugins", f), "utf8"))) continue;
  console.log(`FAIL ${f} names ~/projects, not the workspace root`);
  failed++;
}
const tmp = tmpRoot;
for (const { name: variant, entry, profile, user, dir, pi, herdr, workspace, repo } of variants) {
  const project = path.join(tmp, variant);
  const cwd = path.join(project, repo || "");
  if (repo) fs.mkdirSync(path.join(cwd, ".git"), { recursive: true });
  fs.mkdirSync(path.join(project, ".claude"), { recursive: true });
  if (dir && !fs.existsSync(path.join(project, ".claude", "skill-config"))) fs.symlinkSync(dir, path.join(project, ".claude", "skill-config"));
  if (profile) { fs.mkdirSync(path.join(project, ".claude", "skill-config"), { recursive: true }); fs.writeFileSync(path.join(project, ".claude", "skill-config", "project.yml"), profile); }
  const env = { ...process.env, CLAUDE_SKILLS_CEILING_DIR: tmpRoot, CLAUDE_CODE_ENTRYPOINT: entry, WORK_WORKSPACE: workspace || "", CLAUDE_SKILLS_USER_CONFIG: user || path.join(tmp, "no-user.yml"),
    HC_TERMINAL_SOCKET: herdr ? path.join(tmp, "herdr.sock") : "",
    ...(pi ? { PI_CODING_AGENT: "true", NVL_MODELS: JSON.stringify({ light: "openai/gpt-6.1-terra", standard: "openai/gpt-6.2-sol", strong: "openai/gpt-6.2-astra" }) } : { PI_CODING_AGENT: "" }) };
  // The templates stay out of the copy: their rendered text goes in below.
  if (outDir) for (const sk of allSkills) fs.cpSync(sk, outSkill(variant, sk), { recursive: true, filter: (f) => !f.endsWith(".njk") });
  for (const [sk, ref] of skills.flatMap((sk) => [[sk, ""], ...references(sk).map((r) => [sk, r])])) {
    const name = ref ? `${path.basename(sk)}/${path.basename(ref, ".md.njk")}` : path.basename(sk);
    const problems = [];
    // The check runs the renderer itself, which writes the size to stderr.
    // The install check runs each injection through render-skill.sh.
    const run = spawnSync("node", [path.join(sk, "..", "..", "scripts", "render.mjs"), sk, ...(ref ? [ref] : [])], { cwd, env, encoding: "utf8" });
    const out = run.error || run.status !== 0 ? `RENDER FAILED: ${run.error ? run.error.message : run.stderr}` : run.stdout;
    if (outDir && ref) fs.writeFileSync(path.join(outSkill(variant, sk), ref.replace(/\.njk$/, "")), out);
    if (outDir && !ref) {
      const file = path.join(outSkill(variant, sk), "SKILL.md");
      const text = fs.readFileSync(file, "utf8");
      if (!injection.test(text)) problems.push("SKILL.md has no line that renders the template");
      fs.writeFileSync(file, text.replace(injection, () => out));
    }
    const size = (run.stderr || "").match(/^size: (\d+) of (\d+)$/m);
    if (!size && !out.startsWith("RENDER FAILED")) problems.push("the renderer reported no size");
    if (pi && name === "fix" && (!/^## Session title$/m.test(out)
      || !out.includes("starting with `Fix <repo>#<issue>: [1/8] exploring`") || !out.includes("the tool `set_session_title`"))) {
      problems.push("missing pi title tool or initial stage");
    }
    if (out.startsWith("RENDER FAILED") || renderError.test(out)) problems.push("renderer did not run");
    if (workspace && defaultRoot.test(out)) problems.push("names ~/projects, not the workspace root");
    if (/^> The project's settings, .* were not applied: /m.test(out)) problems.push(out.split("\n")[0].slice(0, 200));
    if (/^> \*\*ERROR/m.test(out)) problems.push("above the size limit");
    const profileNote = out.match(/^> The project profile, .*has problems.*\n((?:> - .*\n)+)/);
    if (profileNote) problems.push("profile: " + profileNote[1].replace(/^> - /gm, "").trim().split("\n").join("; "));
    if (/\{%|%\}|\{\{|\}\}/.test(out.split("\n").slice(1).join("\n"))) problems.push("leftover template tags");
    const hasOverride = dir && fs.existsSync(path.join(dir, `${name}.njk`));
    if (hasOverride && !out.replace(/^> The project profile[\s\S]*?\n\n/, "").startsWith("(rendered with ")) problems.push("override exists but was not used");
    const [chars, limit] = size ? [Number(size[1]), Number(size[2])] : [out.length, NaN];
    const label = `${variant}/${name}`.padEnd(28);
    console.log(`${problems.length ? "FAIL" : "ok  "} ${label} ${String(chars).padStart(6)} chars, ${String(limit - chars).padStart(6)} below ${limit}${!ref && hasOverride ? "  (override)" : ""}${problems.length ? "  " + problems.join("; ") : ""}`);
    if (problems.length) failed++;
  }
  // Each plugin's rules, and the project's (rules/ in its settings), which
  // the nvl plugin loads with --project.
  const sources = rulePlugins.map((plugin) => ({ plugin, flags: [], rulesDir: path.join(root, "plugins", plugin, "rules"), name: plugin }))
    .concat(dir && fs.existsSync(path.join(dir, "rules")) ? [{ plugin: "nvl", flags: ["--project"], rulesDir: path.join(dir, "rules"), name: "project" }] : []);
  for (const { plugin, flags, rulesDir, name } of sources) {
    const project = flags.length > 0;
    const render = path.join(root, "plugins", plugin, "scripts", "render.mjs");
    const run = (n) => { try { return execFileSync("node", [render, "--rules", String(n), ...flags], { cwd, env, encoding: "utf8" }); } catch (e) { return `ERROR: ${e.message}`; } };
    const summary = run(0);
    const problems = [];
    if (/ERROR/.test(summary)) problems.push(summary.trim().slice(0, 200));
    if (/profile problems/.test(summary)) problems.push(summary.split("\n").pop());
    // The session-titles rule renders only when the session can set its title.
    const titles = entry === "claude-desktop" || Boolean(pi) || Boolean(user);
    if (plugin === "nvl" && !project && /\bsession-titles\b/.test(summary) !== titles) problems.push(`session-titles rule ${titles ? "missing" : "present without a way to set the title"}`);
    // The sessions rule renders only in a frontend that can reach other sessions.
    if (plugin === "nvl" && !project && /\bsessions\b/.test(summary) !== Boolean(herdr)) problems.push(`sessions rule ${herdr ? "missing" : "present without a way to reach other sessions"}`);
    const parts = summary.split("\n").filter((l) => /^part \d+:/.test(l));
    const pathParts = summary.split("\n").filter((l) => /^path part \d+:/.test(l));
    const hooks = JSON.parse(fs.readFileSync(path.join(root, "plugins", plugin, "hooks", "hooks.json"), "utf8")).hooks;
    const commands = (events) => events.flatMap((e) => (hooks[e] || []).flatMap((m) => m.hooks)).map((h) => h.command)
      .filter((c) => /--project\b/.test(c) === project);
    const missing = (n, events, flag) => Array.from({ length: n }, (_, i) => i + 1)
      .filter((i) => !commands(events).some((c) => new RegExp(`${flag} ${i}\\b`).test(c)));
    const noPart = missing(parts.length, ["SessionStart"], "--rules");
    const noPathPart = missing(pathParts.length, ["PostToolUse"], "--path-rules");
    if (noPart.length) problems.push(`no SessionStart entry for part ${noPart.join(", ")}`);
    if (noPathPart.length) problems.push(`no PostToolUse entry for path part ${noPathPart.join(", ")}`);
    if (pathParts.length && !commands(["SessionStart"]).some((c) => /--path-rules-reset/.test(c))) problems.push("path rules, but no SessionStart --path-rules-reset");
    let chars = 0;
    for (let n = 1; n <= parts.length; n++) {
      let text = "";
      try { text = JSON.parse(run(n)).hookSpecificOutput.additionalContext; } catch { problems.push(`part ${n} is not hook JSON`); continue; }
      chars += text.length;
      if (text.length >= 10000) problems.push(`part ${n} has ${text.length} characters, at or above the cap of 10000`);
      if (!project && /\{%|%\}|\{\{|\}\}/.test(text)) problems.push(`part ${n} has leftover template tags`);
    }
    // Path-scoped parts: one file per glob, as the PostToolUse hook gets it,
    // in a session of its own so that the once-per-session markers start empty.
    // The plugin's rules include its language layers'.
    const langRules = project ? [] : (() => { const d = path.join(root, "plugins", plugin, "layers", "lang"); return fs.existsSync(d) ? fs.readdirSync(d).map((l) => path.join(d, l, "rules")).filter((r) => fs.existsSync(r)) : []; })();
    // The frontmatter is read with the renderer's own yaml package.
    const yaml = createRequire(path.join(root, "plugins", plugin, "package.json"))("yaml");
    const probes = new Set([rulesDir, ...langRules].flatMap((rd) => fs.readdirSync(rd).filter((f) => !f.startsWith(".")).map((f) => path.join(rd, f))).flatMap((f) => {
      const fm = fs.readFileSync(f, "utf8").match(/^---\n([\s\S]*?)\n---/);
      const globs = fm ? (yaml.parse(fm[1]) || {}).paths || [] : [];
      return globs.map((g) => g.replace(/\*\*\//g, "").replace(/[*?]/g, "x"));
    }));
    const seen = new Set();
    for (const file of probes) {
      for (let n = 1; n <= pathParts.length; n++) {
        const session = `check-templates-${process.pid}-${variant}-${file.replace(/\W/g, "_")}-${n}`;
        let out;
        try { out = execFileSync("node", [render, "--path-rules", String(n), ...flags], { cwd, env, encoding: "utf8", input: JSON.stringify({ session_id: session, tool_input: { file_path: path.join(cwd, file) } }) }); }
        catch (e) { out = `ERROR: ${e.message}`; }
        fs.rmSync(path.join(os.tmpdir(), "claude-path-rules", session), { recursive: true, force: true });
        if (!out.trim()) continue;
        let text = "";
        try { text = JSON.parse(out).hookSpecificOutput.additionalContext; } catch { problems.push(`path part ${n} for ${file} is not hook JSON`); continue; }
        [...text.matchAll(/^(?:Project rule|Rule) `([^`]+)`/gm)].forEach((m) => seen.add(m[1]));
        if (text.length >= 10000) problems.push(`path part ${n} for ${file} has ${text.length} characters, at or above the cap of 10000`);
        if (!project && /\{%|%\}|\{\{|\}\}/.test(text)) problems.push(`path part ${n} for ${file} has leftover template tags`);
      }
    }
    const scoped = pathParts.flatMap((l) => l.replace(/^.*chars: /, "").split(" "));
    const unseen = scoped.filter((r) => !seen.has(r));
    if (unseen.length) problems.push(`path rules never injected for a file their globs match: ${unseen.join(" ")}`);
    // Command rules: each probe command as the PreToolUse hook gets it, in a
    // session of its own. Every rule with commands must be injected by one.
    const commandRules = summary.split("\n").filter((l) => /^command rule:/.test(l)).map((l) => l.replace(/^.*chars: /, ""));
    if (commandRules.length && !commands(["PreToolUse"]).some((c) => /--command-rules\b/.test(c))) problems.push("command rules, but no PreToolUse --command-rules");
    const commandSeen = new Set();
    for (const command of commandProbes) {
      const session = `check-templates-${process.pid}-${variant}-cmd-${command.replace(/\W/g, "_")}`;
      let out;
      try { out = execFileSync("node", [render, "--command-rules", ...flags], { cwd, env, encoding: "utf8", input: JSON.stringify({ session_id: session, tool_input: { command } }) }); }
      catch (e) { out = `ERROR: ${e.message}`; }
      fs.rmSync(path.join(os.tmpdir(), "claude-path-rules", session), { recursive: true, force: true });
      if (!out.trim()) continue;
      let text = "";
      try { text = JSON.parse(out).hookSpecificOutput.permissionDecisionReason; } catch { problems.push(`command rules for ${command} are not hook JSON`); continue; }
      [...text.matchAll(/^(?:Project rule|Rule) `([^`]+)`/gm)].forEach((m) => commandSeen.add(m[1]));
      if (text.length >= 10000) problems.push(`command rules for ${command} have ${text.length} characters, at or above the cap of 10000`);
      if (!project && /\{%|%\}|\{\{|\}\}/.test(text)) problems.push(`command rules for ${command} have leftover template tags`);
      if (workspace && defaultRoot.test(text)) problems.push(`command rules for ${command} name ~/projects, not the workspace root`);
    }
    const unseenCommand = commandRules.filter((r) => !commandSeen.has(r));
    if (unseenCommand.length) problems.push(`command rules never injected for a probe command: ${unseenCommand.join(" ")}`);
    const label = `${variant}/${name}:rules`.padEnd(28);
    console.log(`${problems.length ? "FAIL" : "ok  "} ${label} ${(chars / 1024).toFixed(1).padStart(5)} KB  ${parts.length} parts, ${scoped.length} path rules, ${commandRules.length} command rules${problems.length ? "  " + problems.join("; ") : ""}`);
    if (problems.length) failed++;
  }
}
fs.rmSync(tmp, { recursive: true, force: true });

// Every subtask that a skill's workflow script starts names a tier of
// models.yml, as `...tier('standard')`. A subtask that does not name a tier runs on the
// session's model. The script's tier() reads the model from the args.
// The check reads the text between agent( and its closing parenthesis, with
// whole-line comments left out. It cannot see options that a call takes
// from a variable, so a call spreads tier() in its own options.
const tierRe = /\btier\('(light|standard|strong)'\)/;
for (const p of fs.readdirSync(path.join(root, "plugins"))) {
  const sk = path.join(root, "plugins", p, "skills");
  if (!fs.existsSync(sk)) continue;
  for (const s of fs.readdirSync(sk)) {
    const dir = path.join(sk, s, "scripts");
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((f) => /\.(m?js)$/.test(f))) {
      const file = path.join(dir, f);
      const src = fs.readFileSync(file, "utf8").replace(/^[ \t]*\/\/.*$/gm, "");
      const untiered = [];
      for (const m of src.matchAll(/\bagent\(/g)) {
        let depth = 0, i = m.index + m[0].length - 1;
        for (; i < src.length; i++) {
          if (src[i] === "(") depth++;
          else if (src[i] === ")" && --depth === 0) break;
        }
        if (!tierRe.test(src.slice(m.index, i))) untiered.push(src.slice(0, m.index).split("\n").length);
      }
      const label = path.relative(root, file);
      console.log(`${untiered.length ? "FAIL" : "ok  "} ${label}${untiered.length ? `  agent() does not name a tier, on line ${untiered.join(", ")}` : ""}`);
      if (untiered.length) failed++;
    }
  }
}
process.exit(failed ? 1 : 0);
