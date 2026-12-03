import "server-only";

import { desc, inArray } from "drizzle-orm";

import { db } from "@/lib/db/queries";
import { agentDecision } from "@/lib/db/schema";

/**
 * Emergency stop.
 *
 * The owner asked for one switch that stops external work without deleting anything. The switch is a
 * decision row, not a new table: the decision log already exists, is append-only in practice, and the
 * latest row is the current state. Stop and resume are both recorded, so the trail shows who stopped
 * what and when.
 *
 * The commercial site is not affected: this only gates agent task creation and claiming.
 */
export const EMERGENCY_STOP = "EMERGENCY_STOP";
export const EMERGENCY_RESUME = "EMERGENCY_RESUME";
export const EMERGENCY_EVIDENCE_PREFIX = "emergency_stop:";

export async function isEmergencyStopped(): Promise<boolean> {
  const [latest] = await db
    .select({ state: agentDecision.state })
    .from(agentDecision)
    .where(inArray(agentDecision.state, [EMERGENCY_STOP, EMERGENCY_RESUME]))
    .orderBy(desc(agentDecision.createdAt))
    .limit(1);

  return latest?.state === EMERGENCY_STOP;
}

export async function recordEmergency(
  state: typeof EMERGENCY_STOP | typeof EMERGENCY_RESUME,
  body: string
): Promise<void> {
  await db.insert(agentDecision).values({ title: "Emergency stop", body, state });
}
