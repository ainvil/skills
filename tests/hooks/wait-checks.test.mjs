// Tests of scripts/wait-checks.sh against a stand-in for gh that plays a list
// of polls, and a stand-in for sleep that moves on to the next poll.
// Run with `node --test tests/hooks/wait-checks.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(root, "plugins", "nvl", "scripts", "wait-checks.sh");
const bin = fs.mkdtempSync(path.join(os.tmpdir(), "nvl-wait-checks-"));
fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const polls = JSON.parse(fs.readFileSync(process.env.POLLS, "utf8"));
const at = Number(fs.readFileSync(process.env.POLLS + ".at", "utf8"));
const poll = polls[Math.min(at, polls.length - 1)];
const fail = (text) => { console.error(text); process.exit(1); };
if (poll.error) fail(poll.error);
if (process.argv[3] === "view") { console.log(poll.head + " " + (poll.mergeable || "MERGEABLE") + " main"); process.exit(0); }
if (process.argv[2] === "api") {
  if (poll.noRulesets && process.argv.some((a) => a.endsWith("/rules/branches/main"))) fail("gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)");
  const ruleset = process.argv[3] === "graphql";
  if (poll.apiError && ruleset === (poll.apiFails === "ruleset")) fail(poll.apiError);
  const names = (ruleset ? poll.ruleset : poll.classic) || [];
  if (names.length) console.log(names.join("\\n"));
  process.exit(0);
}
const required = process.argv.includes("--required");
const checks = poll.checks.filter((c) => !required || c.required);
if (!checks.length) fail("no " + (required ? "required " : "") + "checks reported on the 'x' branch");
for (const c of checks) console.log([c.bucket, c.name, "https://ci/" + c.name].join("\\t"));
`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, "sleep"), `#!/usr/bin/env bash
echo $(($(cat "$POLLS.at") + 1)) > "$POLLS.at"
`, { mode: 0o755 });

const SHA = "a".repeat(40);
const OLD = "b".repeat(40);
const check = (name, bucket, required = false) => ({ name, bucket, required });
const on = (...checks) => ({ head: SHA, checks });
let runs = 0;
// Plays the polls, the last one over and over, and returns the exit code, the output and the number of polls.
function wait(polls, ...flags) {
  const file = path.join(bin, `polls-${runs++}.json`);
  fs.writeFileSync(file, JSON.stringify(polls));
  fs.writeFileSync(`${file}.at`, "0");
  const r = spawnSync(script, ["o/r", "1", SHA, ...flags], { encoding: "utf8", timeout: 60000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, POLLS: file } });
  return { code: r.status, out: r.stdout.trim(), polls: Number(fs.readFileSync(`${file}.at`, "utf8")) + 1 };
}

test("green once every check has finished", () => {
  const r = wait([on(check("test", "pending")), on(check("test", "pass"), check("e2e", "skipping"))]);
  assert.deepEqual([r.code, r.polls], [0, 3]);
  assert.match(r.out, /^green: 2 checks/);
});

test("red names the failed check, while another still runs", () => {
  for (const bucket of ["fail", "cancel"]) {
    const r = wait([on(check("lint", bucket), check("test", "pending"))]);
    assert.equal(r.code, 1);
    assert.equal(r.out, `red: lint (${bucket}) https://ci/lint`);
  }
});

test("the previous head's green checks do not count after a push", () => {
  const stale = { head: OLD, checks: [check("test", "pass")] };
  assert.equal(wait([stale, stale, stale, on(check("test", "fail"))]).code, 1);
  assert.equal(wait([stale]).code, 5);
  assert.equal(wait([on(check("test", "pending")), stale]).code, 5);
});

test("a check that starts after the others finish is waited for", () => {
  const polls = [on(check("test", "pending")), on(check("test", "pass")), on(check("test", "pass"), check("all", "pending", true)), on(check("test", "pass"), check("all", "fail", true))];
  assert.equal(wait(polls).code, 1);
  assert.equal(wait(polls, "--required").code, 1);
});

test("with --required, only a required check can be red", () => {
  const r = wait([on(check("lint", "fail"), check("test", "pending", true)), on(check("lint", "fail"), check("test", "pass", true))], "--required");
  assert.equal(r.code, 0);
});

test("with --required and no required check, every check counts", () => {
  const green = wait([on(check("test", "pending")), on(check("test", "pass"))], "--required");
  assert.equal(green.code, 0);
  assert.match(green.out, /none of them required$/);
  assert.equal(wait([on(check("test", "fail"))], "--required").code, 1);
});

test("with --required, a plan without rulesets does not require any check, so every check counts", () => {
  const plan = (...checks) => ({ ...on(...checks), noRulesets: true });
  const green = wait([plan(check("test", "pass"))], "--required");
  assert.equal(green.code, 0, green.out);
  assert.match(green.out, /none of them required$/);
  assert.equal(wait([plan(check("test", "fail"))], "--required").code, 1);
});

test("with --required, a required check that never starts is missing, not green", () => {
  const lint = check("lint", "pass", true);
  for (const source of ["ruleset", "classic"]) {
    for (const reported of [[check("test", "pass")], [check("test", "fail")], [check("test", "pass"), lint]]) {
      const r = wait([{ ...on(...reported), [source]: ["lint", "all (a, b)"] }], "--required");
      assert.equal(r.code, 7, r.out);
      assert.match(r.out, reported.includes(lint) ? /: all \(a, b\)$/ : /: all \(a, b\), lint$/);
    }
  }
  assert.equal(wait([{ ...on(check("test", "pass")), ruleset: ["all"] }]).code, 0, "without --required");
});

test("with --required, a required check that starts late is waited for", () => {
  const needs = (...checks) => ({ ...on(...checks), ruleset: ["all"] });
  const late = Array(5).fill(needs(check("test", "pass")));
  for (const [bucket, code] of [["pass", 0], ["fail", 1]]) {
    const r = wait([...late, needs(check("test", "pass"), check("all", "pending", true)), ...late, needs(check("test", "pass"), check("all", bucket, true))], "--required");
    assert.equal(r.code, code, r.out);
  }
});

test("with --required, unreadable requirements are an API error, not green", () => {
  for (const apiFails of ["ruleset", "classic"]) {
    const r = wait([{ ...on(check("test", "pass")), ruleset: ["all"], apiError: "HTTP 403", apiFails }], "--required");
    assert.deepEqual([r.code, r.out], [6, "API error: HTTP 403"]);
  }
});

test("no checks, a conflict and an API error have outcomes of their own", () => {
  assert.equal(wait([on()]).code, 3);
  assert.equal(wait([on(), on(), on(check("test", "pass"))]).code, 0);
  assert.equal(wait([{ ...on(), mergeable: "CONFLICTING" }]).code, 4);
  assert.equal(wait([{ ...on(check("bot", "pass")), mergeable: "CONFLICTING" }]).code, 4);
  const error = wait([{ error: "HTTP 502\nTry again later" }]);
  assert.deepEqual([error.code, error.out], [6, "API error: HTTP 502"]);
  assert.equal(wait([{ error: "HTTP 502" }, { error: "HTTP 502" }, on(check("test", "pass"))]).code, 0);
});

test("wrong arguments are no outcome of CI", () => {
  for (const args of [[], ["o/r", "1"], ["o/r", "1", "abc"], ["o/r", "1", SHA, "--watch"]]) {
    assert.equal(spawnSync(script, args).status, 2, args.join(" "));
  }
});

test("over random polls, green and red hold for the last poll of the head", () => {
  let seed = 51;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const codes = new Set();
  for (let i = 0; i < 25; i++) {
    const polls = Array.from({ length: 1 + random(6) }, () => {
      if (random(6) === 0) return { error: "HTTP 502" };
      const checks = Array.from({ length: random(4) }, (_, k) => check(`c${k}`, ["pass", "fail", "pending", "skipping"][random(4)], k % 2 === 0));
      return { head: random(6) ? SHA : OLD, checks, ruleset: ["c2"] };
    });
    polls.push({ ...on(check("c0", random(2) ? "pass" : "fail", true), check("c2", "pass", true)), ruleset: ["c2"] });
    const flags = random(2) ? ["--required"] : [];
    const r = wait(polls, ...flags);
    codes.add(r.code);
    const last = polls[Math.min(r.polls, polls.length) - 1];
    const label = JSON.stringify({ polls, flags, r });
    if (r.code > 1) { assert.equal(r.code, 5, label); continue; }
    assert.equal(last.head, SHA, label);
    const required = last.checks.filter((c) => c.required);
    const counted = flags.length && required.length ? required : last.checks;
    assert.equal(counted.some((c) => c.bucket === "fail"), r.code === 1, label);
    if (r.code === 0) assert.ok(last.checks.length && last.checks.every((c) => c.bucket !== "pending"), label);
    if (r.code === 0 && flags.length) assert.ok(last.checks.some((c) => c.name === "c2"), label);
  }
  assert.ok(codes.has(0) && codes.has(1), "the polls reach both outcomes");
});
