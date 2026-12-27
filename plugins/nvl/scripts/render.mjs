#!/usr/bin/env node
// Renders a skill from its template and the project's overrides, for the
// skill's shell injection: `render.mjs <skill-dir>` prints the skill's text.
// With a reference, as `render.mjs <skill-dir> references/run.md.njk`, it
// prints that reference instead. A reference holds a procedure that only
// some runs of the skill need, and the skill names it at the step that
// needs it. A reference renders with the same context as its skill, but no
// project override applies to it. Either way, the renderer counts the
// characters that a session gets and writes the count and the limit to
// stderr, as `size: <chars> of <limit>`, for the template check.
//
// The template is <skill-dir>/template.md.njk (Nunjucks, Jinja's syntax),
// whose named blocks are the skill's extension points. The project's
// settings directory is the nearest .claude/skill-config at or above the
// working directory. A project overrides blocks in <skill>.njk there, which
// starts with {% extends "template.md.njk" %}; {{ super() }} keeps a block's
// default and adds to it.
// The search for the settings directory does not go above the directory that
// $CLAUDE_SKILLS_CEILING_DIR names, as an absolute path without symlinks.
// The checks set it, so that a workspace above their temp folder does not
// change what they render.
//
// Claude Code does not substitute variables in injected output, so the
// templates get them from here:
//   skill_dir      the skill's directory (in place of ${CLAUDE_SKILL_DIR})
//   settings_dir   the project's settings directory, or "" if none
//   read(rel)      a file in the settings directory, or "" if missing
//   skill_file(rel) a file in the skill's directory, or "" if missing
//   plugin_root    the plugin's directory, for its scripts
//   project        the project profile: .claude/skill-config/project.yml,
//                  checked against ../profile.schema.yml, defaults filled in;
//                  release.target "auto" is resolved from the language.
//                  It stays "auto" if the text is for languages with
//                  different targets.
//                  The key language is one language, or a map from a repo's
//                  name to its language
//   languages      the languages that the text is for: inside a repo, that
//                  repo's, else all of the project's. Each has its repos as
//                  text, as { r: "`models`", other: "every other repo" }. The
//                  text is "" if there is only one language
//   lang_parts(rel) the partial rel of each of these languages that has it,
//                  as a list of { file, repos, heading }. The heading names
//                  the repos, and is "" if there is only one language
//   lang_arg       the value of --lang for the work skill's work.py, or ""
//   release_targets  the repos of each default release target, as a list of
//                  { target, repos } with the repos as text. It is empty if
//                  one target is for every repo
//   user           the user's config, ~/.config/claude-skills/user.yml (or
//                  $CLAUDE_SKILLS_USER_CONFIG), checked against
//                  ../user.schema.yml: facts about the machine
//   harness        the program that runs the session and gives it its
//                  tools: claude (Claude Code) or pi (the pi harness, whose
//                  extension sets $PI_CODING_AGENT), or the one that
//                  user.harness names
//   frontend       where the person reads the session: herdr (from
//                  $HC_TERMINAL_SOCKET), claude (the Claude desktop app, from
//                  $CLAUDE_CODE_ENTRYPOINT) or zed (only from the user
//                  config), or the one that user.frontend names; null when
//                  none of these applies
//   layer_file(rel) the partial rel from the frontend's layer, if there is
//                  a frontend (frontend/<frontend>/), else the harness's
//                  (harness/<harness>/), else default/, as
//                  "harness/pi/audit/run.njk"
//   layer_has(rel) whether the frontend's or the harness's layer has rel
//   server_url     the address at which the user opens a local server, with
//                  <port> in place of the port: user.server_url, else
//                  $VSCODE_PROXY_URI, else localhost. It is "" on a remote
//                  machine that has neither of the first two
//   titles         whether the session can set its title: when a layer has
//                  title.njk, or with the user's stage_command
//   workspace      the directory that holds the main checkouts:
//                  $WORK_WORKSPACE, or ~/projects if it is not set, as in
//                  the work skill's work.py
//   task_envs      the directory in it that holds the task envs
//   models         the model of each tier in ../models.yml, as
//                  models.standard. Under Claude Code it is Claude Code's
//                  alias (sonnet). Under pi it is the model that the
//                  extension resolved ($NVL_MODELS), or "" if there is none.
//                  The user's user.models pins a tier.
// and one filter: home, which turns a leading ~ into $HOME for shell code.
//
// Templates include partials from ../layers (on the loader's path, after the
// skill's directory and before the project's settings): lang/<language>/
// for a language through lang_parts(), release/<target>/ for a release target, and through
// layer_file() the frontend's, the harness's or the default layer. A layer
// that has no file for a spot is skipped with
// `{% include ... ignore missing %}`; default/ has a file for every spot
// that layer_file() names.
//
// `render.mjs --rules <n>` renders the plugin's rules instead, for its
// SessionStart hook: every rules/*.md.njk except those the profile turns
// off (project.rules.off), packed into parts that stay under the hook's cap
// of 10,000 characters, and prints part n as the hook's JSON. Part 0 prints
// a summary of the parts, for tools/check-templates.mjs.
//
// The plugin's rules are rules/*.md.njk and each language layer's
// layers/lang/<language>/rules/*.md.njk; a project whose profile names a
// language, or several in a map, gets only the rules of those, which may be
// none, and a project that names no language but other gets all.
//
// A rule whose frontmatter has `paths:` (globs, as in .claude/rules) is
// path-scoped instead: the SessionStart parts leave it out, and
// `render.mjs --path-rules <n>`, run by a PostToolUse hook with the hook's
// JSON on stdin, injects it the first time a tool touches a matching file in
// the session (part n of the matching rules; a marker per rule and session
// keeps it to once). `render.mjs --path-rules-reset`, run by a SessionStart
// hook after /clear and compaction, clears the session's markers, so that a
// rule the summary dropped comes back.
//
// A rule whose frontmatter has `commands:` (regular expressions) is
// command-scoped instead. The SessionStart parts leave it out. A PreToolUse
// hook on Bash runs `render.mjs --command-rules`. That script refuses an
// agent's first call if one of the patterns matches the call's command. It
// gives the rule as the reason. A rule may have both `paths:` and
// `commands:`. It then loads once, on whichever trigger comes first. The markers are per agent of the session, and the
// reset clears them too.
//
// With --project, each of these modes takes the project's own rules instead
// of the plugin's: rules/ in the project's settings directory, as *.md
// (verbatim) or *.md.njk (rendered with the profile). Claude Code reads a
// project's .claude/rules only where a session starts, so rules kept there
// are lost to a session started in a repo below the project; the settings
// directory is found from any directory below it.
//
// It never exits with an error, since a failing injection aborts the whole
// skill: on any problem it prints the defaults, with a note that says why.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// A skill, its SKILL.md and its rendered text together, stays under 20,000
// characters. Every run carries the whole skill in context, so a procedure
// that only some runs need goes to a reference. Older versions of Claude
// Code also cut a skill at 20,000 characters when they attached it again
// after a compaction. Claude Code also hands over injected output in full
// only up to about 30 KB. A rendered skill or reference at or above this
// limit therefore errors loudly: it is written to a file, and its first
// lines say so and where to read it.
const LIMIT = 20000;

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2];
const rulesPart = ["--rules", "--path-rules", "--path-rules-reset", "--command-rules"].includes(mode) ? Number(process.argv[3] || 1) : null;
const projectRules = rulesPart !== null && process.argv.includes("--project");
// --value <key> prints one profile value, as `contribute.clone`, with its
// default applied and a leading ~ expanded, for a skill's own scripts.
const valueKey = mode === "--value" ? process.argv[3] || "" : null;
const skillDir = rulesPart === null && valueKey === null ? fs.realpathSync(process.argv[2] || ".") : path.join(pluginRoot, "rules");
const skill = rulesPart === null ? path.basename(skillDir) : "rules";
const reference = rulesPart === null && valueKey === null ? process.argv[3] || "" : "";
const layersDir = path.join(pluginRoot, "layers");
const templatePath = path.join(skillDir, "template.md.njk");

function findSettingsDir() {
  let dir = process.cwd();
  for (;;) {
    const d = path.join(dir, ".claude", "skill-config");
    if (fs.existsSync(d) && fs.statSync(d).isDirectory()) return d;
    const up = path.dirname(dir);
    if (up === dir || dir === process.env.CLAUDE_SKILLS_CEILING_DIR) return "";
    dir = up;
  }
}

const settingsDir = findSettingsDir();
const override = rulesPart === null && settingsDir && fs.existsSync(path.join(settingsDir, `${skill}.njk`))
  ? path.join(settingsDir, `${skill}.njk`) : null;

// The project profile. Problems (an unknown key, a wrong type, YAML that
// does not parse) do not stop rendering: the key takes its default, and the
// skill starts with a note naming each problem.
const profileProblems = [];
function loadYaml(yaml, file) {
  try { return yaml.parse(fs.readFileSync(file, "utf8")); }
  catch (e) { if (e.code !== "ENOENT") profileProblems.push(`${path.basename(file)} does not parse: ${e.message.split("\n")[0]}`); return null; }
}
const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function typeOk(spec, v) {
  switch (typeof spec === "string" ? spec : spec.type) {
    case "string": case "path": return typeof v === "string";
    case "bool": return typeof v === "boolean";
    case "enum": return spec.values.includes(v);
    case "list": return Array.isArray(v);
    case "map": return isMap(v);
    default: return true;
  }
}
function fill(spec, v, where) {
  if (typeof spec === "string") spec = { type: spec };
  if (v === undefined || v === null) {
    if (spec.type === "map" && spec.keys && spec.default === undefined) return fill(spec, {}, where);
    return spec.default === undefined ? null : spec.default;
  }
  if (spec.per_repo && isMap(v)) {
    const { per_repo, ...one } = spec;
    return Object.fromEntries(Object.entries(v).map(([repo, x]) => [repo, fill(one, x, `${where}.${repo}`)]));
  }
  if (!typeOk(spec, v)) {
    profileProblems.push(`${where} should be ${spec.type === "enum" ? "one of " + spec.values.join(", ") + (spec.per_repo ? ", or a map from a repo to one of these" : "") : spec.type}; its default is used`);
    return spec.default === undefined ? null : spec.default;
  }
  if (spec.type === "map" && spec.keys) {
    const out = {};
    for (const k of Object.keys(v)) if (!(k in spec.keys)) profileProblems.push(`${where}.${k} is not a key of the profile`);
    for (const [k, ks] of Object.entries(spec.keys)) out[k] = fill(ks, v[k], `${where}.${k}`);
    return out;
  }
  if (spec.type === "list" && spec.items) return v.map((x, i) => fill(spec.items, x, `${where}[${i}]`));
  return v;
}
// A language's default release target, for release.target "auto".
const RELEASE_TARGETS = { r: "cran", go: "tag" };
async function loadProfile() {
  let yaml;
  try { yaml = (await import("yaml")).default; } catch { profileProblems.push("the yaml package is not installed, so the profile is not read"); return loadLanguages({}); }
  const schema = loadYaml(yaml, path.join(pluginRoot, "profile.schema.yml"));
  if (!schema) { profileProblems.push("the plugin's profile.schema.yml is missing or broken, so the profile is not read"); return loadLanguages({}); }
  const values = settingsDir ? loadYaml(yaml, path.join(settingsDir, "project.yml")) || {} : {};
  const profile = fill({ type: "map", keys: schema }, values, "project") || {};
  return loadLanguages(profile);
}
// Gives the templates what they read about the project's languages, and
// returns the profile with its release target resolved. Inside a repo, a
// skill holds the text of that repo's language only. Elsewhere, such as at
// the workspace root, it holds the text of every language in the map.
function loadLanguages(profile) {
  const language = profile.language || "other";
  const map = isMap(language) ? language : null;
  const repos = {};
  for (const [repo, l] of Object.entries(map || {})) if (l !== "other") (repos[l] ||= []).push(`\`${repo}\``);
  const here = map && currentRepo(map);
  const names = !map ? [language] : here ? [Object.hasOwn(map, here) ? map[here] : "other"] : [...Object.keys(repos), "other"];
  const text = (l) => names.length === 1 ? "" : l === "other" ? "every other repo" : listed(repos[l]);
  context.languages = Object.fromEntries(names.map((l) => [l, text(l)]));
  context.lang_parts = (rel) => names.map((l) => ({ file: `lang/${l}/${rel}`, repos: text(l), heading: text(l) && `\n**For ${text(l)}:**\n\n` }))
    .filter((p) => fs.existsSync(path.join(layersDir, p.file)));
  context.lang_arg = map ? Object.entries(map).filter(([, l]) => l !== "other").map((e) => e.join("=")).join(",") : language === "other" ? "" : language;
  context.release_targets = [];
  if (!profile.release || profile.release.target !== "auto") return profile;
  // The release skill holds the steps of one target. If the text is for
  // languages with different targets, the target stays "auto", and the skill
  // says how to render the steps for one repo.
  const targets = new Set(names.map((l) => RELEASE_TARGETS[l]).filter(Boolean));
  if (targets.size < 2) profile.release.target = [...targets][0] || "none";
  context.release_targets = Object.entries(repos).filter(([l]) => RELEASE_TARGETS[l])
    .map(([l, names]) => ({ target: RELEASE_TARGETS[l], repos: listed(names) }));
  return profile;
}
// The name of the repo that holds the working directory: the directory name
// of its main checkout, also from a worktree, whose .git file names the main
// checkout's .git. It is empty outside a repo. A workspace root can be a repo
// itself, which holds the settings directory: it counts only if the map
// lists it.
function currentRepo(map) {
  for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
    const git = path.join(dir, ".git");
    if (fs.existsSync(git)) {
      const link = fs.statSync(git).isFile() && fs.readFileSync(git, "utf8").match(/^gitdir: (.+)\/\.git\/worktrees\/[^/]+$/m);
      const name = path.basename(link ? path.resolve(dir, link[1]) : dir);
      const isWorkspace = settingsDir === path.join(dir, ".claude", "skill-config");
      return isWorkspace && !Object.hasOwn(map, name) ? "" : name;
    }
    if (dir === path.dirname(dir) || dir === process.env.CLAUDE_SKILLS_CEILING_DIR) return "";
  }
}
const listed = (xs) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

// The user's config: facts about the machine rather than the project. Its
// problems join the profile's, named by file.
const userFile = process.env.CLAUDE_SKILLS_USER_CONFIG || path.join(os.homedir(), ".config", "claude-skills", "user.yml");
async function loadUser() {
  let yaml;
  try { yaml = (await import("yaml")).default; } catch { return {}; }
  const schema = loadYaml(yaml, path.join(pluginRoot, "user.schema.yml"));
  if (!schema) return {};
  const values = legacyUser(loadYaml(yaml, userFile) || {});
  return fill({ type: "map", keys: schema }, values, `user (${userFile})`) || {};
}
// In an older user config, frontend pi names the pi harness, and frontend
// desktop names the Claude desktop app. The renderer reads them as harness
// pi and frontend claude. It reads frontend cli and frontend other as if the
// config did not set the frontend.
function legacyUser(values) {
  if (!values || typeof values !== "object") return values;
  if (values.frontend === "desktop") return { ...values, frontend: "claude" };
  if (!["pi", "cli", "other"].includes(values.frontend)) return values;
  const { frontend, ...rest } = values;
  if (frontend !== "pi") return rest;
  return { ...rest, harness: !rest.harness || rest.harness === "auto" ? "pi" : rest.harness };
}
const detectHarness = () => process.env.PI_CODING_AGENT === "true" ? "pi" : "claude";
// Herdr runs any harness in its terminals, the Claude Code CLI included.
// So the renderer detects herdr from its socket before it reads the
// entrypoint.
const detectFrontend = () => process.env.HC_TERMINAL_SOCKET ? "herdr"
  : process.env.CLAUDE_CODE_ENTRYPOINT === "claude-desktop" ? "claude" : null;
// An editor in the browser can set $VSCODE_PROXY_URI to a relative path. The
// user cannot open a relative path, but the variable still shows that the
// machine is remote. Claude Code sets $CLAUDE_CODE_REMOTE in a cloud session.
const detectRemote = () => Boolean(process.env.SSH_CONNECTION || process.env.VSCODE_PROXY_URI) || process.env.CLAUDE_CODE_REMOTE === "true";
const detectServerUrl = () => /^https?:/.test(process.env.VSCODE_PROXY_URI || "") ? process.env.VSCODE_PROXY_URI
  : detectRemote() ? "" : "http://localhost:{{port}}";
const named = (v) => v && v !== "auto" ? v : "";
// Each tier's model. Under Claude Code it is Claude Code's alias; under pi
// it is the model that the extension resolved for the session's provider.
// A pin in the user's config wins over both.
async function loadModels() {
  const { loadTiers, TIERS } = await import("./models.mjs");
  const tiers = await loadTiers();
  let resolved = {};
  try { resolved = JSON.parse(process.env.NVL_MODELS || "{}"); } catch { resolved = {}; }
  const pinned = context.user.models || {};
  return Object.fromEntries(TIERS.map((t) => [t, pinned[t]
    || (context.harness === "pi" ? resolved[t] || "" : (tiers[t] || {}).claude || "")]));
}
async function loadSetup() {
  context.user = (await loadUser()) || {};
  context.harness = named(context.user.harness) || detectHarness();
  context.frontend = named(context.user.frontend) || detectFrontend();
  // The frontend's layer comes first. The frontend's tools reach every
  // session that the person sees there, whichever harness runs the session.
  const own = [...(context.frontend ? [`frontend/${context.frontend}`] : []), `harness/${context.harness}`];
  context.layer_has = (rel) => own.some((d) => fs.existsSync(path.join(layersDir, d, rel)));
  context.layer_file = (rel) => `${own.find((d) => fs.existsSync(path.join(layersDir, d, rel))) || "default"}/${rel}`;
  context.titles = context.layer_has("title.njk") || Boolean(context.user.stage_command);
  context.server_url = (context.user.server_url || detectServerUrl()).replaceAll("{{port}}", "<port>");
  context.models = await loadModels();
}

const readIn = (base) => (rel) => {
  if (!base) return "";
  try { return fs.readFileSync(path.join(base, rel), "utf8"); } catch { return ""; }
};
const workspace = process.env.WORK_WORKSPACE || "~/projects";
const context = {
  skill_dir: skillDir,
  settings_dir: settingsDir,
  read: readIn(settingsDir),
  skill_file: readIn(skillDir),
  plugin_root: pluginRoot,
  workspace,
  task_envs: `${workspace}/.tasks`,
};

const blocks = (text) => new Set([...text.matchAll(/\{%-?\s*block\s+(\w+)/g)].map((m) => m[1]));

function raw(note) {
  // Last resort: the template as it stands, its tags visible.
  let text = "";
  try { text = fs.readFileSync(templatePath, "utf8"); } catch { text = "(the skill's template is missing)"; }
  return `> ${note}\n\n${text}`;
}

async function main() {
  let nunjucks;
  try {
    nunjucks = (await import("nunjucks")).default;
  } catch {
    return raw("The renderer's dependency (nunjucks) is not installed; this is the template unrendered. Treat each {% block %} as its default text.");
  }
  context.project = await loadProfile();
  await loadSetup();
  const env = (dirs) => new nunjucks.Environment(new nunjucks.FileSystemLoader([...dirs.slice(0, 1), layersDir, ...dirs.slice(1)]), {
    autoescape: false, throwOnUndefined: false, trimBlocks: true, lstripBlocks: true,
  }).addFilter("home", (s) => String(s ?? "").replace(/^~(?=\/|$)/, "$HOME"));
  const renderDefaults = () => env([skillDir]).render("template.md.njk", context);
  const where = settingsDir ? `settings in ${settingsDir}` : "no .claude/skill-config";

  if (reference) {
    if (path.isAbsolute(reference) || reference.split(/[\\/]/).includes("..") || !fs.existsSync(path.join(skillDir, reference))) {
      return `> The skill "${skill}" has no reference ${reference}. Tell the user.`;
    }
    try { return `(${skill}'s ${reference}, rendered with ${settingsDir ? `the profile in ${settingsDir}` : "the defaults"})\n\n${env([skillDir]).render(reference, context)}`; }
    catch (e) { return `> The reference ${reference} failed to render (${e.message}). Tell the user.`; }
  }

  if (!override) {
    try { return `(rendered with the defaults: ${where}, no ${skill}.njk)\n\n${renderDefaults()}`; }
    catch (e) { return raw(`The template failed to render (${e.message}).`); }
  }

  const unknown = [...blocks(fs.readFileSync(override, "utf8"))].filter((b) => !blocks(fs.readFileSync(templatePath, "utf8")).has(b));
  try {
    if (unknown.length) throw new Error(`it overrides block(s) the template does not have: ${unknown.join(", ")}`);
    const out = env([skillDir, settingsDir]).render(path.basename(override), context);
    return `(rendered with ${override})\n\n${out}`;
  } catch (e) {
    let text;
    try { text = renderDefaults(); } catch (e2) { return raw(`The template failed to render (${e2.message}).`); }
    return `> The project's settings, ${override}, were not applied: ${e.message}. Tell the user, and follow the defaults below.\n\n${text}`;
  }
}

function noted(text) {
  if (!profileProblems.length) return text;
  return `> The project profile, ${settingsDir ? path.join(settingsDir, "project.yml") : "project.yml"}, or the user config has problems; tell the user:\n` +
    profileProblems.map((p) => `> - ${p}`).join("\n") + `\n\n${text}`;
}

// The SKILL.md that holds the injection, without its frontmatter and the
// injection line: the rest of what a session gets when the skill loads.
function skillMdText() {
  if (reference) return "";
  try {
    return fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8")
      .replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^!`.*`$/gm, "");
  } catch { return ""; }
}
function sized(text) {
  const chars = text.length + skillMdText().length;
  process.stderr.write(`size: ${chars} of ${LIMIT}\n`);
  if (chars < LIMIT) return text;
  const what = reference ? `the reference ${reference} of the skill "${skill}"` : `the skill "${skill}"`;
  let file = "(could not be written)";
  try {
    const dir = path.join(os.tmpdir(), "skill-render");
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, reference ? `${skill}-${path.basename(reference, ".njk")}` : `${skill}.md`);
    fs.writeFileSync(file, text);
  } catch {}
  return `> **ERROR: ${what} rendered to ${chars} characters, at or above the limit of ${LIMIT}.**\n` +
    `> Above about 30 KB, Claude Code hands over only the first lines of injected output, so what follows may be cut off.\n` +
    `> Tell the user this in your reply: the skill or its project's settings need to shrink.\n` +
    `> Before following it, read its full text from ${file}.\n\n${text}`;
}

// The rules, for the SessionStart hook. Parts stay under PART characters,
// with room for a profile note, below the hook's cap of 10,000.
const PART = 9000;
const pluginName = path.basename(pluginRoot.replace(/\/[0-9a-f]{12}$/, ""));
// Whose rules this run handles: the plugin's, or with --project the project's.
const rulesDir = projectRules ? (settingsDir ? path.join(settingsDir, "rules") : "") : skillDir;
const owner = projectRules ? "The project's" : `The ${pluginName} plugin's`;
const markerPrefix = projectRules ? "project" : pluginName;
const globRe = (g) => new RegExp("(^|/)" + g.split(/(\*\*\/|\*\*|\*|\?)/).map((t) =>
  t === "**/" ? "(?:.*/)?" : t === "**" ? ".*" : t === "*" ? "[^/]*" : t === "?" ? "[^/]" : t.replace(/[.+^${}()|[\]\\]/g, "\\$&")).join("") + "$");
// The directories that hold this run's rules: the project's, or the
// plugin's and its language layers' (see the top of this file).
function ruleDirs() {
  if (projectRules) return rulesDir && fs.existsSync(rulesDir) ? [rulesDir] : [];
  const langRoot = path.join(layersDir, "lang");
  const langs = fs.existsSync(langRoot) ? fs.readdirSync(langRoot).filter((l) => fs.existsSync(path.join(langRoot, l, "rules"))) : [];
  const { language } = context.project;
  const named = (isMap(language) ? Object.values(language) : [language]).filter((l) => l && l !== "other");
  const own = named.length ? langs.filter((l) => named.includes(l)) : langs;
  return [rulesDir, ...own.map((l) => path.join(langRoot, l, "rules"))].filter((d) => fs.existsSync(d));
}
async function loadRules() {
  const nunjucks = (await import("nunjucks")).default;
  const yaml = (await import("yaml")).default;
  context.project = await loadProfile();
  await loadSetup();
  const dirs = ruleDirs();
  if (!dirs.length) return [];
  const env = new nunjucks.Environment(new nunjucks.FileSystemLoader([...dirs, layersDir]), {
    autoescape: false, throwOnUndefined: false, trimBlocks: true, lstripBlocks: true,
  }).addFilter("home", (s) => String(s ?? "").replace(/^~(?=\/|$)/, "$HOME"));
  const off = new Set(projectRules ? [] : (context.project.rules && context.project.rules.off) || []);
  // The plugin's rules are templates; the project's may be plain Markdown too.
  const ext = (f) => f.endsWith(".md.njk") ? ".md.njk" : projectRules && f.endsWith(".md") ? ".md" : null;
  return dirs.flatMap((dir) => fs.readdirSync(dir).filter((f) => !f.startsWith(".") && ext(f)).sort().map((f) => ({ dir, file: f })))
    .map(({ dir, file }) => ({ dir, file, name: file.slice(0, -ext(file).length) })).filter((r) => !off.has(r.name)).map(({ dir, file, name }) => {
      const src = fs.readFileSync(path.join(dir, file), "utf8");
      const fm = src.match(/^---\n([\s\S]*?)\n---\n/);
      const meta = fm ? yaml.parse(fm[1]) || {} : {};
      const paths = meta.paths || [];
      const commands = meta.commands || [];
      if (!Array.isArray(commands) || commands.some((c) => typeof c !== "string")) throw new Error(`rule ${name}: commands is not a list of patterns`);
      for (const c of commands) { try { new RegExp(c); } catch (e) { throw new Error(`rule ${name}: pattern ${c} does not compile (${e.message})`); } }
      const body = fm ? src.slice(fm[0].length) : src;
      const text = (file.endsWith(".njk") ? env.renderString(body, context) : body).trim();
      return { name, paths, commands, text: text && `${projectRules ? "Project rule" : "Rule"} \`${name}\`:\n\n${text}` };
    })
    // The renderer leaves out a rule that renders to nothing, such as a rule for a harness or frontend that cannot use it.
    .filter((r) => r.text);
}
function pack(rules, label, after = "") {
  const parts = [];
  for (const r of rules) {
    const last = parts[parts.length - 1];
    if (last && last.size + r.text.length + 7 <= PART) { last.rules.push(r); last.size += r.text.length + 7; }
    else parts.push({ rules: [r], size: r.text.length });
  }
  return parts.map((p, i) => ({ names: p.rules.map((r) => r.name), rules: p.rules,
    text: `${label}, part ${i + 1} of ${parts.length}.${after}\n\n` + p.rules.map((r) => r.text).join("\n\n---\n\n") }));
}
async function rulesParts() {
  const rules = await loadRules();
  return pack(rules.filter((r) => !r.paths.length && !r.commands.length), `${owner} rules${projectRules ? ` (${rulesDir})` : ""}`, " They hold for the whole session.");
}
let stdinEvent = null;
// The hook's JSON, read once: an error handler needs it after the mode has.
function stdinJson() {
  stdinEvent ||= (async () => {
    let s = ""; for await (const c of process.stdin) s += c;
    try { return JSON.parse(s); } catch { return {}; }
  })();
  return stdinEvent;
}
const markerDir = (session) => path.join(os.tmpdir(), "claude-path-rules", String(session).replace(/[^\w-]/g, ""));
// A rule's marker in the session. A subagent's tool calls carry the parent's
// session_id and an agent_id of their own, and the subagent's context is not
// the parent's, so each agent gets markers of its own.
const marker = (event, name) => path.join(markerDir(event.session_id),
  `${markerPrefix}-${name}` + (event.agent_id ? "@" + String(event.agent_id).replace(/[^\w-]/g, "") : ""));
async function pathRulesPart(n) {
  const event = await stdinJson();
  const ti = event.tool_input || {};
  const file = ti.file_path || ti.notebook_path || "";
  if (!file || !event.session_id) return null;
  const rules = (await loadRules()).filter((r) => r.paths.some((g) => globRe(g).test(file)));
  const part = pack(rules, "x")[n - 1];
  if (!part) return null;
  const fresh = part.rules.filter((r) => !fs.existsSync(marker(event, r.name)));
  if (!fresh.length) return null;
  fs.mkdirSync(markerDir(event.session_id), { recursive: true });
  for (const r of fresh) fs.writeFileSync(marker(event, r.name), "");
  return `${owner} rules for files like ${path.basename(file)}. They hold for the rest of the session.\n\n` +
    fresh.map((r) => r.text).join("\n\n---\n\n");
}
// The rules whose `commands:` match a Bash command, for the PreToolUse hook:
// an agent's first matching call is refused with the rules as the reason,
// since a refusal reaches the model before the command runs. The markers are
// the path-scoped rules', so a rule loads once whichever trigger fires first.
// Rules that do not fit in the first part stay unmarked and refuse the next
// call.
async function commandRulesDeny() {
  const event = await stdinJson();
  const command = (event.tool_input || {}).command || "";
  if (!command || !event.session_id) return null;
  const fresh = (await loadRules()).filter((r) => r.commands.some((c) => new RegExp(c).test(command)))
    .filter((r) => !fs.existsSync(marker(event, r.name)));
  if (!fresh.length) return null;
  const head = `${owner} rules for this command. They hold for the rest of the session. ` +
    "The command did not run: read the rules, then run it again if they allow it.";
  const sent = pack(fresh, "x")[0].rules;
  fs.mkdirSync(markerDir(event.session_id), { recursive: true });
  for (const r of sent) fs.writeFileSync(marker(event, r.name), "");
  return `${head}\n\n` + sent.map((r) => r.text).join("\n\n---\n\n");
}
const denyJson = (text) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: text } });
const hookJson = (text, event = "SessionStart") => JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });

// Write, then let Node exit by itself: process.exit() right after a write
// to a pipe cuts the output off (at about 8 KB), since pipe writes are
// asynchronous.
const emit = (text) => { process.exitCode = 0; process.stdout.write(text.endsWith("\n") ? text : text + "\n"); };
if (mode === "--path-rules-reset") {
  stdinJson().then((event) => {
    if (!event.session_id) return;
    const dir = markerDir(event.session_id);
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const f of names) if (f.startsWith(`${markerPrefix}-`)) fs.rmSync(path.join(dir, f), { force: true });
  }).catch(() => {}).finally(() => { process.exitCode = 0; });
} else if (mode === "--command-rules") {
  // A rule that does not load leaves its command unguarded, so say so, once
  // per agent, as the SessionStart part 1 does for the rules.
  commandRulesDeny().then((text) => { if (text) emit(denyJson(text)); else process.exitCode = 0; })
    .catch((e) => stdinEvent.then((event) => {
      if (!event.session_id || fs.existsSync(marker(event, "render-error"))) { process.exitCode = 0; return; }
      fs.mkdirSync(markerDir(event.session_id), { recursive: true });
      fs.writeFileSync(marker(event, "render-error"), "");
      emit(denyJson(`> ${owner} rules for commands did not render (${e.message}); tell the user. The command did not run; run it again.`));
    }).catch(() => { process.exitCode = 0; }));
} else if (mode === "--path-rules") {
  pathRulesPart(rulesPart).then((text) => { if (text) emit(hookJson(text, "PostToolUse")); else process.exitCode = 0; })
    .catch(() => { process.exitCode = 0; });
} else if (valueKey !== null) {
  loadProfile().then((profile) => {
    let v = valueKey.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), profile);
    if (typeof v === "string") v = v.replace(/^~(?=\/|$)/, os.homedir());
    for (const p of new Set(profileProblems)) process.stderr.write(`profile: ${p}\n`);
    emit(v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v));
  }).catch(() => { process.exitCode = 0; });
} else if (rulesPart === null) {
  main()
    .then((text) => emit(sized(noted(text))))
    .catch((e) => emit(raw(`The renderer failed (${e.message}).`)));
} else {
  rulesParts().then((parts) => {
    if (rulesPart === 0) {
      return loadRules().then((all) => {
        const scoped = all.filter((r) => r.paths.length);
        const lines = parts.map((p, i) => `part ${i + 1}: ${p.text.length} chars: ${p.names.join(" ")}`)
          .concat(pack(scoped, "x").map((p, i) => `path part ${i + 1}: ${p.text.length} chars: ${p.names.join(" ")}`))
          .concat(all.filter((r) => r.commands.length).map((r) => `command rule: ${r.text.length} chars: ${r.name}`));
        emit(lines.join("\n") + (profileProblems.length ? "\nprofile problems: " + [...new Set(profileProblems)].join("; ") : ""));
      });
    }
    const p = parts[rulesPart - 1];
    if (!p) { process.exitCode = 0; return; }
    emit(hookJson(rulesPart === 1 && !projectRules ? noted(p.text) : p.text));
  }).catch((e) => {
    if (rulesPart === 0) { emit(`ERROR: ${e.message}`); return; }
    if (rulesPart === 1) emit(hookJson(`> ${owner} rules did not render (${e.message}); tell the user.`));
    else process.exitCode = 0;
  });
}
