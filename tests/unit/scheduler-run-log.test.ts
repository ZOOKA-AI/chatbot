import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SECRET_TEXT = "password=hunter2 host=db.internal.example:5432 sk_live_should_never_log";

const { runOwnedTask, enqueueDailyEvolution, findPreviousPendingEvolution, runScheduler } = vi.hoisted(() => ({
  runOwnedTask: vi.fn(),
  enqueueDailyEvolution: vi.fn(),
  findPreviousPendingEvolution: vi.fn(),
  runScheduler: vi.fn(),
}));

vi.mock("@/lib/agents/run-owned-task", () => ({ runOwnedTask }));
vi.mock("@/lib/evolution/daily-trigger", () => ({ enqueueDailyEvolution, findPreviousPendingEvolution }));
vi.mock("@/lib/evolution/daily-cycle", () => ({ evolutionWorkspaces: () => ["org-a"] }));
vi.mock("@/lib/agents/scheduler", () => ({ runScheduler, schedulerConfig: () => ({ batchSize: 5 }) }));

import { projectRuns } from "@/lib/agents/scheduler-log";

let logs: string[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  logs = [];
  vi.spyOn(console, "info").mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
  vi.stubEnv("CRON_SECRET", "test-only-cron-secret-value");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("scheduler run log", () => {
  it("projects unknown statuses and free-text errors onto fixed codes", () => {
    expect(
      projectRuns([
        { ok: false, taskId: "task_1", status: "rejected", error: "emergency_stop" },
        { ok: false, taskId: "task_2", status: "weird", error: SECRET_TEXT },
        { ok: true, taskId: "bad id; drop table", status: "succeeded" },
      ])
    ).toEqual([
      { taskId: "task_1", status: "rejected", error: "emergency_stop" },
      { taskId: "task_2", status: "unknown", error: "run_failed" },
      { taskId: null, status: "succeeded", error: null },
    ]);
  });

  it("never writes a thrown message to the log, and keeps the worker's rejected status", async () => {
    enqueueDailyEvolution.mockResolvedValue([{ organizationId: "org-a", status: "queued", taskId: "task_1" }]);
    findPreviousPendingEvolution.mockResolvedValue([
      { organizationId: "org-a", status: "pending_recovery", taskId: "task_2" },
    ]);
    runOwnedTask
      .mockResolvedValueOnce({ ok: false, taskId: "task_1", status: "rejected", error: "emergency_stop" })
      .mockRejectedValueOnce(new Error(SECRET_TEXT));
    runScheduler.mockRejectedValue(new Error(SECRET_TEXT));

    const { GET } = await import("@/app/api/agents/scheduler/route");
    await GET(
      new Request("https://app.example.test/api/agents/scheduler", {
        headers: { authorization: "Bearer test-only-cron-secret-value" },
      })
    );

    const line = logs.find((entry) => entry.includes('"scheduler.run"'));
    expect(line).toBeDefined();
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("db.internal");
    expect(line).not.toContain("sk_live");
    const parsed = JSON.parse(line as string);
    expect(parsed.outcome).toBe("error");
    expect(parsed.error).toBe("scheduler_failed");
  });
});
