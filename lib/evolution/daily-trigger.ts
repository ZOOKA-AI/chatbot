import "server-only";

import { and, eq } from "drizzle-orm";
import { createTask } from "@/lib/agents/command-center";
import { withCommanderScope } from "@/lib/agents/commander-scope";
import { isEmergencyStopped } from "@/lib/agents/emergency";
import * as queriesModule from "@/lib/db/queries";
import { agentTask } from "@/lib/db/schema";
import { commanderActiveDb } from "@/lib/db/tenant-context";
import {
  dubaiDate,
  EVOLUTION_TOOL,
  evolutionTaskTitle,
  evolutionWorkspaces,
} from "@/lib/evolution/daily-cycle";

export { evolutionTaskTitle, evolutionWorkspaces };

import { ensureEvolutionProject } from "@/lib/evolution/project";

export type EnqueueOutcome = {
  organizationId: string;
  status: "queued" | "already_queued" | "stopped" | "error";
  taskId?: string;
  error?: string;
};

/**
 * Queues today's evolution task for each enrolled workspace, at most once per Dubai date. Called by
 * the scheduler cron before its dispatch pass, so the cycle runs on the platform's own clock with no
 * chat session involved. A stopped workspace is skipped, not queued.
 */
export async function enqueueDailyEvolution(
  organizations = evolutionWorkspaces(),
  now: Date = new Date()
): Promise<EnqueueOutcome[]> {
  const date = dubaiDate(now);
  const title = evolutionTaskTitle(date);
  const outcomes: EnqueueOutcome[] = [];

  for (const organizationId of organizations) {
    try {
      const outcome = await withCommanderScope(
        organizationId,
        async (): Promise<EnqueueOutcome> => {
          if (await isEmergencyStopped(organizationId))
            return { organizationId, status: "stopped" };
          const db =
            (commanderActiveDb() as typeof queriesModule.db | null) ??
            queriesModule.db;
          const [existing] = await db
            .select({ id: agentTask.id })
            .from(agentTask)
            .where(
              and(
                eq(agentTask.organizationId, organizationId),
                eq(agentTask.title, title)
              )
            )
            .limit(1);
          if (existing)
            return {
              organizationId,
              status: "already_queued",
              taskId: existing.id,
            };
          const projectId = await ensureEvolutionProject(organizationId);
          const task = await createTask({
            organizationId,
            title,
            instruction:
              "Run the native daily evolution cycle (collect, score, specify) for this workspace.",
            createdBy: "zooka-scheduler",
            projectId,
            payload: { tool: EVOLUTION_TOOL, projectId, date },
          });
          return { organizationId, status: "queued", taskId: task.id };
        }
      );
      outcomes.push(outcome);
    } catch (error) {
      outcomes.push({
        organizationId,
        status: "error",
        error: error instanceof Error ? error.message.slice(0, 120) : "error",
      });
    }
  }
  return outcomes;
}
