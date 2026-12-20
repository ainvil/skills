// Claude Code's name and input for each of pi's built-in tools that a hook
// can match.
// The extension and the eval runner, tools/pi-eval.mjs, read tool calls with it.
// The runner runs in plain Node.
// It cannot import extension.js, because extension.js imports a package that
// only pi provides.
import path from "node:path";

const abs = (cwd, p) => (p ? path.resolve(cwd, String(p).replace(/^@/, "")) : "");

export const TOOLS = {
  bash: (i) => ({ name: "Bash", input: { command: i.command } }),
  read: (i, cwd) => ({ name: "Read", input: { file_path: abs(cwd, i.path), offset: i.offset, limit: i.limit } }),
  edit: (i, cwd) => ({ name: "Edit", input: { file_path: abs(cwd, i.path),
    edits: (i.edits || []).map((e) => ({ old_string: e.oldText, new_string: e.newText })) } }),
  write: (i, cwd) => ({ name: "Write", input: { file_path: abs(cwd, i.path), content: i.content } }),
};
