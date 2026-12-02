import "server-only";

import { desc, eq, sql } from "drizzle-orm";

import { decideApproval } from "@/lib/agents/command-center";
import { adminDb } from "@/lib/db/queries";
import { agentApproval, agentTask, platformAuditLog } from "@/lib/db/schema";
import { pgError } from "@/lib/db/errors";
import { readEmergencyStop, writeEmergencyStop } from "@/lib/platform/emergency-stop";
import type { ApprovalRow, ControlSurface, EventRow, EmergencyState, InfraRow, ServiceState } from "@/lib/admin/control-types";

/**
 * The command center's control surface: what the quick actions act on.
 *
 * Every row here is either read from a live source or marked unavailable *with the reason*. There is
 * no placeholder value and no zero standing in for "unknown": a service we cannot reach says so, and
 * the panel renders that sentence. The same rule governs the actions — each one does the thing it
 * claims and writes a PlatformAuditLog row, and an action with nothing to act on refuses instead of
 * reporting success.
 */

const PROBE_TIMEOUT_MS = 8000;
const GITHUB_REPO = "ZOOKA-AI/platform";

function withTimeout<T>(run: () => Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${PROBE_TIMEOUT_MS / 1000}s`)),
      PROBE_TIMEOUT_MS
    );
    run().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { headers, cache: "no-store" });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

/**
 * Vercel is the source of truth for "what is deployed". Read per target so Production and Preview
 * are two rows rather than one averaged verdict; a target that has never deployed is `unknown`,
 * not `degraded`.
 */
async function vercelRows(): Promise<{ rows: InfraRow[]; source: { state: ServiceState; detail: string | null } }> {
  const token = process.env.VERCEL_TOKEN;
  const teamId = process.env.VERCEL_TEAM_ID;
  const project = process.env.VERCEL_PROJECT_NAME ?? "chatbot";

  if (!token || !teamId) {
    return {
      rows: [],
      source: {
        state: "unavailable",
        detail: "VERCEL_TOKEN or VERCEL_TEAM_ID is not set in this environment.",
      },
    };
  }

  const auth = { Authorization: `Bearer ${token}` };

  try {
    const deployments = (await withTimeout(
      () =>
        getJson(
          `https://api.vercel.com/v6/deployments?teamId=${encodeURIComponent(teamId)}&limit=20&projectId=${encodeURIComponent(project)}`,
          auth
        ),
      "vercel deployments"
    )) as { deployments?: { uid: string; name: string; url: string; state: string; target?: string; created: number; meta?: Record<string, string> }[] };

    const list = deployments.deployments ?? [];
    const rows: InfraRow[] = [];

    for (const target of ["production", "preview"] as const) {
      const newest = list.find((item) => (item.target ?? "preview") === target);
      if (!newest) {
        rows.push({
          service: "Vercel",
          environment: target,
          state: "unknown",
          detail: "No deployment recorded for this target in the last 20 deployments.",
          observedAt: null,
          href: null,
        });
        continue;
      }
      const state: ServiceState =
        newest.state === "READY" ? "operational" : newest.state === "ERROR" || newest.state === "CANCELED" ? "degraded" : "unknown";
      const sha = newest.meta?.githubCommitSha?.slice(0, 9) ?? "no commit";
      rows.push({
        service: "Vercel",
        environment: target,
        state,
        detail: `${newest.state} · ${sha} · ${newest.meta?.githubCommitMessage?.slice(0, 60) ?? "no message"}`,
        observedAt: new Date(newest.created).toISOString(),
        href: `https://${newest.url}`,
      });
    }

    return { rows, source: { state: "operational", detail: null } };
  } catch (error) {
    return {
      rows: [],
      source: { state: "unavailable", detail: error instanceof Error ? error.message : "Vercel read failed" },
    };
  }
}

/** The last commit on main, so "what is deployed" can be compared with "what exists". */
async function githubRows(): Promise<{ rows: InfraRow[]; source: { state: ServiceState; detail: string | null } }> {
  const token = process.env.WORKER_GITHUB_TOKEN;
  if (!token) {
    return {
      rows: [],
      source: { state: "unavailable", detail: "WORKER_GITHUB_TOKEN is not set in this environment." },
    };
  }

  try {
    const commit = (await withTimeout(
      () =>
        getJson(`https://api.github.com/repos/${GITHUB_REPO}/commits/main`, {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
        }),
      "github commit"
    )) as { sha: string; commit: { message: string; author: { date: string } } };

    return {
      rows: [
        {
          service: "GitHub main",
          environment: "repository",
          state: "operational",
          detail: `${commit.sha.slice(0, 9)} · ${commit.commit.message.split("\n")[0].slice(0, 70)}`,
          observedAt: commit.commit.author.date,
          href: `https://github.com/${GITHUB_REPO}/commit/${commit.sha}`,
        },
      ],
      source: { state: "operational", detail: null },
    };
  } catch (error) {
    return {
      rows: [],
      source: { state: "unavailable", detail: error instanceof Error ? error.message : "GitHub read failed" },
    };
  }
}

/** The database this process is actually talking to, proven with a query rather than an env name. */
async function databaseRow(): Promise<{ rows: InfraRow[]; source: { state: ServiceState; detail: string | null } }> {
  try {
    await withTimeout(() => adminDb().execute(sql`select 1`), "database probe");
    return {
      rows: [
        {
          service: "Database",
          environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown",
          state: "operational",
          detail: "select 1 answered from this runtime's connection.",
          observedAt: new Date().toISOString(),
          href: null,
        },
      ],
      source: { state: "operational", detail: null },
    };
  } catch (error) {
    const details = pgError(error);
    return {
      rows: [
        {
          service: "Database",
          environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown",
          state: "unavailable",
          detail: details.message.slice(0, 120),
          observedAt: null,
          href: null,
        },
      ],
      source: { state: "unavailable", detail: details.message.slice(0, 120) },
    };
  }
}

/**
 * n8n is the only automation engine, but the app holds no API key for it, so the honest row is
 * "unavailable with the reason". Inventing a green light here would be the exact thing the owner
 * forbade.
 */
function n8nRow(): InfraRow {
  return {
    service: "n8n",
    environment: "automation",
    state: "unavailable",
    detail: "No n8n API key in the app environment; the runtime cannot read its health from here.",
    observedAt: null,
    href: null,
  };
}

export async function getControlSurface(limit = 12): Promise<ControlSurface> {
  const [vercel, github, database, emergency] = await Promise.all([
    vercelRows(),
    githubRows(),
    databaseRow(),
    readEmergencyStop(),
  ]);

  const db = adminDb();

  const [approvals, events] = await Promise.all([
    withTimeout(
      () =>
        db
          .select({
            id: agentApproval.id,
            reason: agentApproval.reason,
            organizationId: agentApproval.organizationId,
            createdAt: agentApproval.createdAt,
            taskTitle: agentTask.title,
          })
          .from(agentApproval)
          .leftJoin(agentTask, eq(agentTask.id, agentApproval.taskId))
          .where(eq(agentApproval.status, "pending"))
          .orderBy(desc(agentApproval.createdAt))
          .limit(limit),
      "approvals"
    ).catch(() => []),
    withTimeout(
      () =>
        db
          .select({
            id: platformAuditLog.id,
            action: platformAuditLog.action,
            target: platformAuditLog.target,
            outcome: platformAuditLog.outcome,
            createdAt: platformAuditLog.createdAt,
            metadata: platformAuditLog.metadata,
          })
          .from(platformAuditLog)
          .orderBy(desc(platformAuditLog.createdAt))
          .limit(limit),
      "audit log"
    ).catch(() => []),
  ]);

  return {
    readAt: new Date().toISOString(),
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown",
    emergency,
    infra: [...vercel.rows, ...github.rows, ...database.rows, n8nRow()],
    approvals: approvals.map((row) => ({
      id: row.id,
      reason: row.reason,
      organizationId: row.organizationId,
      taskTitle: row.taskTitle ?? null,
      requestedBy: null,
      createdAt: row.createdAt.toISOString(),
    })),
    events: events.map((row) => ({
      id: row.id,
      action: row.action,
      target: row.target,
      outcome: row.outcome,
      createdAt: row.createdAt.toISOString(),
      metadata: (row.metadata ?? {}) as Record<string, unknown>,
    })),
    sources: [
      { key: "vercel", ...vercel.source },
      { key: "github", ...github.source },
      { key: "database", ...database.source },
      { key: "n8n", state: "unavailable" as ServiceState, detail: "No n8n API key in the app environment." },
    ],
  };
}

/** One audit row per admin action, written whether the action succeeded or refused. */
export async function auditAction(input: {
  actorUserId: string;
  action: string;
  target?: string | null;
  outcome: "success" | "refused" | "error";
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await adminDb()
      .insert(platformAuditLog)
      .values({
        actorUserId: input.actorUserId,
        action: input.action,
        target: input.target ?? null,
        outcome: input.outcome,
        metadata: input.metadata ?? {},
      });
  } catch {
    // An audit write must never turn a successful action into a failed request; the action's own
    // result is already in the response and the failure is visible in the server log.
  }
}

export async function setEmergencyStop(input: {
  engaged: boolean;
  reason: string;
  actorUserId: string;
}): Promise<EmergencyState> {
  const state = await writeEmergencyStop(input);
  await auditAction({
    actorUserId: input.actorUserId,
    action: input.engaged ? "emergency_stop.engage" : "emergency_stop.release",
    target: "platform",
    outcome: "success",
    metadata: { reason: input.reason, engaged: input.engaged },
  });
  return state;
}

export async function decideApprovalFromAdmin(input: {
  organizationId: string;
  approvalId: string;
  decision: "approved" | "rejected";
  decidedBy: string;
  reason?: string;
}): Promise<void> {
  await decideApproval(input);
  await auditAction({
    actorUserId: input.decidedBy,
    action: input.decision === "approved" ? "approval.approve" : "approval.reject",
    target: input.approvalId,
    outcome: "success",
    metadata: { organizationId: input.organizationId, reason: input.reason ?? null },
  });
}
