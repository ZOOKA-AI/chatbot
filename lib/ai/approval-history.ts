/**
 * Server-bound tool approvals.
 *
 * When the user answers an Approve/Deny prompt, the browser sends the whole
 * conversation back. Trusting that copy would let a client forge history:
 * change a pending call's input, invent an "approved" call the model never
 * proposed, or replay an approval that was already used. So the history is
 * rebuilt from the database, and the client contributes only its decision
 * (approve or deny) for an approval request the server itself stored.
 *
 * A decision is accepted only if the stored part:
 *  - has the same toolCallId and tool type,
 *  - is still in state "approval-requested" (already decided or executed → replay),
 *  - carries the same approval id,
 *  - belongs to a message newer than the approval time limit.
 * Workspace and user binding come from the caller: the persisted messages are
 * read for the caller's workspace, and only the chat owner may decide.
 */

export const APPROVAL_TTL_MS = 30 * 60 * 1000;

const MAX_REASON_LENGTH = 500;

type PersistedMessage = {
  id: string;
  role: string;
  parts: unknown;
  createdAt: Date | string | null | undefined;
};

type Decision = {
  toolCallId: string;
  type: string;
  approvalId: string;
  approved: boolean;
  reason?: string;
};

export type ApprovalRebuild<M> =
  | { ok: true; messages: M[]; decisions: number }
  | {
      ok: false;
      reason: "no_decision" | "unknown_or_used" | "expired" | "malformed";
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function collectDecisions(
  clientMessages: readonly unknown[]
): Decision[] | null {
  const decisions: Decision[] = [];
  for (const message of clientMessages) {
    if (!isRecord(message) || !Array.isArray(message.parts)) continue;
    for (const part of message.parts) {
      if (!isRecord(part) || part.state !== "approval-responded") continue;
      const approval = part.approval;
      if (
        typeof part.type !== "string" ||
        !part.type.startsWith("tool-") ||
        typeof part.toolCallId !== "string" ||
        !isRecord(approval) ||
        typeof approval.id !== "string" ||
        typeof approval.approved !== "boolean"
      ) {
        return null;
      }
      decisions.push({
        toolCallId: part.toolCallId,
        type: part.type,
        approvalId: approval.id,
        approved: approval.approved,
        reason:
          typeof approval.reason === "string"
            ? approval.reason.slice(0, MAX_REASON_LENGTH)
            : undefined,
      });
    }
  }
  return decisions;
}

export function rebuildApprovalHistory<
  M extends { id: string; parts: unknown[] },
>(
  clientMessages: readonly unknown[] | undefined,
  persisted: readonly PersistedMessage[],
  toUiMessages: (rows: PersistedMessage[]) => M[],
  now: Date = new Date()
): ApprovalRebuild<M> {
  const decisions = collectDecisions(clientMessages ?? []);
  if (decisions === null) return { ok: false, reason: "malformed" };
  if (decisions.length === 0) return { ok: false, reason: "no_decision" };

  // Work on a deep copy: the persisted rows stay untouched.
  const rows = structuredClone([...persisted]) as PersistedMessage[];
  const pending = new Map<
    string,
    { part: Record<string, unknown>; createdAt: PersistedMessage["createdAt"] }
  >();
  for (const row of rows) {
    if (row.role !== "assistant" || !Array.isArray(row.parts)) continue;
    for (const part of row.parts) {
      if (
        isRecord(part) &&
        part.state === "approval-requested" &&
        typeof part.toolCallId === "string"
      ) {
        pending.set(part.toolCallId, { part, createdAt: row.createdAt });
      }
    }
  }

  const seen = new Set<string>();
  for (const decision of decisions) {
    if (seen.has(decision.toolCallId))
      return { ok: false, reason: "unknown_or_used" };
    seen.add(decision.toolCallId);
    const stored = pending.get(decision.toolCallId);
    const storedApproval =
      stored && isRecord(stored.part.approval) ? stored.part.approval : null;
    if (
      !stored ||
      stored.part.type !== decision.type ||
      !storedApproval ||
      storedApproval.id !== decision.approvalId
    ) {
      return { ok: false, reason: "unknown_or_used" };
    }
    const createdAt = stored.createdAt ? new Date(stored.createdAt) : null;
    if (
      !createdAt ||
      Number.isNaN(createdAt.getTime()) ||
      now.getTime() - createdAt.getTime() > APPROVAL_TTL_MS
    ) {
      return { ok: false, reason: "expired" };
    }
    stored.part.state = "approval-responded";
    stored.part.approval = {
      id: decision.approvalId,
      approved: decision.approved,
      ...(decision.reason ? { reason: decision.reason } : {}),
    };
  }

  return {
    ok: true,
    messages: toUiMessages(rows),
    decisions: decisions.length,
  };
}
