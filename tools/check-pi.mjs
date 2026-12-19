#!/usr/bin/env node
// Checks of the plugin as a pi package:
// - The root package.json, the file that pi installs from, pins the
//   renderer's packages as plugins/ainvil/package.json does. Both harnesses
//   then render alike.
// - With a path to an unpacked @earendil-works/pi-ai, every pattern of
//   plugins/ainvil/models.yml matches a model of that registry. A renamed
//   family then shows up as a failure.
//
// Usage: node tools/check-pi.mjs [<pi-ai package dir>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadTiers, newest, providers, TIERS } from "../plugins/ainvil/scripts/models.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
let failed = false;
const fail = (msg) => { console.log(`FAIL ${msg}`); failed = true; };

const pkg = json("package.json"), plugin = json("plugins/ainvil/package.json");
for (const [name, version] of Object.entries(plugin.dependencies)) {
  if (pkg.dependencies?.[name] !== version) fail(`package.json pins ${name} at ${pkg.dependencies?.[name]}, plugins/ainvil/package.json at ${version}`);
}
for (const p of [...pkg.pi.extensions, ...pkg.pi.skills]) if (!fs.existsSync(path.join(root, p))) fail(`package.json's pi entry ${p} does not exist`);

const tiers = await loadTiers();
if (!TIERS.every((t) => tiers[t])) fail(`models.yml lacks a tier of ${TIERS.join(", ")}`);

const registry = process.argv[2];
if (registry) {
  const { MODELS } = await import(pathToFileURL(path.join(path.resolve(registry), "dist", "models.generated.js")).href);
  for (const provider of providers(tiers)) {
    const ids = Object.keys(MODELS[provider] || {});
    if (!ids.length) { fail(`pi's registry has no provider ${provider}`); continue; }
    for (const t of TIERS) {
      const pattern = (tiers[t] || {})[provider];
      if (!pattern) continue;
      const id = newest(pattern, ids);
      if (id) console.log(`ok   ${t} ${provider}: ${pattern} -> ${id}`);
      else fail(`${t} ${provider}: ${pattern} matches no model of pi's registry`);
    }
  }
}
if (failed) process.exit(1);
console.log("pi package: ok");
