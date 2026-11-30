// Read-only: proves which provider serves the connection, printing no secret.
import postgres from "postgres";
const url = process.env.DATABASE_URL ?? "";
const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
const provider = /\.supabase\.(co|com)$/.test(host) ? "supabase" : /\.neon\.tech$/.test(host) ? "neon" : "other";
const suffix = host.split(".").slice(-3).join(".");
const sql = postgres(url, { max: 1, prepare: false, ssl: "require" });
const [r] = await sql`select current_setting('server_version') as v,
  (select count(*) from pg_namespace where nspname in ('auth','storage','realtime','supabase_functions'))::int as supabase_schemas,
  (select count(*) from pg_extension where extname in ('neon','neon_utils'))::int as neon_ext,
  current_setting('ssl', true) as ssl`;
console.log(`DB_ORIGIN provider_by_host=${provider} host_suffix=${suffix} pg=${r.v} supabase_schemas=${r.supabase_schemas}/4 neon_ext=${r.neon_ext} ssl=${r.ssl}`);
await sql.end();

// ---- Read-only audit: counts and names only, never row data. ----
const audit = postgres(url, { max: 1, prepare: false, ssl: "require" });
const q = async (label, query) => { try { const r = await query; console.log(`AUDIT ${label} ${JSON.stringify(r)}`); } catch (e) { console.log(`AUDIT ${label} ERROR ${e.code ?? ""}`); } };
await q("rls_off_public_tables", audit`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity order by 1`);
await q("rls_on_no_policy", audit`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid=c.oid) order by 1`);
await q("counts", audit`select (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r')::int tables, (select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public')::int policies, (select count(*) from pg_constraint where contype='f' and connamespace='public'::regnamespace)::int fks, (select count(*) from pg_constraint where contype='f' and connamespace='public'::regnamespace and not convalidated)::int fks_not_validated`);
await q("tables_without_owner_column", audit`select t.table_name from information_schema.tables t where t.table_schema='public' and t.table_type='BASE TABLE' and not exists (select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=t.table_name and c.column_name in ('organization_id','organizationId','org_id','workspace_id','workspaceId','user_id','userId')) order by 1`);
await q("fk_without_index", audit`select conrelid::regclass::text tbl, conname from pg_constraint c where contype='f' and connamespace='public'::regnamespace and not exists (select 1 from pg_index i where i.indrelid=c.conrelid and (i.indkey::int2[])[0:array_length(c.conkey,1)-1] @> c.conkey) order by 1 limit 40`);
await q("invalid_indexes", audit`select indexrelid::regclass::text from pg_index where not indisvalid`);
await q("anon_authenticated_grants_public", audit`select grantee, count(*)::int from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') group by 1`);
await q("roles_bypassrls", audit`select rolname from pg_roles where rolbypassrls and rolname not like 'pg_%' and rolname not in ('postgres','supabase_admin','service_role','supabase_replication_admin','supabase_read_only_user','supabase_etl_admin')`);
await q("migrations", audit`select count(*)::int applied, max(created_at)::text last from drizzle.__drizzle_migrations`);
await q("connections", audit`select state, count(*)::int from pg_stat_activity where datname=current_database() group by 1`);
await q("top_seq_scans", audit`select relname, seq_scan, idx_scan, n_live_tup from pg_stat_user_tables where schemaname='public' and n_live_tup>1000 and seq_scan > coalesce(idx_scan,0) order by seq_scan desc limit 8`);
await q("db_size", audit`select pg_size_pretty(pg_database_size(current_database())) size`);
await q("anon_grant_tables", audit`select grantee, table_name, string_agg(privilege_type, ',' order by privilege_type) privs from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') group by 1,2 order by 2,1`);
await q("webhook_bucket_grants", audit`select grantee, string_agg(privilege_type, ',') privs from information_schema.role_table_grants where table_schema='public' and table_name='WebhookRateBucket' group by 1`);
await q("app_roles", audit`select rolname, rolbypassrls, rolsuper from pg_roles where rolname in (current_user, 'engineer_ro', 'authenticator', 'anon', 'authenticated') or rolname like 'zooka%' or rolname like 'app%'`);
await q("current_user", audit`select current_user, session_user`);
await q("migration_tables", audit`select table_schema, table_name from information_schema.tables where table_name ilike '%migration%'`);
await q("engineer_ro_role", audit`select rolcanlogin, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb, rolconnlimit, (select array_agg(b.rolname) from pg_auth_members m join pg_roles b on b.oid=m.roleid where m.member=r.oid) member_of, (select array_agg(c.rolname) from pg_auth_members m join pg_roles c on c.oid=m.member where m.roleid=r.oid) members from pg_roles r where rolname='engineer_ro'`);
await q("engineer_ro_privs", audit`select table_schema, privilege_type, count(*)::int from information_schema.role_table_grants where grantee='engineer_ro' group by 1,2 order by 1,2`);
await q("engineer_ro_schemas", audit`select nspname from pg_namespace where has_schema_privilege('engineer_ro', oid, 'USAGE') and nspname not like 'pg_%' and nspname<>'information_schema'`);
await q("default_acls", audit`select pg_get_userbyid(defaclrole) owner, defaclnamespace::regnamespace::text schema, defaclobjtype, defaclacl::text from pg_default_acl where defaclnamespace='public'::regnamespace`);
await q("security_definer_public", audit`select p.proname, pg_get_userbyid(p.proowner) owner, has_function_privilege('anon', p.oid, 'EXECUTE') anon_exec, p.proconfig::text cfg from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef`);
await q("anon_exec_public_funcs", audit`select count(*)::int from pg_proc p where p.pronamespace='public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE')`);
await q("public_role_table_grants", audit`select table_name, string_agg(privilege_type, ',') from information_schema.role_table_grants where table_schema='public' and grantee='PUBLIC' group by 1`);
await q("sequences_anon", audit`select count(*)::int from information_schema.role_usage_grants where object_schema='public' and grantee in ('anon','authenticated')`);
await audit.end();
