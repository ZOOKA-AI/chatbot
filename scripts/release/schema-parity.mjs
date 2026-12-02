#!/usr/bin/env node
/**
 * Read-only schema parity check (Beta, #344).
 *
 * TARGET_URL: a throwaway database in this job where every repo migration was just
 * applied (what the code expects). SOURCE_URL: production, read only.
 * Compares, for the public schema: row-level security flags, policies, functions,
 * indexes, triggers and table grants to the application roles. Prints object names
 * and counts only — never row data. Never writes to SOURCE_URL.
 */
import postgres from "postgres";

const SOURCE_URL = process.env.SOURCE_URL;
const TARGET_URL = process.env.TARGET_URL;
if (!SOURCE_URL || !TARGET_URL) {
  console.error("SOURCE_URL and TARGET_URL are required");
  process.exit(1);
}
const isLocal = (url) => /@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url);
if (!isLocal(TARGET_URL)) {
  console.error("Refusing: TARGET_URL must be the job's local database");
  process.exit(1);
}
const scrub = (text) =>
  String(text)
    .replaceAll(SOURCE_URL, "<source>")
    .replaceAll(TARGET_URL, "<target>")
    .replace(/postgres(ql)?:\/\/[^\s"']+/g, "<connection>");

const ROLES = ["zooka_runtime", "engineer_ro", "anon", "authenticated", "PUBLIC"];

const QUERIES = {
  "row-level security": `
    select c.relname || ' rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity as k
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p')`,
  policies: `
    select tablename || '.' || policyname || ' [' || cmd || '] to ' || array_to_string(roles, ',') as k
    from pg_policies where schemaname = 'public'`,
  functions: `
    select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
           || case when p.prosecdef then ' SECURITY DEFINER' else '' end as k
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
    where n.nspname in ('public', 'app_private') and d.objid is null`,
  indexes: `
    select tablename || '.' || indexname as k from pg_indexes where schemaname = 'public'`,
  triggers: `
    select event_object_table || '.' || trigger_name || ' ' || event_manipulation as k
    from information_schema.triggers where trigger_schema = 'public'`,
  "table grants (app roles)": `
    select table_name || ' ' || grantee || ' ' || privilege_type as k
    from information_schema.role_table_grants
    where table_schema = 'public' and grantee = any($1)`,
};

async function collect(sql) {
  const out = {};
  for (const [name, query] of Object.entries(QUERIES)) {
    const rows = query.includes("$1") ? await sql.unsafe(query, [ROLES]) : await sql.unsafe(query);
    out[name] = new Set(rows.map((r) => r.k));
  }
  return out;
}

const source = postgres(SOURCE_URL, { max: 1, prepare: false, connection: { application_name: "zooka-schema-parity" } });
const target = postgres(TARGET_URL, { max: 1 });
let failed = false;
try {
  const prod = await source.begin("read only", (tx) => collect(tx));
  const repo = await collect(target);
  // Tables that exist in both: differences on tables present only in production
  // (legacy, not created by any migration) are reported separately, not as gaps.
  const tablesBoth = new Set(
    (await target`select tablename from pg_tables where schemaname='public'`).map((r) => r.tablename)
  );
  const onSharedTable = (k) => tablesBoth.has(k.split(/[. ]/)[0]);

  console.log("| object | expected by migrations | in production | missing in production | extra in production |");
  console.log("|---|---|---|---|---|");
  const details = [];
  for (const name of Object.keys(QUERIES)) {
    const expected = repo[name];
    const actual = prod[name];
    const missing = [...expected].filter((k) => !actual.has(k)).sort();
    const extra = [...actual].filter((k) => !expected.has(k) && (name === "functions" || onSharedTable(k))).sort();
    console.log(`| ${name} | ${expected.size} | ${actual.size} | ${missing.length} | ${extra.length} |`);
    if (missing.length) details.push(`\n#### ${name} — expected by the repo, missing in production\n${missing.map((k) => `- ${k}`).join("\n")}`);
    if (extra.length) details.push(`\n#### ${name} — in production, not produced by the repo (on shared tables)\n${extra.slice(0, 60).map((k) => `- ${k}`).join("\n")}${extra.length > 60 ? `\n- … ${extra.length - 60} more` : ""}`);
  }
  console.log(details.join("\n"));
} catch (error) {
  console.error(`parity check failed: ${scrub(error instanceof Error ? error.message : String(error)).split("\n")[0]}`);
  failed = true;
} finally {
  await source.end({ timeout: 5 });
  await target.end({ timeout: 5 });
}
process.exit(failed ? 1 : 0);
