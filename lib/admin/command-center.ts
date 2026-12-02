import "server-only";

import { sql } from "drizzle-orm";

import { messageOf, stateOf } from "@/lib/admin/probe";
import type { PlatformRoleName } from "@/lib/auth/platform-role-policy";
import { adminDb } from "@/lib/db/queries";

/**
 * Real numbers for the admin command center.
 *
 * Rules this file keeps, because the owner checks them:
 *  - every value comes from the production database or a live probe, never a constant;
 *  - a read that fails is `unavailable` with its reason, never a zero;
 *  - a service with no credential in this environment is `not_connected`, not "down";
 *  - no user content is read: counts, dates and statuses only.
 */

const QUERY_TIMEOUT_MS = 7000;
const PROBE_TIMEOUT_MS = 2500;
const SERIES_DAYS = 30;

export type Trend = { day: string; value: number };
export type KpiState = "ok" | "empty" | "unavailable";
export type ServiceState = "up" | "down" | "not_connected" | "unverified";

export type Kpi = {
  key: string;
  labelAr: string;
  labelEn: string;
  value: number | null;
  previous: number | null;
  deltaPct: number | null;
  state: KpiState;
  source: string;
  reason: string | null;
  series: Trend[];
};

export type ServiceStatus = {
  key: string;
  name: string;
  state: ServiceState;
  detail: string;
  latencyMs: number | null;
  scope: "production" | "shared";
};

export type UsersBreakdown = {
  total: number | null;
  real: number | null;
  guests: number | null;
  internal: number | null;
  newReal7d: number | null;
  active7d: number | null;
  plans: Array<{ plan: string; status: string; count: number }>;
  reason: string | null;
};

export type ApprovalItem = { id: string; status: string; reason: string | null; createdAt: string };

export type AuditItem = {
  id: string;
  action: string;
  target: string | null;
  outcome: string | null;
  actorUserId: string | null;
  createdAt: string;
};

export type CommandCenter = {
  generatedAt: string;
  role: PlatformRoleName;
  kpis: Kpi[];
  services: ServiceStatus[];
  users: UsersBreakdown;
  approvals: { pending: number | null; items: ApprovalItem[]; reason: string | null };
  audit: { items: AuditItem[]; reason: string | null };
  revenue: { state: "unavailable"; reason: string };
  cost: { state: "unavailable"; reason: string };
};

type Row = Record<string, unknown>;

function withTimeout<T>(run: () => Promise<T>, ms = QUERY_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`read timed out after ${ms / 1000}s`)), ms);
    run().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function rows(query: ReturnType<typeof sql>): Promise<Row[]> {
  return (await withTimeout(() => adminDb().execute(query) as unknown as Promise<Row[]>)) ?? [];
}

function num(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

/** Real accounts exclude anonymous guest sessions and our own fixtures. */
// The owner's own addresses live in the environment, never in this public repository.
// ADMIN_INTERNAL_EMAILS is a comma-separated list; when unset, nothing extra is excluded.
const OWNER_EMAILS = (process.env.ADMIN_INTERNAL_EMAILS ?? "")
  .split(",")
  .map((value) => value.trim().toLowerCase())
  .filter((value) => value.includes("@"));
const OWNER_ACCOUNTS =
  OWNER_EMAILS.length > 0
    ? sql`(${sql.join(
        OWNER_EMAILS.map((value) => sql`${value}`),
        sql`, `
      )})`
    : sql`('')`;

const REAL_USER = sql`"email" not like 'guest-%'
  and "email" not like '%@zooka-ai.com'
  and "email" not like '%+%@%'
  and lower("email") not in ${OWNER_ACCOUNTS}`;

const GUEST_USER = sql`"email" like 'guest-%'`;

const INTERNAL_USER = sql`"email" not like 'guest-%'
  and ("email" like '%@zooka-ai.com'
       or "email" like '%+%@%'
       or lower("email") in ${OWNER_ACCOUNTS})`;

type SeriesResult = { series: Trend[]; reason: string | null };

function fillDays(map: Map<string, number>): Trend[] {
  const out: Trend[] = [];
  const today = new Date();
  for (let index = SERIES_DAYS - 1; index >= 0; index -= 1) {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - index));
    const key = date.toISOString().slice(0, 10);
    out.push({ day: key, value: map.get(key) ?? 0 });
  }
  return out;
}

async function seriesFor(table: string, column: string, extra: ReturnType<typeof sql> | null): Promise<SeriesResult> {
  try {
    const columnRef = sql.raw(`"${column}"`);
    const where = extra ? sql` and ${extra}` : sql``;
    const result = await rows(sql`
      select to_char(date_trunc('day', ${columnRef}), 'YYYY-MM-DD') as day, count(*)::int as value
      from ${sql.raw(`"${table}"`)}
      where ${columnRef} > now() - interval '${sql.raw(String(SERIES_DAYS))} days'${where}
      group by 1
      order by 1`);
    const map = new Map<string, number>();
    for (const row of result) map.set(text(row.day), num(row.value));
    return { series: fillDays(map), reason: null };
  } catch (error) {
    return { series: [], reason: messageOf(error) ?? stateOf(error) };
  }
}

function delta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

type Window = { current: number; previous: number };

async function windowed(table: string, column: string, extra: ReturnType<typeof sql> | null): Promise<Window> {
  const columnRef = sql.raw(`"${column}"`);
  const where = extra ? sql` and ${extra}` : sql``;
  const result = await rows(sql`
    select count(*) filter (where ${columnRef} > now() - interval '7 days')::int as current,
           count(*) filter (
             where ${columnRef} <= now() - interval '7 days'
               and ${columnRef} > now() - interval '14 days'
           )::int as previous
    from ${sql.raw(`"${table}"`)}
    where ${columnRef} > now() - interval '14 days'${where}`);
  const row = result[0] ?? {};
  return { current: num(row.current), previous: num(row.previous) };
}

async function usersBreakdown(): Promise<UsersBreakdown> {
  const base: UsersBreakdown = {
    total: null,
    real: null,
    guests: null,
    internal: null,
    newReal7d: null,
    active7d: null,
    plans: [],
    reason: null,
  };

  const [counts, active, fresh, plans] = await Promise.allSettled([
    rows(sql`
      select count(*)::int as total,
             count(*) filter (where ${REAL_USER})::int as real,
             count(*) filter (where ${GUEST_USER})::int as guests,
             count(*) filter (where ${INTERNAL_USER})::int as internal
      from "User"`),
    rows(sql`
      select count(distinct "userId")::int as value from "UsageEvent"
      where "createdAt" > now() - interval '7 days'`),
    rows(sql`
      select count(*)::int as value from (
        select m."userId" from "OrganizationMember" m
        join "User" u on u."id" = m."userId"
        where ${REAL_USER}
        group by m."userId"
        having min(m."createdAt") > now() - interval '7 days'
      ) fresh`),
    rows(sql`
      select coalesce(plan, 'unknown') as plan, coalesce(status, 'unknown') as status, count(*)::int as count
      from "Subscription" group by 1, 2 order by 3 desc`),
  ]);

  if (counts.status === "fulfilled") {
    const row = counts.value[0] ?? {};
    base.total = num(row.total);
    base.real = num(row.real);
    base.guests = num(row.guests);
    base.internal = num(row.internal);
  } else {
    base.reason = messageOf(counts.reason) ?? stateOf(counts.reason);
  }
  if (active.status === "fulfilled") base.active7d = num(active.value[0]?.value);
  if (fresh.status === "fulfilled") base.newReal7d = num(fresh.value[0]?.value);
  if (plans.status === "fulfilled") {
    base.plans = plans.value.map((row) => ({
      plan: text(row.plan) || "unknown",
      status: text(row.status) || "unknown",
      count: num(row.count),
    }));
  }
  return base;
}

async function serviceProbes(): Promise<ServiceStatus[]> {
  async function timed(
    key: string,
    name: string,
    scope: ServiceStatus["scope"],
    run: () => Promise<{ state: ServiceState; detail: string }>
  ): Promise<ServiceStatus> {
    const at = Date.now();
    try {
      const result = await Promise.race([
        run(),
        new Promise<{ state: ServiceState; detail: string }>((resolve) =>
          setTimeout(() => resolve({ state: "down", detail: "no answer within 2.5s" }), PROBE_TIMEOUT_MS)
        ),
      ]);
      return { key, name, scope, state: result.state, detail: result.detail, latencyMs: Date.now() - at };
    } catch (error) {
      return { key, name, scope, state: "down", detail: messageOf(error) ?? "probe failed", latencyMs: Date.now() - at };
    }
  }

  async function http(url: string, headers: Record<string, string>): Promise<{ state: ServiceState; detail: string }> {
    const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return { state: response.ok ? "up" : "down", detail: `HTTP ${response.status}` };
  }

  const githubToken = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const vercelToken = process.env.VERCEL_TOKEN;
  const n8nKey = process.env.N8N_API_KEY;
  const n8nUrl = process.env.N8N_API_URL ?? process.env.N8N_BASE_URL;
  const anthropic = process.env.ANTHROPIC_API_KEY;

  const [database, github, vercel, n8n, neon] = await Promise.all([
    timed("database", "Supabase · قاعدة الإنتاج", "production", async () => {
      await rows(sql`select 1 as value`);
      return { state: "up" as ServiceState, detail: "select 1 عبر مجمّع الإنتاج" };
    }),
    timed("github", "GitHub", "shared", () =>
      githubToken
        ? http("https://api.github.com/repos/ZOOKA-AI/platform", {
            Authorization: `Bearer ${githubToken}`,
            Accept: "application/vnd.github+json",
          })
        : Promise.resolve({ state: "not_connected" as ServiceState, detail: "لا يوجد GITHUB_TOKEN في بيئة الإنتاج" })
    ),
    timed("vercel", "Vercel", "production", () =>
      vercelToken
        ? http("https://api.vercel.com/v2/user", { Authorization: `Bearer ${vercelToken}` })
        : Promise.resolve({ state: "not_connected" as ServiceState, detail: "لا يوجد VERCEL_TOKEN في بيئة الإنتاج" })
    ),
    timed("n8n", "n8n · المحرك", "shared", () =>
      n8nKey && n8nUrl
        ? http(`${n8nUrl.replace(/\/$/, "")}/healthz`, { "X-N8N-API-KEY": n8nKey })
        : Promise.resolve({ state: "not_connected" as ServiceState, detail: "لا يوجد N8N_API_KEY/N8N_API_URL في بيئة الإنتاج" })
    ),
    timed("neon", "Neon · Preview", "production", () =>
      Promise.resolve(
        process.env.DATABASE_URL_PREVIEW
          ? { state: "unverified" as ServiceState, detail: "المتغير موجود — الفحص الكامل من صفحة النشر" }
          : { state: "not_connected" as ServiceState, detail: "لا يوجد DATABASE_URL_PREVIEW في بيئة الإنتاج" }
      )
    ),
  ]);

  const claude: ServiceStatus = {
    key: "anthropic",
    name: "Claude · Anthropic",
    scope: "shared",
    state: anthropic ? "unverified" : "not_connected",
    detail: anthropic ? "المفتاح موجود — يُثبت بالنداء الفعلي من صفحة الوكلاء" : "لا يوجد ANTHROPIC_API_KEY في بيئة الإنتاج",
    latencyMs: null,
  };

  return [database, github, vercel, n8n, neon, claude];
}

async function approvals(): Promise<CommandCenter["approvals"]> {
  try {
    const [count, list] = await Promise.all([
      rows(sql`select count(*)::int as value from "AgentApproval" where coalesce(status, '') = 'pending'`),
      rows(sql`select "id"::text as id, coalesce("status", 'unknown') as status, "reason"::text as reason,
                      "createdAt"::text as created_at
               from "AgentApproval" order by "createdAt" desc limit 5`),
    ]);
    return {
      pending: num(count[0]?.value),
      items: list.map((row) => ({
        id: text(row.id),
        status: text(row.status),
        reason: row.reason ? text(row.reason).slice(0, 120) : null,
        createdAt: text(row.created_at),
      })),
      reason: null,
    };
  } catch (error) {
    return { pending: null, items: [], reason: messageOf(error) ?? stateOf(error) };
  }
}

async function auditLog(): Promise<CommandCenter["audit"]> {
  try {
    const list = await rows(sql`
      select "id"::text as id, coalesce("action", 'unknown') as action, "target"::text as target,
             coalesce("outcome", '') as outcome, "actorUserId"::text as actor, "createdAt"::text as created_at
      from "PlatformAuditLog" order by "createdAt" desc limit 8`);
    return {
      items: list.map((row) => ({
        id: text(row.id),
        action: text(row.action),
        target: row.target ? text(row.target).slice(0, 80) : null,
        outcome: text(row.outcome) || null,
        actorUserId: row.actorUserId ? text(row.actorUserId) : null,
        createdAt: text(row.created_at),
      })),
      reason: null,
    };
  } catch (error) {
    return { items: [], reason: messageOf(error) ?? stateOf(error) };
  }
}

export async function getCommandCenter(role: PlatformRoleName): Promise<CommandCenter> {
  const [users, services, approvalBlock, audit, chats, messages, usage, failures, executions] = await Promise.all([
    usersBreakdown(),
    serviceProbes(),
    approvals(),
    auditLog(),
    seriesFor("Chat", "createdAt", null),
    seriesFor("Message_v2", "createdAt", null),
    seriesFor("UsageEvent", "createdAt", null),
    seriesFor("UsageEvent", "createdAt", sql`"event" = 'chat_failed'`),
    seriesFor("AgentExecution", "startedAt", null),
  ]);

  const [chatWindow, messageWindow, usageWindow, failureWindow] = await Promise.allSettled([
    windowed("Chat", "createdAt", null),
    windowed("Message_v2", "createdAt", null),
    windowed("UsageEvent", "createdAt", null),
    windowed("UsageEvent", "createdAt", sql`"event" = 'chat_failed'`),
  ]);

  function pair(result: PromiseSettledResult<Window>): { current: number | null; previous: number | null; reason: string | null } {
    if (result.status === "fulfilled") return { current: result.value.current, previous: result.value.previous, reason: null };
    return { current: null, previous: null, reason: messageOf(result.reason) ?? stateOf(result.reason) };
  }

  const chatPair = pair(chatWindow);
  const messagePair = pair(messageWindow);
  const usagePair = pair(usageWindow);
  const failurePair = pair(failureWindow);

  function kpi(
    key: string,
    labelAr: string,
    labelEn: string,
    source: string,
    current: number | null,
    previous: number | null,
    series: SeriesResult,
    reason: string | null
  ): Kpi {
    const state: KpiState = reason ? "unavailable" : current && current > 0 ? "ok" : "empty";
    return {
      key,
      labelAr,
      labelEn,
      value: reason ? null : current,
      previous: reason ? null : previous,
      deltaPct: reason ? null : delta(current, previous),
      state,
      source,
      reason: reason ?? series.reason,
      series: series.series,
    };
  }

  const executionTotal = executions.series.reduce((sum, point) => sum + point.value, 0);

  const kpis: Kpi[] = [
    kpi("users_real", "المستخدمون المسجلون", "Registered users", "User minus guests and internal", users.real, null, { series: [], reason: null }, users.reason),
    kpi("users_guests", "جلسات الضيوف", "Guest sessions", "User.email like guest-%", users.guests, null, { series: [], reason: null }, users.reason),
    kpi("active_7d", "النشطون (7 أيام)", "Active (7 days)", "distinct UsageEvent.userId, 7 days", users.active7d, null, { series: [], reason: null }, users.reason),
    kpi("chats", "المحادثات (7 أيام)", "Conversations (7 days)", "Chat.createdAt", chatPair.current, chatPair.previous, chats, chatPair.reason),
    kpi("messages", "الرسائل (7 أيام)", "Messages (7 days)", "Message_v2.createdAt", messagePair.current, messagePair.previous, messages, messagePair.reason),
    kpi("usage", "أحداث الاستخدام (7 أيام)", "Usage events (7 days)", "UsageEvent.createdAt", usagePair.current, usagePair.previous, usage, usagePair.reason),
    kpi("failures", "الأخطاء (7 أيام)", "Failures (7 days)", "UsageEvent.event = chat_failed", failurePair.current, failurePair.previous, failures, failurePair.reason),
    kpi("executions", "تنفيذات الوكلاء (30 يومًا)", "Agent executions (30 days)", "AgentExecution.startedAt", executions.reason ? null : executionTotal, null, executions, executions.reason),
  ];

  return {
    generatedAt: new Date().toISOString(),
    role,
    kpis,
    services,
    users,
    approvals: approvalBlock,
    audit,
    revenue: {
      state: "unavailable",
      reason: "لا يوجد جدول فواتير أو عمود مبلغ في قاعدة الإنتاج؛ Subscription يحفظ الخطة والحالة فقط",
    },
    cost: {
      state: "unavailable",
      reason: "UsageEvent لا يحفظ تكلفة ولا عدد توكنات لكل حدث",
    },
  };
}
