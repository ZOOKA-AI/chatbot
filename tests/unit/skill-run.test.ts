import assert from "node:assert/strict";
import { describe, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const calls: string[] = [];
function stub(
  name: string,
  result: { ok: boolean; summary: string; error?: string; evidence?: unknown },
  readOnly = true
) {
  return {
    name,
    readOnly,
    timeoutMs: 1000,
    maxAttempts: 1,
    description: name,
    run: async () => {
      calls.push(name);
      return result as never;
    },
  };
}

vi.mock("@/lib/agents/worker", () => ({
  WORKER_TOOLS: {
    workspace_readiness_inspect: stub("workspace_readiness_inspect", {
      ok: true,
      summary: "ws ok",
      evidence: { tasks: 3 },
    }),
    vercel_deployment_inspect: stub("vercel_deployment_inspect", {
      ok: true,
      summary: "READY",
      evidence: { state: "READY" },
    }),
    github_repo_inspect: stub("github_repo_inspect", {
      ok: false,
      summary: "no token",
      error: "github_not_connected",
    }),
    connector_status: stub("connector_status", {
      ok: true,
      summary: "2 connected",
      evidence: {},
    }),
    skill_run: stub("skill_run", { ok: true, summary: "x" }),
  },
}));

const ctx = (payload: Record<string, unknown>) => ({
  organizationId: "org-1",
  agentId: "a-1",
  payload,
  signal: new AbortController().signal,
  fetchImpl: fetch,
});

describe("skill_run executes the real tools a skill declares", () => {
  test("platform-audit runs every step in order and reports a failed step instead of hiding it", async () => {
    calls.length = 0;
    const { skillRun } = await import("@/lib/agents/worker-tools/skill-run");
    const result = await skillRun.run(ctx({ skillId: "platform-audit" }));
    assert.deepEqual(calls, [
      "workspace_readiness_inspect",
      "vercel_deployment_inspect",
      "github_repo_inspect",
      "connector_status",
    ]);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error, "skill_steps_failed");
      assert.match(result.summary, /3\/4 steps passed/);
      assert.match(result.summary, /github_repo_inspect: github_not_connected/);
    }
  });

  test("a skill whose tools are all ok passes with per-step evidence", async () => {
    const { skillRun } = await import("@/lib/agents/worker-tools/skill-run");
    const result = await skillRun.run(
      ctx({ skillId: "production-deploy-verification", mode: "read_only" })
    );
    assert.equal(result.ok, true);
    if (result.ok)
      assert.equal((result.evidence as { passed: number }).passed, 1);
  });

  test("write modes, unknown skills and NOT_READY skills are refused without running anything", async () => {
    calls.length = 0;
    const { skillRun } = await import("@/lib/agents/worker-tools/skill-run");
    const write = await skillRun.run(
      ctx({ skillId: "db-permission-repair", mode: "execute" })
    );
    assert.equal(write.ok, false);
    if (!write.ok) assert.equal(write.error, "mode_not_allowed");
    const unknown = await skillRun.run(ctx({ skillId: "nope" }));
    if (!unknown.ok) assert.equal(unknown.error, "unknown_skill");
    const notReady = await skillRun.run(ctx({ skillId: "db-security-audit" }));
    assert.equal(notReady.ok, false);
    if (!notReady.ok) assert.equal(notReady.error, "skill_not_ready");
    assert.deepEqual(calls, []);
  });
});


describe("a passing run is what makes a skill OPERATIONAL", () => {
  test("summaries carry the skill id so the execution row can be matched", async () => {
    const { skillRun } = await import("@/lib/agents/worker-tools/skill-run");
    const result = await skillRun.run(ctx({ skillId: "production-deploy-verification" }));
    assert.match(result.summary, /^\[production-deploy-verification\] /);
  });
});
