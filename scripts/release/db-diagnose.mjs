// Read-only production diagnosis: who is running, who waits, who blocks. Prints no values,
// only truncated statement text (postgres.js sends parameters separately).
import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const clip = (s) => (s || "").replace(/\s+/g, " ").slice(0, 140);
try {
  const active = await sql`
    select pid, usename, application_name, state, wait_event_type, wait_event,
           extract(epoch from now() - xact_start)::int as xact_s,
           extract(epoch from now() - query_start)::int as query_s,
           left(query, 200) as query
    from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid() and state <> 'idle'
    order by xact_start nulls last limit 40`;
  console.log(`== non-idle sessions: ${active.length}`);
  for (const r of active) console.log(`pid=${r.pid} user=${r.usename} app=${clip(r.application_name)} state=${r.state} wait=${r.wait_event_type ?? "-"}/${r.wait_event ?? "-"} xact=${r.xact_s ?? "-"}s query=${r.query_s ?? "-"}s :: ${clip(r.query)}`);
  const blocked = await sql`
    select a.pid as waiting_pid, pg_blocking_pids(a.pid) as blockers,
           extract(epoch from now() - a.query_start)::int as waiting_s, left(a.query, 200) as query
    from pg_stat_activity a where cardinality(pg_blocking_pids(a.pid)) > 0`;
  console.log(`== blocked sessions: ${blocked.length}`);
  for (const r of blocked) console.log(`waiting_pid=${r.waiting_pid} blockers=${r.blockers} waiting=${r.waiting_s}s :: ${clip(r.query)}`);
  const idleTx = await sql`
    select count(*)::int as n, max(extract(epoch from now() - xact_start))::int as oldest_s
    from pg_stat_activity where state like 'idle in transaction%'`;
  console.log(`== idle in transaction: ${idleTx[0].n} (oldest ${idleTx[0].oldest_s ?? 0}s)`);
  const conns = await sql`select count(*)::int as total, current_setting('max_connections') as max from pg_stat_activity`;
  console.log(`== connections: ${conns[0].total} of max ${conns[0].max}`);
  const timeouts = await sql`select name, setting from pg_settings where name in ('statement_timeout','lock_timeout','idle_in_transaction_session_timeout')`;
  for (const r of timeouts) console.log(`setting ${r.name}=${r.setting}`);
  // Audit trail of /api/admin/migrate, read in a READ ONLY transaction (Postgres refuses any write).
  // Metadata holds step names only (requested / applied / failed); no tokens are ever written there.
  const audit = await sql.begin("read only", (tx) => tx`
    SELECT action, outcome, metadata, "createdAt"
    FROM "PlatformAuditLog"
    WHERE action LIKE 'schema.migrate.%'
    ORDER BY "createdAt" DESC
    LIMIT 10`);
  console.log(`== migrate audit rows: ${audit.length}`);
  // Owner discovery (read-only): platform roles, their workspaces, roles and plans. Emails masked.
  {
    const mask = (e) => (typeof e === "string" && e.includes("@") ? `${e.slice(0, 2)}***@${e.split("@")[1]}` : "-");
    const o = await sql.begin("read only", async (tx) => ({
      roles: await tx`select pr."userId", pr.role, u.email from "PlatformRole" pr join "User" u on u.id = pr."userId" order by pr.role`.catch(() => []),
      members: await tx`select m."userId", m."organizationId", m.role, o.name, s.plan, s.status from "OrganizationMember" m join "Organization" o on o.id = m."organizationId" left join "Subscription" s on s."organizationId" = m."organizationId" where m."userId" in (select "userId" from "PlatformRole") or m."organizationId" in (${process.env.CONNECTOR_ORG_ID ?? null}::uuid, 'd5b2ccbd-341a-4091-b3c2-d1e251394189'::uuid) order by m.role`.catch((e) => [{ name: "query_failed " + String(e.message).slice(0, 60) }]),
      approvals: await tx`select status, count(*)::int as n from "AgentApproval" group by status`.catch(() => []),
    }));
    for (const r of o.roles) console.log(`owner platformRole user=${r.userId} role=${r.role} email=${mask(r.email)}`);
    for (const m of o.members) console.log(`owner member user=${m.userId} org=${m.organizationId} role=${m.role} name=${m.name} plan=${m.plan ?? "-"} status=${m.status ?? "-"}`);
    for (const a of o.approvals) console.log(`owner approvals status=${a.status} n=${a.n}`);
  }
  // Connector evidence for one workspace: which providers hold a credential (names, scopes, dates;
  // never an encrypted column) and the stored results of real connector calls in one chat.
  const connOrg = process.env.CONNECTOR_ORG_ID;
  const connChat = process.env.CONNECTOR_CHAT_ID;
  if (connOrg) {
    const r = await sql.begin("read only", async (tx) => ({
      oauth: await tx`select provider, scopes, "tokenExpiresAt", "updatedAt" from "OAuthConnection" where "organizationId" = ${connOrg} order by provider`,
      google: await tx`select count(*)::int as n, max("updatedAt") as updated from "GoogleDriveConnection" where "organizationId" = ${connOrg}`,
      n8n: await tx`select count(*)::int as n from "N8nConnection" where "organizationId" = ${connOrg}`.catch(() => [{ n: "table missing" }]),
      audit: await tx`select created_at, provider, action, left(coalesce(detail::text, ''), 160) as detail from integration_audit where workspace_id = ${connOrg} and created_at >= now() - interval '3 hours' order by created_at`.catch((e) => [{ provider: "query_failed", action: String(e.message).slice(0, 80) }]),
      tokens: await tx`select provider, status, scopes, expires_at, last_used_at, left(coalesce(last_error, ''), 140) as last_error from integration_connection where workspace_id = ${connOrg} and revoked_at is null order by provider`.catch((e) => [{ provider: "query_failed", status: String(e.message).slice(0, 80) }]),
      parts: connChat ? await tx`select "createdAt", parts from "Message_v2" where "chatId" = ${connChat} and role = 'assistant' order by "createdAt"` : [],
    }));
    for (const o of r.oauth) console.log(`conn oauth provider=${o.provider} scopes=${(o.scopes ?? "").slice(0, 160)} expires=${o.tokenExpiresAt ? new Date(o.tokenExpiresAt).toISOString() : "-"} updated=${new Date(o.updatedAt).toISOString()}`);
    console.log(`conn google rows=${r.google[0].n} updated=${r.google[0].updated ? new Date(r.google[0].updated).toISOString() : "-"}`);
    console.log(`conn n8n rows=${r.n8n[0].n}`);
    for (const x of r.audit) console.log(`conn audit ${x.created_at ? new Date(x.created_at).toISOString() : "-"} provider=${x.provider} action=${x.action} detail=${x.detail ?? ""}`);
    for (const t of r.tokens) console.log(`conn token provider=${t.provider} status=${t.status} scopes=${String(t.scopes ?? "").slice(0, 100)} expires=${t.expires_at ? new Date(t.expires_at).toISOString() : "-"} lastUsed=${t.last_used_at ? new Date(t.last_used_at).toISOString() : "-"} lastError="${t.last_error ?? ""}"`);
    for (const m of r.parts) {
      for (const p of m.parts ?? []) {
        if (!String(p.type).startsWith("tool-")) continue;
        const o = p.output && typeof p.output === "object" ? p.output : {};
        const err = typeof o.error === "string" ? o.error : typeof p.errorText === "string" ? p.errorText : "";
        console.log(`conn call ${new Date(m.createdAt).toISOString()} ${p.type} id=${p.toolCallId ?? "-"} part=${p.state ?? "-"} ok=${o.ok ?? "-"} state=${o.state ?? "-"} code=${o.code ?? "-"} http=${o.httpStatus ?? o.status ?? "-"} provider=${o.providerId ?? (p.input && p.input.providerId) ?? "-"} err="${err.replace(/\s+/g, " ").slice(0, 140)}"`);
      }
    }
  }

  // Tool-availability investigation for one chat (structure + short excerpts only).
  // Acceptance chat: per tool part its state and result shape (counts only, no personal data), and
  // whether any assistant text looks like working notes.
  const accChat = process.env.ACCEPT_CHAT_ID;
  if (accChat) {
    const r = await sql.begin("read only", async (tx) => ({
      chat: await tx`select "organizationId", "userId" from "Chat" where id = ${accChat}`,
      msgs: await tx`select role, parts, "createdAt" from "Message_v2" where "chatId" = ${accChat} order by "createdAt"`,
    }));
    const c = r.chat[0] ?? {};
    console.log(`accept chat org=${c.organizationId} user=${c.userId} messages=${r.msgs.length}`);
    const NOTES = /(I need to call|The user (wants|is asking)|There was an error in the previous turn|Let me think|I should call|my plan)/i;
    r.msgs.forEach((m, i) => {
      if (m.role !== "assistant") return;
      for (const p of m.parts ?? []) {
        if (typeof p.type === "string" && p.type.startsWith("tool-")) {
          const o = p.output ?? {};
          const shape = Object.entries(o).map(([k, v]) => `${k}:${Array.isArray(v) ? `[${v.length}]` : typeof v === "object" && v ? "{}" : typeof v === "string" ? (k.match(/error|state|stage|code/i) ? v.slice(0, 60) : `str${v.length}`) : String(v)}`).join(" ");
          console.log(`accept msg${i} ${p.type} state=${p.state} ${shape}`.slice(0, 300));
        } else if (p.type === "text") {
          console.log(`accept msg${i} text len=${(p.text ?? "").length} notesLike=${NOTES.test(p.text ?? "")}`);
        } else if (p.type === "reasoning") {
          console.log(`accept msg${i} reasoning-part len=${(p.text ?? "").length}`);
        }
      }
    });
  }
  const toolChat = process.env.TOOL_CHAT_ID;
  if (toolChat) {
    const r = await sql.begin("read only", async (tx) => {
      const [c] = await tx`select "organizationId", "userId" from "Chat" where id = ${toolChat}`;
      if (!c) return null;
      const msgs = await tx`select role, parts, "createdAt" from "Message_v2" where "chatId" = ${toolChat} order by "createdAt"`;
      const sub = await tx`select plan, status from "Subscription" where "organizationId" = ${c.organizationId}`;
      const runs = await tx`select coalesce(sum(quantity),0)::int as n from "UsageEvent" where "organizationId" = ${c.organizationId} and event = 'agent_run' and "createdAt" >= date_trunc('month', now())`;
      const role = await tx`select role from "OrganizationMember" where "organizationId" = ${c.organizationId} and "userId" = ${c.userId}`;
      const prole = await tx`select role from "PlatformRole" where "userId" = ${c.userId}`.catch(() => []);
      return { msgs, sub, runs: runs[0].n, role: role[0]?.role ?? null, platformRole: prole[0]?.role ?? null };
    });
    if (!r) console.log("== tool chat: not found");
    else {
      console.log(`== tool chat: workspaceRole=${r.role} platformRole=${r.platformRole} subscription=${JSON.stringify(r.sub)} agentRunsThisMonth=${r.runs}`);
      for (const m of r.msgs) {
        const parts = (m.parts ?? []).map((p) => p.type);
        const text = (m.parts ?? []).filter((p) => p.type === "text").map((p) => p.text).join(" ").replace(/\s+/g, " ");
        console.log(`msg ${new Date(m.createdAt).toISOString()} ${m.role} parts=${JSON.stringify(parts)} text="${text.slice(0, 260)}"`);
      }
    }
  }

  // Chat persistence check for one production chat seen in the logs (ids and counts only, no content).
  const probeChat = process.env.PROBE_CHAT_ID;
  const probeOrg = process.env.PROBE_ORG_ID;
  if (probeChat) {
    const rows = await sql.begin("read only", async (tx) => ({
      chat: await tx`select count(*)::int as n, min("createdAt") as created from "Chat" where id = ${probeChat}`,
      msgs: await tx`select role, count(*)::int as n from "Message_v2" where "chatId" = ${probeChat} group by role order by role`,
      projects: await tx`select "organizationId" = ${probeOrg ?? null}::uuid as same_org, "createdBy" = ${process.env.PROBE_USER_ID ?? null}::uuid as same_user, "createdAt" from "Project" where "createdAt" >= '2026-11-29T06:10:30Z' and "createdAt" < '2026-11-29T06:13:00Z' order by "createdAt"`,
      agentProjects: await tx`select "organizationId" = ${probeOrg ?? ""} as same_org, "createdAt" from "AgentProject" where "createdAt" >= '2026-11-29T06:10:30Z' and "createdAt" < '2026-11-29T06:13:00Z' order by "createdAt"`,
      ledger: await tx`select to_regclass('public."AgentExecution"') is not null as has_ledger`,
    }));
    console.log(`== chat persistence: chat_rows=${rows.chat[0].n} created=${rows.chat[0].created ? new Date(rows.chat[0].created).toISOString() : "-"} messages=${JSON.stringify(rows.msgs)} projects_06_10_to_06_13=${JSON.stringify(rows.projects)} agent_projects=${JSON.stringify(rows.agentProjects)} ${JSON.stringify(rows.ledger)}`);
  }
  for (const r of audit) console.log(`audit ${new Date(r.createdAt).toISOString()} action=${r.action} outcome=${r.outcome} metadata=${JSON.stringify(r.metadata)}`);
} finally {
  await sql.end();
}
