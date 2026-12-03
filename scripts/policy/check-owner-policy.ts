/**
 * Owner Policy Gate. Reads policy/owner-policy.json and fails when the code contradicts a decision.
 *
 * Why it exists: #439 changed the checkout switch and its unit test in the same PR, so the test
 * passed and payment collection opened in production against an explicit owner order. A test that
 * ships with the code it guards can be rewritten with it; this check reads the decision from a
 * separate file instead, and a PR that edits that file is held to its own rules (see below).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { publicCheckoutEnabled } from "../../lib/saas/commercial-launch";
import { paidGenerationEnabled } from "../../lib/studio/paid-switch";

type Policy = { id: string; key: string; value: string; summary: string; source: string };

const POLICY_FILE = "policy/owner-policy.json";
// Values an agent, a typo or a missing variable could produce. None of them may open anything.
// While a decision is closed, even the exact opt-in "true" must not open checkout (two keys).
const NOT_AN_EXPLICIT_YES = [undefined, "", "false", "0", "no", "off", "TRUE", "True", " true", "true ", "1", "yes", "on", "enabled"];

const failures: string[] = [];
const registry = JSON.parse(readFileSync(POLICY_FILE, "utf8")) as { policies: Policy[] };

const checks: Record<string, (p: Policy) => void> = {
  paid_checkout(p) {
    if (p.value !== "closed") return;
    for (const v of [...NOT_AN_EXPLICIT_YES, "true"]) {
      if (publicCheckoutEnabled(v)) failures.push(`${p.id}: checkout opens for PUBLIC_PAID_SUBSCRIPTIONS_ENABLED=${JSON.stringify(v)}`);
    }
  },
  paid_generation(p) {
    if (p.value !== "disabled") return;
    for (const v of NOT_AN_EXPLICIT_YES) {
      if (paidGenerationEnabled({ PAID_GENERATION_ENABLED: v })) {
        failures.push(`${p.id}: paid generation turns on for PAID_GENERATION_ENABLED=${JSON.stringify(v)}`);
      }
    }
  },
};

for (const p of registry.policies) {
  const check = checks[p.key];
  if (!check) failures.push(`${p.id}: no check is implemented for key "${p.key}"`);
  else check(p);
}

// On a pull request: a change to the registry must be a deliberate owner decision, not a side edit.
const base = process.env.POLICY_BASE_SHA;
if (base) {
  const changed = execFileSync("git", ["diff", "--name-only", base, "HEAD"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  let existedAtBase = true;
  try {
    execFileSync("git", ["cat-file", "-e", `${base}:${POLICY_FILE}`], { stdio: "ignore" });
  } catch {
    existedAtBase = false; // the PR that creates the registry is the only exception
  }
  if (existedAtBase && changed.includes(POLICY_FILE)) {
    const others = changed.filter((f) => f !== POLICY_FILE);
    const labels = (process.env.POLICY_PR_LABELS ?? "").split(",");
    if (others.length > 0) failures.push(`${POLICY_FILE} must change in a PR of its own; this PR also changes: ${others.join(", ")}`);
    if (!labels.includes("owner-decision")) failures.push(`${POLICY_FILE} changed without the owner-decision label`);
  }
}

if (failures.length > 0) {
  console.error("Owner policy gate FAILED:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`Owner policy gate passed: ${registry.policies.map((p) => `${p.id} ${p.key}=${p.value}`).join("; ")}`);
