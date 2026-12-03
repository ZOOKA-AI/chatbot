import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/lib/db/queries";
import { agentDecision } from "@/lib/db/schema";

/**
 * Emergency stop, per workspace.
 *
 * The owner asked for one switch that stops external work without deleting anything. The switch is a
 * decision row, not a new table: the decision log already exists and the latest row is the current
 * state. Stop and resume are both recorded, so the trail shows who stopped what and when.
 *
 * Every read and write is scoped to one organisation. A workspace admin (a customer included) can
 * stop and resume only their own workspace's agents; nothing here can freeze another tenant.
 * The commercial site is not affected: this only gates agent task creation and claiming.
 */
export const EMERGENCY_STOP = "EMERGENCY_STOP";
export const EMERGENCY_RESUME = "EMERGENCY_RESUME";
/** Prepended to a blocked task's evidence; the original evidence follows after a newline. */
export const EMERGENCY_EVIDENCE_PREFIX = "emergency_stop:";

export async function isEmergencyStopped(
  organizationId: string
): Promise<boolean> {
  const [latest] = await db
    .select({ state: agentDecision.state })
    .from(agentDecision)
    .where(
      and(
        eq(agentDecision.organizationId, organizationId),
        inArray(agentDecision.state, [EMERGENCY_STOP, EMERGENCY_RESUME])
      )
    )
    .orderBy(desc(agentDecision.createdAt))
    .limit(1);

  return latest?.state === EMERGENCY_STOP;
}

export async function recordEmergency(
  organizationId: string,
  state: typeof EMERGENCY_STOP | typeof EMERGENCY_RESUME,
  body: string
): Promise<void> {
  await db
    .insert(agentDecision)
    .values({ title: "Emergency stop", body, state, organizationId });
}

/** One line, so the marker never swallows the original evidence that follows it. */
export function emergencyMarker(reason: string): string {
  return `${EMERGENCY_EVIDENCE_PREFIX} ${reason
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 500)}`;
}
