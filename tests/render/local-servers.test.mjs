// The test checks which address the local-servers rule tells an agent to give
// for a server, for each kind of machine, and which commands load the rule.
// The test needs the renderer's packages: run `npm ci` in plugins/nvl first.
// Then run `node --test tests/render/local-servers.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const render = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../plugins/nvl/scripts/render.mjs");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nvl-servers-")));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

const SSH = { SSH_CONNECTION: "192.0.2.1 50000 192.0.2.2 22" };
const PROXY = { VSCODE_PROXY_URI: "https://{{port}}--main.example.com/" };
let n = 0;
function rule({ env = {}, user = "", command = "python3 -m http.server 0" } = {}) {
  const config = path.join(tmp, `user-${++n}.yml`);
  fs.writeFileSync(config, user);
  const out = execFileSync("node", [render, "--command-rules"], {
    cwd: tmp, encoding: "utf8", input: JSON.stringify({ session_id: `servers-${n}`, tool_input: { command } }),
    env: { ...process.env, TMPDIR: tmp, CLAUDE_SKILLS_CEILING_DIR: tmp, CLAUDE_SKILLS_USER_CONFIG: config,
      CLAUDE_CODE_ENTRYPOINT: "", SSH_CONNECTION: "", CLAUDE_CODE_REMOTE: "", VSCODE_PROXY_URI: "", ...env },
  });
  return out.trim() ? JSON.parse(out).hookSpecificOutput.permissionDecisionReason : "";
}
const LOCAL = /`http:\/\/localhost:<port>`/;
const FORWARDED = /`https:\/\/<port>--main\.example\.com\/`/;
const UNKNOWN = /no forwarding address is known/;

test("on the user's own machine, the address is localhost", () => {
  const text = rule();
  assert.match(text, LOCAL);
  assert.doesNotMatch(text, UNKNOWN);
});

test("the environment's forwarding template gives the address, also in the desktop app", () => {
  for (const env of [PROXY, { ...PROXY, ...SSH }, { ...PROXY, ...SSH, CLAUDE_CODE_ENTRYPOINT: "claude-desktop" }]) {
    const text = rule({ env });
    assert.match(text, FORWARDED);
    assert.doesNotMatch(text, LOCAL);
  }
});

test("on a remote machine without a template, the agent says that no address is known", () => {
  for (const env of [SSH, { ...SSH, CLAUDE_CODE_ENTRYPOINT: "claude-desktop" }, { VSCODE_PROXY_URI: "./proxy/{{port}}" }, { CLAUDE_CODE_REMOTE: "true" }]) {
    const text = rule({ env });
    assert.match(text, UNKNOWN);
    assert.doesNotMatch(text, LOCAL);
  }
});

test("the user config's server_url wins over the environment", () => {
  assert.match(rule({ env: SSH, user: 'server_url: "https://{{port}}--main.example.com/"\n' }), FORWARDED);
  assert.match(rule({ env: { ...PROXY, ...SSH }, user: 'server_url: "http://localhost:{{port}}"\n' }), LOCAL);
});

test("the rule loads on commands that start or reach a server, and on no others", () => {
  for (const command of ["npm run dev", "pnpm dev", "npx vite --host", "Rscript -e 'shiny::runApp(\"app\")'", "uvicorn app:main",
    "flask run", "quarto preview", "./bin/app --port 4000", "curl -s http://127.0.0.1:$PORT/"]) {
    assert.match(rule({ command }), /Rule `local-servers`/, command);
  }
  for (const command of ["npm run build", "npx vite build", "npx vitest run", "git status", "ls server", "grep -rn port src"]) {
    assert.doesNotMatch(rule({ command }), /Rule `local-servers`/, command);
  }
});
