import { expect, it, vi } from "vitest";
import { createRunCode } from "@/lib/ai/tools/run-code";

const { runInComputer, put, settleHold } = vi.hoisted(() => ({
  runInComputer: vi.fn(),
  put: vi.fn(),
  settleHold: vi.fn(),
}));

vi.mock("@vercel/blob", () => ({ put }));
vi.mock("@/lib/app-origin", () => ({
  requestOrigin: async () => "https://zooka.example",
}));
vi.mock("@/lib/computer/runtime", () => ({
  COMPUTER_LIMITS: {
    maxCodeBytes: 8192,
    defaultTimeoutMs: 60_000,
    maxTimeoutMs: 120_000,
  },
  runInComputer,
  vercelSandboxFactory: vi.fn(),
}));
vi.mock("@/lib/computer/metering-store", () => ({
  computerMeteringDeps: () => ({
    holdCredits: async () => ({ ok: true, balance: 99 }),
    settleHold,
    recordCost: vi.fn().mockResolvedValue(undefined),
  }),
}));
vi.mock("@/lib/db/tenant-client", () => ({
  runAfterResponseInTenant: vi.fn(),
}));

it("delivers the existing artifact and marks the charge unconfirmed after a ledger refusal", async () => {
  const organizationId = "11111111-1111-4111-8111-111111111111";
  const pathname = `${organizationId}/computer/run/out.txt`;
  runInComputer.mockResolvedValueOnce({
    ok: true,
    runId: "run",
    exitCode: 0,
    stdout: "42",
    stderr: "",
    skipped: [],
    artifacts: [{ pathname, name: "out.txt", size: 2, sha256: "test-sha" }],
    durationMs: 4200,
  });
  settleHold.mockResolvedValueOnce({
    ok: false,
    reason: "unknown_hold",
    balance: 99,
  });
  const runCode = createRunCode({ organizationId, userId: "user" });

  const result = await runCode.execute?.(
    { language: "python", code: "print(42)" },
    { toolCallId: "code-call", messages: [] }
  );

  expect(runCode.needsApproval).toBe(true);
  expect(result).toMatchObject({
    success: true,
    stdout: "42",
    billingStatus: "unconfirmed",
    creditsCharged: null,
    files: [{ url: `https://zooka.example/api/files/${pathname}` }],
  });
  expect(runInComputer).toHaveBeenCalledOnce();
  expect(settleHold).toHaveBeenCalledOnce();
  expect(put).not.toHaveBeenCalled();
});
