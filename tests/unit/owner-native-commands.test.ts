import { beforeEach, expect, test, vi } from "vitest";

const m = vi.hoisted(() => ({
  scheduler: vi.fn(),
  requireRole: vi.fn(),
  audit: vi.fn(),
  createTask: vi.fn(),
  stopped: vi.fn(),
  record: vi.fn(),
  project: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/platform-role", () => ({
  requirePlatformRole: m.requireRole,
}));
vi.mock("@/lib/blog/store", () => ({ publishPost: vi.fn() }));
vi.mock("@/lib/db/queries", () => ({
  appendAgentMessage: m.audit,
  getAgentHistory: vi.fn(),
  getWorkspaceBilling: vi.fn(),
}));
vi.mock("@/lib/integrations/google-drive/server", () => ({
  isGoogleDriveConfigured: vi.fn(),
}));
vi.mock("@/lib/integrations/live-status", () => ({
  getLiveIntegrationStatus: vi.fn(),
}));
vi.mock("@/lib/media/gateway-image", () => ({ generateStoredImage: vi.fn() }));
vi.mock("@/lib/agents/command-center", () => ({ createTask: m.createTask }));
vi.mock("@/lib/agents/emergency", () => ({
  EMERGENCY_STOP: "EMERGENCY_STOP",
  EMERGENCY_RESUME: "EMERGENCY_RESUME",
  isEmergencyStopped: m.stopped,
  recordEmergency: m.record,
}));
vi.mock("@/lib/agents/run-owned-task", () => ({ runOwnedTask: m.scheduler }));
vi.mock("@/lib/evolution/project", () => ({
  ensureEvolutionProject: m.project,
}));

import { parseCommand, runCommand } from "@/lib/agent/commands";

const owner = {
  organizationId: "ws-a",
  userId: "owner-a",
  role: "owner" as const,
};

beforeEach(() => {
  vi.resetAllMocks();
  m.stopped.mockResolvedValue(false);
  m.project.mockResolvedValue("project-evo");
  m.createTask.mockResolvedValue({ id: "task-1" });
  m.scheduler.mockResolvedValue({ ran: true, succeeded: 1 });
});

test("owner phrases map to the native commands, and cancelling the stop is not read as a stop", () => {
  expect(parseCommand("طوّر نفسك")).toMatchObject({
    kind: "command",
    spec: { id: "agents.evolve" },
  });
  expect(parseCommand("افحص المنصة")).toMatchObject({
    kind: "command",
    spec: { id: "agents.inspect" },
  });
  expect(parseCommand("إيقاف الطوارئ")).toMatchObject({
    kind: "command",
    spec: { id: "agents.stop" },
  });
  expect(parseCommand("الغي إيقاف الطوارئ")).toMatchObject({
    kind: "command",
    spec: { id: "agents.resume" },
  });
});

test("evolve queues a real native job for the evolution tool, Super Admin only", async () => {
  m.requireRole.mockResolvedValue({
    role: "super_admin",
    userId: owner.userId,
  });
  const result = await runCommand({ ...owner, text: "طوّر نفسك" });
  expect(result).toMatchObject({
    ok: true,
    command: "agents.evolve",
    data: { taskId: "task-1", projectId: "project-evo" },
  });
  expect(m.createTask).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      organizationId: "ws-a",
      projectId: "project-evo",
      payload: { tool: "daily_evolution_cycle", projectId: "project-evo" },
    })
  );

  m.createTask.mockClear();
  m.requireRole.mockResolvedValue(null);
  expect(await runCommand({ ...owner, text: "طوّر نفسك" })).toMatchObject({
    ok: false,
    error: "forbidden_role",
  });
  expect(m.createTask).not.toHaveBeenCalled();
});

test("nothing is queued while the emergency stop is on", async () => {
  m.stopped.mockResolvedValue(true);
  expect(await runCommand({ ...owner, text: "افحص المنصة" })).toMatchObject({
    ok: false,
    error: "emergency_stop",
  });
  expect(m.createTask).not.toHaveBeenCalled();
});

test("stop and resume are owner-only, recorded, and refused for an admin", async () => {
  expect(await runCommand({ ...owner, text: "إيقاف الطوارئ" })).toMatchObject({
    ok: true,
    data: { stopped: true },
  });
  expect(m.record).toHaveBeenCalledWith(
    "ws-a",
    "EMERGENCY_STOP",
    expect.stringContaining("owner-a")
  );
  expect(
    await runCommand({ ...owner, role: "admin", text: "استئناف الوكلاء" })
  ).toMatchObject({ ok: false, error: "forbidden_role" });
  expect(m.record).toHaveBeenCalledTimes(1);
});
