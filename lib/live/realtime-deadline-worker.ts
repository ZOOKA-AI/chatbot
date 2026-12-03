import "server-only";

import type postgres from "postgres";
import { settleEndedInternalRealtimeCall } from "./realtime-internal-call";
import { REALTIME_PREFERRED_MODEL, realtimeTokenCostMicros } from "./realtime-pricing";
import { totalRealtimeProviderUsage } from "./realtime-provider-usage";
import { hangUpRealtimeCall } from "./realtime-provider";

export function realtimeDeadlineSupervisor(sql: postgres.Sql) {
  return {
    async register(operationId: string, deadlineMs: number) {
      const [row] = await sql`
        UPDATE public."InternalExecutionBudget"
        SET "liveDeadlineAt" = to_timestamp(${deadlineMs}::double precision / 1000)
        WHERE "operationId" = ${operationId}::uuid AND "service" = 'live'
          AND "dispatchStartedAt" IS NOT NULL AND "liveDeadlineAt" IS NULL
        RETURNING "operationId"
      `;
      if (!row) throw new Error("Realtime deadline could not be registered.");
    },
    async attach(operationId: string, callId: string) {
      const [row] = await sql`
        UPDATE public."InternalExecutionBudget" SET "liveCallId" = ${callId}
        WHERE "operationId" = ${operationId}::uuid AND "service" = 'live'
          AND "liveDeadlineAt" IS NOT NULL AND "liveCallId" IS NULL
        RETURNING "operationId"
      `;
      if (!row) throw new Error("Realtime call could not be attached to its deadline.");
    },
  };
}

/** Run from the persistent worker. Failed confirmations remain due for another tick. */
export async function closeDueRealtimeCall(sql: postgres.Sql, apiKey: string, fetcher = fetch) {
  return sql.begin(async (tx) => {
    const [call] = await tx<{ operationId: string; liveCallId: string }[]>`
      SELECT "operationId", "liveCallId" FROM public."InternalExecutionBudget"
      WHERE "service" = 'live' AND "liveCallId" IS NOT NULL AND "liveEndedAt" IS NULL
        AND "liveDeadlineAt" <= clock_timestamp()
      ORDER BY "liveDeadlineAt", "operationId"
      LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    if (!call) return false;

    await hangUpRealtimeCall(call.liveCallId, apiKey, (url, options) =>
      fetcher(url, { ...options, signal: AbortSignal.timeout(5000) })
    );
    await tx`
      UPDATE public."InternalExecutionBudget" SET "liveEndedAt" = clock_timestamp()
      WHERE "operationId" = ${call.operationId}::uuid
    `;
    return true;
  });
}

type ProviderCapture = Parameters<typeof totalRealtimeProviderUsage>[0];

/** Accept only complete, trusted server-side provider usage events, never browser reports. */
export async function reconcileClosedRealtimeCall(
  sql: postgres.Sql,
  callId: string,
  capture: ProviderCapture
) {
  const usage = totalRealtimeProviderUsage(capture);
  if (!usage) return false;

  const [call] = await sql<{ operationId: string }[]>`
    SELECT "operationId" FROM public."InternalExecutionBudget"
    WHERE "service" = 'live' AND "liveCallId" = ${callId} AND "liveEndedAt" IS NOT NULL
  `;
  if (!call) return false;
  return settleEndedInternalRealtimeCall({
    operationId: call.operationId,
    ended: true,
    actualMicros: realtimeTokenCostMicros(REALTIME_PREFERRED_MODEL, usage),
  }, async () => sql);
}

/** Bound each pass so a backlog cannot starve periodic work. */
export async function drainDueRealtimeCalls(closeNext: () => Promise<boolean>): Promise<number> {
  let closed = 0;
  while (closed < 4 && await closeNext()) {
    closed++;
  }
  return closed;
}
