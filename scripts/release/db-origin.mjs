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
