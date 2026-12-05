import "server-only";

/**
 * One structured line per run, so the outcome of the daily cycle can be verified from runtime
 * logs without reading the database. A typed projection: ids, the worker's own lifecycle status,
 * and an error *code* from a fixed allowlist. No exception text ever reaches the log, so database,
 * provider or credential details cannot leak through it.
 */
const RUN_STATUSES = new Set(["blocked", "cancelled", "completed", "failed", "rejected", "succeeded"]);
const RUN_ERROR_CODES = new Set([
  "cancelled_during_execution",
  "emergency_stop",
  "lease_lost",
  "no_agent_identity",
  "retry_limit_reached",
  "stored_probe_mismatch",
  "task_has_no_tool",
  "task_not_found",
  "task_settled_before_report",
  "tool_not_assigned",
  "tool_not_authorized",
]);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function safeId(value: unknown): string | null {
  return typeof value === "string" && ID.test(value) ? value : null;
}

export type SchedulerRunLog = {
  msg: "scheduler.run";
  outcome: "ok" | "error";
  evolution?: { organizationId: string | null; status: string; taskId: string | null }[];
  recovered?: number;
  runs?: { taskId: string | null; status: string; error: string | null }[];
  platformPass?: boolean;
  error?: string;
};

/** Projects worker outcomes onto the log contract: unknown statuses and errors become fixed codes. */
export function projectRuns(runs: unknown[]): NonNullable<SchedulerRunLog["runs"]> {
  return runs.map((run) => {
    const value = (run ?? {}) as Record<string, unknown>;
    const status = typeof value.status === "string" && RUN_STATUSES.has(value.status) ? value.status : "unknown";
    const error =
      value.error == null
        ? null
        : typeof value.error === "string" && RUN_ERROR_CODES.has(value.error)
          ? value.error
          : "run_failed";
    return { taskId: safeId(value.taskId), status, error };
  });
}

