import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/lib/db/queries";
import { appendAudit } from "@/lib/integrations/catalog";

/**
 * Proof that a connector is EXECUTABLE: a real agent tool on that provider succeeded for this
 * workspace. Recorded in integration_audit (action "tool.success", tool name and execution id
 * only, never the input or output), at most once per provider per instance every 10 minutes.
 */
export const TOOL_SUCCESS_ACTION = "tool.success";
const THROTTLE_MS = 10 * 60_000;
const lastWrite = new Map<string, number>();

export function shouldRecordToolSuccess(workspaceId: string, providerId: string, now: number = Date.now()): boolean {
  const key = `${workspaceId}:${providerId}`;
  const previous = lastWrite.get(key);
  if (previous !== undefined && now - previous < THROTTLE_MS) return false;
  lastWrite.set(key, now);
  return true;
}

export function recordToolSuccess(input: {
  workspaceId: string;
  providerId: string | null;
  userId?: string | null;
  tool: string;
  executionId?: string;
}): void {
  if (!input.providerId || !shouldRecordToolSuccess(input.workspaceId, input.providerId)) return;
  void appendAudit({
    workspaceId: input.workspaceId,
    providerId: input.providerId,
    userId: input.userId ?? null,
    action: TOOL_SUCCESS_ACTION,
    detail: { tool: input.tool, executionId: input.executionId ?? null },
  }).catch(() => undefined);
}

/** Last successful tool run per provider for one workspace, within the last 7 days. */
export async function executableProviders(workspaceId: string): Promise<Record<string, string>> {
  try {
    const rows = (await db.execute(sql`
      select provider, max(created_at) as at
      from integration_audit
      where workspace_id = ${workspaceId}
        and action = ${TOOL_SUCCESS_ACTION}
        and created_at >= now() - interval '7 days'
      group by provider
    `)) as unknown as { provider: string; at: string | Date }[];
    return Object.fromEntries(rows.map((r) => [r.provider, new Date(r.at).toISOString()]));
  } catch {
    return {};
  }
}
