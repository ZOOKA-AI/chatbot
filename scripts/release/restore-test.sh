#!/usr/bin/env bash
# Restore test: read-only dump of production "public" → temporary, isolated
# PostgreSQL container on this runner → integrity checks. The repo and its logs
# are public, so this prints NUMBERS ONLY: every pg_dump/psql message (which can
# contain row values) goes to files that are counted, never printed, and the
# container plus the dump are destroyed at the end. Production is only read.
set -uo pipefail
PROD="$DATABASE_URL"
W=$(mktemp -d); trap 'docker rm -f restore-pg >/dev/null 2>&1; rm -rf "$W"' EXIT
q() { psql "$1" -X -qtA -v ON_ERROR_STOP=1 -c "$2" 2>/dev/null; }

MAJOR=$(q "$PROD" "select current_setting('server_version_num')::int/10000") || { echo "prod_connect=FAIL"; exit 1; }
echo "prod_server_major=$MAJOR"
docker run -d --name restore-pg -e POSTGRES_PASSWORD=restore -p 55432:5432 "pgvector/pgvector:pg$MAJOR" >/dev/null 2>&1 || { echo "temp_pg_start=FAIL"; exit 1; }
TMP="postgresql://postgres:restore@127.0.0.1:55432/postgres"
for i in $(seq 1 30); do q "$TMP" "select 1" >/dev/null && break; sleep 2; done
echo "temp_pg_host=127.0.0.1(isolated container, destroyed at exit)"
# Supabase roles referenced by grants/policies, so policies restore instead of failing.
# Match the production target: Supabase roles, the runtime role, the auth schema
# with uid() (referenced by RLS policies) and the extensions the schema uses.
for r in anon authenticated service_role zooka_runtime; do q "$TMP" "create role $r nologin" >/dev/null; done
q "$TMP" "create schema if not exists auth" >/dev/null
q "$TMP" "create or replace function auth.uid() returns uuid language sql stable as 'select null::uuid'" >/dev/null
q "$TMP" "create or replace function auth.role() returns text language sql stable as 'select null::text'" >/dev/null
q "$TMP" "create extension if not exists vector" >/dev/null
echo "prod_extensions=$(q "$PROD" "select string_agg(extname, ',' order by extname) from pg_extension")"

# Production row counts (exact), read-only.
COUNT_SQL="select coalesce(string_agg(t||'='||n, ' ' order by t),'') from (select c.relname t, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from public.%I', c.relname), false, true, '')))[1]::text::bigint n from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relkind in ('r','p')) x"
q "$PROD" "$COUNT_SQL" > "$W/prod.counts" || { echo "prod_count=FAIL"; exit 1; }

docker run --rm --network host -e PGCONNECT_TIMEOUT=20 "postgres:$MAJOR" \
  pg_dump "$PROD" --schema=public --no-owner --no-privileges --format=custom > "$W/db.dump" 2> "$W/dump.err"
echo "dump_exit=$? dump_bytes=$(stat -c %s "$W/db.dump") dump_messages=$(wc -l < "$W/dump.err")"

docker cp "$W/db.dump" restore-pg:/tmp/db.dump >/dev/null
docker exec restore-pg pg_restore -U postgres -d postgres --no-owner --no-privileges /tmp/db.dump > /dev/null 2> "$W/restore.err"
echo "restore_exit=$? restore_error_lines=$(grep -c 'ERROR' "$W/restore.err")"
# Classify restore errors without printing them (they can carry values).
echo "restore_errors_extension=$(grep -c -i 'extension' "$W/restore.err") restore_errors_constraint=$(grep -c -i -E 'constraint|violates' "$W/restore.err") restore_errors_role_or_policy=$(grep -c -i -E 'role|policy' "$W/restore.err")"
# ERROR lines only (identifiers); DETAIL/CONTEXT lines can hold row values and are never printed.
grep 'ERROR' "$W/restore.err" | sed -E "s/'[^']*'/'<redacted>'/g; s/(syntax for type [a-z]+: ).*/\1<redacted>/; s/^pg_restore: //" | sort | uniq -c | sed 's/^/restore_error: /'
docker exec restore-pg rm -f /tmp/db.dump

q "$TMP" "$COUNT_SQL" > "$W/tmp.counts"
python3 - "$W/prod.counts" "$W/tmp.counts" <<'PY'
import sys
def load(p):
    d={}
    for kv in open(p).read().split():
        k,v=kv.rsplit("=",1); d[k]=int(v)
    return d
a,b=load(sys.argv[1]),load(sys.argv[2])
missing=[t for t in a if t not in b]
diff=[t for t in a if t in b and a[t]!=b[t]]
print(f"tables_prod={len(a)} tables_restored={len(b)} tables_missing={len(missing)} tables_rowcount_mismatch={len(diff)}")
print(f"rows_prod={sum(a.values())} rows_restored={sum(b.get(t,0) for t in a)}")
print("missing_tables=" + ",".join(missing))
print("mismatch_tables=" + ",".join(f"{t}:{a[t]}->{b[t]}" for t in diff))
PY

# Relationship integrity on the restored copy (counts only).
echo "fk_constraints_restored=$(q "$TMP" "select count(*) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' and c.contype='f'")"
echo "fk_constraints_prod=$(q "$PROD" "select count(*) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' and c.contype='f'")"
echo "fk_constraints_not_validated=$(q "$TMP" "select count(*) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' and c.contype='f' and not c.convalidated")"
echo "members_without_user=$(q "$TMP" "select count(*) from \"OrganizationMember\" m left join \"User\" u on u.id=m.\"userId\" where u.id is null")"
echo "members_without_org=$(q "$TMP" "select count(*) from \"OrganizationMember\" m left join \"Organization\" o on o.id=m.\"organizationId\" where o.id is null")"
echo "users_without_membership=$(q "$TMP" "select count(*) from \"User\" u where not exists (select 1 from \"OrganizationMember\" m where m.\"userId\"=u.id)")"
echo "subscriptions_without_org=$(q "$TMP" "select count(*) from \"Subscription\" s left join \"Organization\" o on o.id=s.\"organizationId\" where o.id is null")"
echo "chats_without_user=$(q "$TMP" "select count(*) from \"Chat\" c left join \"User\" u on u.id=c.\"userId\" where u.id is null")"
echo "chats_without_org=$(q "$TMP" "select count(*) from \"Chat\" c left join \"Organization\" o on o.id=c.\"organizationId\" where c.\"organizationId\" is not null and o.id is null")"
echo "messages_without_chat=$(q "$TMP" "select count(*) from \"Message_v2\" m left join \"Chat\" c on c.id=m.\"chatId\" where c.id is null")"
# Credentials survive as hashes, never as plaintext (counts only).
echo "users_with_password=$(q "$TMP" "select count(*) from \"User\" where password is not null") bcrypt_shaped=$(q "$TMP" "select count(*) from \"User\" where password ~ '^\\\$2[aby]\\\$[0-9]{2}\\\$.{53}\$'")"
TOKCOLS=$(q "$TMP" "select string_agg(format('%I.%I',table_name,column_name),' ') from information_schema.columns where table_schema='public' and (column_name ilike '%token%' or column_name ilike '%secret%') and data_type in ('text','character varying','jsonb','json')")
echo "token_like_columns=$(echo "$TOKCOLS" | wc -w)"
PLAIN=0
for tc in $TOKCOLS; do t=${tc%%.*}; c=${tc#*.}
  n=$(q "$TMP" "select count(*) from public.$t where $c::text ~ '(ya29\\.|gh[opsu]_[A-Za-z0-9]{20}|sk-[A-Za-z0-9]{20}|xox[bpa]-|EAA[A-Za-z0-9]{20})'")
  PLAIN=$((PLAIN + ${n:-0}))
done
echo "plaintext_provider_token_patterns=$PLAIN"
echo "restore_test=DONE"
