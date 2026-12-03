import type postgres from "postgres";
import { expect, test, vi } from "vitest";
import { closeDueRealtimeCall, drainDueRealtimeCalls, reconcileClosedRealtimeCall } from "@/lib/live/realtime-deadline-worker";

import { projectRealtimeProviderUsageEvent } from "@/lib/live/realtime-provider-usage";

const { settle } = vi.hoisted(() => ({ settle: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/internal-budget-client", () => ({ internalBudgetConnection: vi.fn() }));
vi.mock("@/lib/saas/internal-execution-budget", () => ({
  reserveInternalExecution: vi.fn(),
  claimInternalExecutionDispatch: vi.fn(),
  settleInternalExecution: settle,
}));

test("marks a due call ended only after provider confirmation", async () => {
  const tx = vi.fn().mockResolvedValueOnce([{ operationId: "operation", liveCallId: "rtc_test" }]);
  const sql = { begin: (work: (client: typeof tx) => unknown) => work(tx) } as unknown as postgres.Sql;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(closeDueRealtimeCall(sql, "fixture", fetcher)).rejects.toThrow("hangup failed");
  expect(tx).toHaveBeenCalledTimes(1);

  tx.mockResolvedValueOnce([{ operationId: "operation", liveCallId: "rtc_test" }]);
  fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(closeDueRealtimeCall(sql, "fixture", fetcher)).resolves.toBe(true);
  expect(tx).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls[1][0]).toBe("https://api.openai.com/v1/realtime/calls/rtc_test/hangup");
});

test("prices trusted final usage only for a recorded, closed call", async () => {
  const sql = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ operationId: "operation" }]);
  const connection = sql as unknown as postgres.Sql;
  const events = [
    { type: "response.created", response: { id: "resp_1" } },
    { type: "response.done", response: { id: "resp_1", usage: {
      input_tokens: 1000, output_tokens: 500,
      input_token_details: { audio_tokens: 1000 },
      output_token_details: { audio_tokens: 500 },
    } } },
  ].flatMap((item) => projectRealtimeProviderUsageEvent(item) ?? []);
  const complete = { complete: true, events };
  await expect(reconcileClosedRealtimeCall(connection, "rtc_test", { complete: false, events })).resolves.toBe(false);
  expect(sql).not.toHaveBeenCalled();
  settle.mockResolvedValue(true);
  await expect(reconcileClosedRealtimeCall(connection, "rtc_test", complete)).resolves.toBe(false);
  expect(settle).not.toHaveBeenCalled();
  await expect(reconcileClosedRealtimeCall(connection, "rtc_test", complete)).resolves.toBe(true);
  expect(settle).toHaveBeenCalledWith(connection, {
    operationId: "operation", ended: true, actualMicros: 20_000,
  });
});

test("bounds the closure backlog per pass and stops at an empty queue", async () => {
  const backlog = vi.fn(async () => true);
  await expect(drainDueRealtimeCalls(backlog)).resolves.toBe(4);
  expect(backlog).toHaveBeenCalledTimes(4);
  const shortQueue = vi.fn<() => Promise<boolean>>()
    .mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await expect(drainDueRealtimeCalls(shortQueue)).resolves.toBe(1);
  expect(shortQueue).toHaveBeenCalledTimes(2);
});
