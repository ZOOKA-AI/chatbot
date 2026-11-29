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
  // Owner-authorized (2026-11-29) read-only membership check of one account in the owner
  // workspace. Email domain only, never the address.
  {
    const ws = "079de964-8d13-4b42-a1e4-c87eac13789a";
    const uid = "8cd88426-0fa1-4045-9a1e-df082624afe5";
    const m = await sql.begin("read only", async (tx) => ({
      member: await tx`select role, "createdAt" from "OrganizationMember" where "organizationId" = ${ws} and "userId" = ${uid}`.catch((e) => [{ role: "query_failed " + String(e.message).slice(0, 60) }]),
      user: await tx`select split_part(email, '@', 2) as domain, "createdAt", "emailVerifiedAt" is not null as verified from "User" where id = ${uid}`.catch(() => []),
      platform: await tx`select role from "PlatformRole" where "userId" = ${uid}`.catch(() => []),
      orgs: await tx`select "organizationId", role from "OrganizationMember" where "userId" = ${uid}`.catch(() => []),
      invites: await tx`select i.role, i."createdAt", i."acceptedAt", i."invitedBy" from "Invitation" i join "User" u on lower(u.email) = lower(i.email) where u.id = ${uid} and i."organizationId" = ${ws}`.catch(() => []),
      members: await tx`select "userId", role from "OrganizationMember" where "organizationId" = ${ws} order by "createdAt"`.catch(() => []),
    }));
    for (const r of m.member) console.log(`member8cd role=${r.role} added=${r.createdAt ? new Date(r.createdAt).toISOString() : "-"}`);
    if (m.member.length === 0) console.log("member8cd not_a_member");
    for (const r of m.user) console.log(`member8cd user domain=${r.domain} created=${r.createdAt ? new Date(r.createdAt).toISOString() : "-"} verified=${r.verified}`);
    console.log(`member8cd platformRoles=${m.platform.map((r) => r.role).join(",") || "none"} orgs=${m.orgs.map((o) => `${String(o.organizationId).slice(0, 8)}:${o.role}`).join(",")}`);
    for (const r of m.invites) console.log(`member8cd invite role=${r.role} created=${new Date(r.createdAt).toISOString()} accepted=${r.acceptedAt ? new Date(r.acceptedAt).toISOString() : "-"} invitedBy=${String(r.invitedBy).slice(0, 8)}`);
    if (m.invites.length === 0) console.log("member8cd no_invitation_record");
    console.log(`member8cd workspaceMembers=${m.members.map((o) => `${String(o.userId).slice(0, 8)}:${o.role}`).join(",")}`);
  }
  const audit = await sql.begin("read only", (tx) => tx`
    SELECT action, outcome, metadata, "createdAt"
    FROM "PlatformAuditLog"
    WHERE action LIKE 'schema.migrate.%'
    ORDER BY "createdAt" DESC
    LIMIT 10`);
  console.log(`== migrate audit rows: ${audit.length}`);
  for (const r of audit) console.log(`audit ${new Date(r.createdAt).toISOString()} action=${r.action} outcome=${r.outcome} metadata=${JSON.stringify(r.metadata)}`);
} finally {
  await sql.end();
}
