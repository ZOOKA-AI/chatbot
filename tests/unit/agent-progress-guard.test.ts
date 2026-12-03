import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_FORCED_STEPS, openPlanSteps, progressGuard } from "@/lib/ai/agent/progress-guard";

const focused = ["showTaskProgress", "listVercelProjects", "listGitHubRepos", "listN8nWorkflows", "getGmailAccount", "testConnectorConnection"];
const real = focused.filter((n) => n !== "showTaskProgress");

const call = (...names: string[]) => ({ toolCalls: names.map((toolName) => ({ toolName })), toolResults: [] as { toolName: string; output: unknown }[] });
const plan = (...statuses: string[]) => ({
  toolCalls: [{ toolName: "showTaskProgress" }],
  toolResults: [{ toolName: "showTaskProgress", output: { steps: statuses.map((status, i) => ({ title: `s${i}`, status })) } }],
});

describe("first step", () => {
  it("requires a tool call but keeps the plan available (no-tool-at-all case, 657401a0)", () => {
    expect(progressGuard([], focused)).toEqual({ toolChoice: "required" });
    expect(progressGuard(undefined, focused)).toEqual({ toolChoice: "required" });
  });
});

describe("plan only (0dfc54f9)", () => {
  it("forces a real tool, without the progress tool, after a progress-only first step", () => {
    expect(progressGuard([plan("pending", "pending", "pending")], focused)).toEqual({ activeTools: real, toolChoice: "required" });
  });
});

describe("stopped mid-plan (d0b6b386)", () => {
  it("forces the next real tool while the plan still has pending steps", () => {
    const run = [plan("pending", "pending", "pending"), call("listGitHubRepos"), plan("done", "pending", "pending"), call("listVercelProjects"), plan("done", "done", "pending")];
    expect(openPlanSteps(run)).toBe(1);
    expect(progressGuard(run, focused)).toEqual({ activeTools: real, toolChoice: "required" });
  });

  it("lets the run finish once the plan has no open steps", () => {
    const run = [plan("pending", "pending"), call("listGitHubRepos", "listVercelProjects"), plan("done", "done")];
    expect(progressGuard(run, focused)).toBeNull();
  });

  it("does not force past a failed, blocked or approval-waiting plan", () => {
    expect(progressGuard([plan("pending"), call("listGitHubRepos"), plan("failed")], focused)).toBeNull();
    expect(progressGuard([plan("pending"), call("listGitHubRepos"), plan("blocked")], focused)).toBeNull();
    expect(progressGuard([plan("pending"), call("listGitHubRepos"), plan("needs_approval")], focused)).toBeNull();
  });
});

describe("normal runs are left alone", () => {
  it("plan + tool, multiple tools in one step, and tools without a plan", () => {
    expect(progressGuard([plan("pending"), call("listGitHubRepos")], focused)).toBeNull();
    expect(progressGuard([call("listGitHubRepos", "listVercelProjects", "listN8nWorkflows")], focused)).toBeNull();
    expect(progressGuard([call("listGitHubRepos")], focused)).toBeNull();
  });

  it("a tool that failed still counts as the step having run; the plan decides what comes next", () => {
    const run = [plan("pending", "pending"), call("listVercelProjects"), plan("failed", "pending")];
    // one step failed, another is still open: keep going with the remaining work
    expect(progressGuard(run, focused)).toEqual({ activeTools: real, toolChoice: "required" });
  });
});

describe("bounds", () => {
  it("stops forcing after MAX_FORCED_STEPS forced steps (no endless plan/tool cycle)", () => {
    const run: Array<{ toolCalls: { toolName: string }[]; toolResults: { toolName: string; output: unknown }[] }> = [];
    for (let i = 0; i < MAX_FORCED_STEPS; i++) {
      run.push(plan("pending"), call("listGitHubRepos"));
    }
    run.push(plan("pending"));
    expect(progressGuard(run, focused)).toBeNull();
  });

  it("never forces an empty tool set", () => {
    expect(progressGuard([], ["showTaskProgress"])).toBeNull();
    expect(progressGuard([plan("pending")], ["showTaskProgress"])).toBeNull();
  });
});

describe("wiring", () => {
  it("only narrowed Agent runs use the guard, inside the existing 16-step cap", () => {
    const route = readFileSync(join(process.cwd(), "app/(chat)/api/chat/route.ts"), "utf8");
    expect(route).toContain("if (!agentAccessAuthorized || !focusedToolNames) return {};");
    expect(route).toContain("progressGuard(");
    expect(route).not.toContain("calledRealTool");
    expect(route).toContain("stopWhen: stepCountIs(agentAccessAuthorized ? 16 : 5)");
  });
});
