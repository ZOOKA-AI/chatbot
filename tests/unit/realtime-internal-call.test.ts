import { expect, test, vi } from "vitest";
import { openInternalRealtimeCall, settleEndedInternalRealtimeCall } from "@/lib/live/realtime-internal-call";

const { connect, reserve, claim, settle } = vi.hoisted(() => ({
  connect: vi.fn(),
  reserve: vi.fn(),
  claim: vi.fn(),
  settle: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/internal-budget-client", () => ({ internalBudgetConnection: connect }));
vi.mock("@/lib/saas/internal-execution-budget", () => ({
  reserveInternalExecution: reserve,
  claimInternalExecutionDispatch: claim,
  settleInternalExecution: settle,
}));

test("reserves and claims once and registers an end deadline before provider creation", async () => {
  const events: string[] = [];
  connect.mockResolvedValue("finance");
  reserve.mockImplementation(async () => { events.push("reserve"); return "reserved"; });
  claim.mockImplementation(async () => { events.push("claim"); return { deadlineMs: 2000 }; });
  const supervisor = {
    register: vi.fn(async () => { events.push("register"); }),
    attach: vi.fn(async () => { events.push("attach"); }),
  };
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
    events.push("provider");
    return new Response("v=0", { headers: { location: "/v1/realtime/calls/rtc_test" } });
  });
  const input = { operationId: "call-op", offer: "v=0", apiKey: "fixture", maxDurationMs: 1000, reservedMicros: 50 };

  await expect(openInternalRealtimeCall(input, supervisor, { fetcher, now: () => 1000 })).resolves.toBe("v=0");
  expect(events).toEqual(["reserve", "claim", "register", "provider", "attach"]);
  expect(supervisor.register).toHaveBeenCalledWith("call-op", 2000);
  expect(supervisor.attach).toHaveBeenCalledWith("call-op", "rtc_test");

  reserve.mockResolvedValueOnce("duplicate");
  await expect(openInternalRealtimeCall(input, supervisor, { fetcher, now: () => 1000 })).rejects.toThrow("admission denied");
  expect(fetcher).toHaveBeenCalledOnce();
});

test("keeps a reservation open until the end is confirmed", async () => {
  connect.mockResolvedValue("finance");
  settle.mockResolvedValue(true);
  expect(await settleEndedInternalRealtimeCall({ operationId: "call-op", ended: false, actualMicros: 15 })).toBe(false);
  expect(settle).not.toHaveBeenCalled();
  expect(await settleEndedInternalRealtimeCall({ operationId: "call-op", ended: true, actualMicros: 15 })).toBe(true);
  expect(settle).toHaveBeenCalledOnce();
});
