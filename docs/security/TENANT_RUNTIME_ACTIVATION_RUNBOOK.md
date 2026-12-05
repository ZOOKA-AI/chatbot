# Tenant runtime activation runbook

Turns on database-enforced tenant isolation in production: tenant-scoped requests run on the
restricted `zooka_runtime` role (RLS enforced) instead of the owner role (RLS bypassed). This is the
operational half of `TENANT_RUNTIME_CUTOVER_PLAN.md`. Nothing here runs automatically; the owner
executes each step.

## What the code guarantees (tested on every PR by the gate)

| Guarantee | Test |
|---|---|
| Two independent connections on `zooka_runtime` cannot see or write each other's rows | `tenant-real-connection.test.ts` |
| The app's shared `db` handle, inside `runInTenantTransaction`, sees only its own tenant; a direct cross-tenant query by id returns 0 rows | `tenant-db-proxy.test.ts` (seeds two throwaway workspaces) |
| Every tenant transaction refuses a superuser or BYPASSRLS role, so a `DATABASE_URL_TENANT` pointing at the owner fails loudly | `tenant-runtime-guard.test.ts` |
| A production host is refused unless `TENANT_RUNTIME_PRODUCTION_APPROVED=yes`; the primary URL is always refused | `tenant-runtime-guard.test.ts` |
| The runtime role cannot disable RLS, alter tables, or escalate itself | `tenant-scope.test.ts` |

## Preconditions

1. All tenant-table migrations applied to production (use `db-migrate-production.yml` in plan mode).
2. `zooka_runtime` exists in production with `NOSUPERUSER NOBYPASSRLS` and the grants from the
   migrations. Verify in the SQL editor as the owner:
   ```sql
   select rolname, rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = 'zooka_runtime';
   ```
   Expected: `f | f | t`.

## Activation (owner only, one change at a time)

1. **Password for the runtime role.** Generate it in a password manager (never in chat). As the
   owner, in the Supabase SQL editor: `ALTER ROLE zooka_runtime PASSWORD '<generated>';`
2. **Connection string.** Copy the Session pooler string from Supabase (Connect → Session pooler),
   replace the user with `zooka_runtime.<project-ref>` and the password with the generated one.
3. **Preview first.** In Vercel → chatbot → Environment Variables, add to **Preview only**:
   `DATABASE_URL_TENANT=<string>`, `TENANT_RLS_ENABLED=on`, `TENANT_RUNTIME_PRODUCTION_APPROVED=yes`.
   Redeploy a preview and exercise: sign in, open a chat, send a message, open /workspace, agents,
   projects, mail. Check runtime logs for `TenantScopeError`.
4. **Production.** Only after the preview is clean, add the same three variables to Production and
   redeploy. Watch runtime logs for 30 minutes.

## Rollback (seconds, no data change)

Remove `TENANT_RLS_ENABLED` (or set it to `off`) in Production and redeploy. The app returns to the
owner connection exactly as today. No migration and no data is touched by activation or rollback.

## Known limits

- RLS protects the tables that have policies; `tenant-coverage-guard.test.ts` lists the tenant tables
  and fails if a new one ships without a policy.
- A connection that *can* set `app.organization_id` can claim any tenant in SQL; the application sets
  it only from the authenticated session (`commander-rls-policies.test.ts` case 13 states this limit).
