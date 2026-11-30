import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";

const migration = readFileSync(
  join(process.cwd(), "lib/db/migrations/pending/0075_fk_indexes.sql"),
  "utf8"
);

// Production audit, workflow run 46357444733, job 141644739673.
const auditedKeys = [
  "AgentApproval.taskId",
  "AgentApproval.requestedBy",
  "AgentChannel.createdBy",
  "AgentDecision.taskId",
  "AgentDecision.agentId",
  "AgentDeployment.agentId",
  "AgentExecution.agentId",
  "AgentMessage.organizationId",
  "AgentSchedule.agentId",
  "BrowserSession.projectId,organizationId",
  "BrowserSession.taskId",
  "Document.userId",
  "Invitation.invitedBy",
  "MailAttachment.organizationId",
  "MailDraft.mailAddressId",
  "MailDraft.userId",
  "MailMessage.mailAddressId",
  "Organization.ownerId",
  "PasswordResetToken.userId",
  "ProjectDocument.projectId",
  "Stream.chatId",
  "StudioAsset.projectId,organizationId",
  "StudioAsset.parentAssetId",
  "Suggestion.userId",
  "Suggestion.documentId,documentCreatedAt",
  "TikTokConnection.userId",
  "TikTokPublishEvent.userId",
  "TikTokPublishEvent.organizationId",
  "TikTokPublishJob.userId",
  "TikTokUpload.userId",
  "UsageEvent.userId",
  "Vote_v2.messageId",
  "Vote.messageId",
  "WorkspaceSecret.createdBy",
  "WorkspaceSkill.createdBy",
  "file.uploaded_by",
  "integration_audit.user_id",
].sort();

test("the audited foreign keys have one distinct, concurrent, standalone index each", () => {
  const statements = migration
    .replace(/^--(?!>).*$/gm, "")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);
  const names = new Set<string>();
  const keys: string[] = [];

  for (const statement of statements) {
    const match = /^CREATE INDEX CONCURRENTLY IF NOT EXISTS "(\w+)" ON public\."(\w+)" \((("[\w]+"(?:, )?)+)\);$/.exec(statement);
    assert.ok(match, `not a standalone concurrent index statement: ${statement}`);
    const [, name, table, columns] = match;
    assert.ok(name.length <= 63, `${name} would be truncated by PostgreSQL`);
    assert.ok(!names.has(name), `duplicate index name: ${name}`);
    names.add(name);
    keys.push(`${table}.${columns.replaceAll('"', "").replaceAll(" ", "")}`);
  }

  assert.deepEqual(keys.sort(), auditedKeys);
  assert.equal(new Set(keys).size, keys.length, "duplicate index targets");
});
