import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "./queries";
import { runWithCommanderDb } from "./tenant-context";

export const agentExportKeyPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type ExportIdentity = {
  organizationId: string;
  userId: string;
  key: string;
  message: string;
  format: "pdf" | "docx" | "xlsx";
};

const responseHeaders = { "cache-control": "no-store", "content-type": "application/json" };

/** Commit the response with its usage row before acknowledging a successful export. */
export async function withAgentExportReplay(input: ExportIdentity, work: () => Promise<Response>) {
  const key = input.key.toLowerCase();
  const { organizationId, userId } = input;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([input.format, input.message]))
    .digest("hex");

  return db.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT set_config('app.organization_id', ${organizationId}, true),
             set_config('app.user_id', ${userId}, true)
    `);
    const [lock] = await tx.execute<{ acquired: boolean }>(sql`
      SELECT pg_try_advisory_xact_lock(hashtextextended(
        ${`agent-export:${organizationId}:${userId}:${key}`}, 0
      )) AS acquired
    `);
    if (!lock?.acquired) {
      return Response.json({ error: "agent_export_in_progress" }, { status: 409, headers: responseHeaders });
    }
    const [saved] = await tx.execute<{ fingerprint: string; responseBody: string }>(sql`
      SELECT "fingerprint", "responseBody" FROM "AgentExportReplay"
      WHERE "organizationId" = ${organizationId}::uuid AND "userId" = ${userId}::uuid
        AND "requestKey" = ${key}::uuid
    `);
    if (saved) {
      if (saved.fingerprint !== fingerprint) {
        return Response.json({ error: "agent_export_key_conflict" }, { status: 409, headers: responseHeaders });
      }
      return new Response(saved.responseBody, { headers: responseHeaders });
    }

    const response = await runWithCommanderDb(tx, work);
    if (response.ok) {
      const body = await response.clone().text();
      await tx.execute(sql`
        INSERT INTO "AgentExportReplay" ("organizationId", "userId", "requestKey", "fingerprint", "responseBody")
        VALUES (${organizationId}::uuid, ${userId}::uuid, ${key}::uuid, ${fingerprint}, ${body})
      `);
    }
    return response;
  });
}
