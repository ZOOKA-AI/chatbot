import "server-only";

import { and, desc, eq, like } from "drizzle-orm";

import { withCommanderScope } from "@/lib/agents/commander-scope";
import * as queriesModule from "@/lib/db/queries";
import { agentExecution } from "@/lib/db/schema";
import { commanderActiveDb } from "@/lib/db/tenant-context";

/**
 * When each skill last passed a real run in this workspace.
 *
 * There is no separate skills log: a skill run is an ordinary worker execution
 * (tool `skill_run`), so the existing AgentExecution row, tenant-scoped and
 * audited like every other run, is the record. skill_run prefixes its summary
 * with "[skill-id]", which is what is matched here. Only `succeeded` rows count,
 * so a skill becomes OPERATIONAL only after an execution that actually passed.
 */
export async function lastSkillPasses(
  organizationId: string,
  userId: string | null
): Promise<Map<string, Date>> {
  try {
    return await withCommanderScope(
      organizationId,
      async () => {
        const db = (commanderActiveDb() ??
          queriesModule.db) as typeof queriesModule.db;
        const rows = await db
          .select({
            summary: agentExecution.resultSummary,
            finishedAt: agentExecution.finishedAt,
          })
          .from(agentExecution)
          .where(
            and(
              eq(agentExecution.organizationId, organizationId),
              eq(agentExecution.tool, "skill_run"),
              eq(agentExecution.status, "succeeded"),
              like(agentExecution.resultSummary, "[%]%")
            )
          )
          .orderBy(desc(agentExecution.finishedAt))
          .limit(500);
        const passes = new Map<string, Date>();
        for (const row of rows) {
          const id = row.summary?.match(/^\[([a-z0-9-]+)\]/)?.[1];
          if (id && row.finishedAt && !passes.has(id))
            passes.set(id, row.finishedAt);
        }
        return passes;
      },
      userId
    );
  } catch {
    // Unreadable history means "no recorded pass", never a fabricated one.
    return new Map();
  }
}
