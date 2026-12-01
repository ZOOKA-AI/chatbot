import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";

/**
 * Production must never ship developer diagnostics.
 *
 * The owner reported an "Interaction Timing" panel in production. It is not in
 * this codebase: it is Vercel's team-only toolbar overlay, injected for team
 * members and absent for anonymous visitors (verified: the live HTML contains
 * zero matches for toolbar, react-scan or devtools markers). This test keeps
 * that true from our side, so the app itself can never start bundling such a
 * panel, and a future dependency cannot add one silently.
 */
const ROOT = process.cwd();
const BUILD = join(ROOT, ".next");
const MARKERS = [
  "vercel-toolbar",
  "vercel-live-feedback",
  "react-scan",
  "reactScan",
  "why-did-you-render",
  "@vercel/toolbar",
];

const walk = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (/\.(js|mjs|css)$/.test(entry)) out.push(p);
  }
  return out;
};

test("no dev-diagnostics library is a dependency", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  const offenders = Object.keys(all).filter((name) =>
    ["react-scan", "@vercel/toolbar", "why-did-you-render", "react-devtools-core"].includes(name),
  );
  assert.deepEqual(offenders, [], `dev diagnostics must not be dependencies: ${offenders.join(", ")}`);
});

test("the built client bundle carries no diagnostic overlay", () => {
  const chunks = join(BUILD, "static");
  if (!existsSync(chunks)) {
    // A unit run without a build cannot judge the bundle; the gate runs it after build.
    return;
  }
  const found: string[] = [];
  for (const file of walk(chunks)) {
    const text = readFileSync(file, "utf8");
    for (const marker of MARKERS) if (text.includes(marker)) found.push(`${file}:${marker}`);
  }
  assert.deepEqual(found, [], `diagnostics leaked into the client bundle: ${found.slice(0, 5).join(", ")}`);
});

test("the retry control only exists as a reaction to a failed request", () => {
  const source = readFileSync(join(ROOT, "components/multimodal-input.tsx"), "utf8");
  const guard = source.indexOf('status === "error" && (');
  const button = source.indexOf('data-testid="retry-response"');
  assert.ok(guard > -1, "the retry block must be gated on a real error status");
  assert.ok(button > guard, "the retry button must live inside that guard");
  assert.equal(source.split('data-testid="retry-response"').length - 1, 1, "exactly one retry control");
});
