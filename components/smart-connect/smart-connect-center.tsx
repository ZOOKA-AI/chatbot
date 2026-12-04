"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useBilling } from "@/components/billing-provider";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { savePendingTask } from "@/lib/agent/pending-task";
import { type ConnectorState, PANEL_STATE_LABELS, type PanelState, panelState } from "@/lib/agent/connector-status";

type ScopeLine = { scope: string; ar: string; en: string; write: boolean };
type Plan = {
  providerId: string;
  method: "oauth" | "api_key" | "webhook" | "mcp";
  connectUrl: string;
  readOnlyConnectUrl: string | null;
  scopes: ScopeLine[];
  readOnlyNote: { ar: string; en: string } | null;
  needsPastedSecret: boolean;
};
type Payload = {
  canTest: boolean;
  stored: { connected: string[]; needsReconnect: string[] };
  executable?: Record<string, string>;
  plans: Plan[];
  templates: { n8n: unknown; mcp: unknown };
};
type Probe = {
  state: ConnectorState;
  code?: string | null;
  httpStatus?: number | null;
  latencyMs?: number | null;
  account?: string | null;
  checkedAt?: string | null;
  error?: string | null;
};

const NAMES: Record<string, string> = {
  github: "GitHub",
  gmail: "Gmail",
  google_drive: "Google Drive",
  google_calendar: "Google Calendar",
  google_ads: "Google Ads",
  n8n: "n8n",
  vercel: "Vercel",
  supabase: "Supabase",
  ryze: "Ryze (MCP)",
};

const METHOD: Record<Plan["method"], { ar: string; en: string }> = {
  oauth: { ar: "تفويض رسمي", en: "OAuth" },
  api_key: { ar: "مفتاح API", en: "API key" },
  webhook: { ar: "Webhook", en: "Webhook" },
  mcp: { ar: "MCP", en: "MCP" },
};

const TONE: Record<PanelState, string> = {
  VERIFIED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  EXECUTABLE: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  CONNECTED: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  AUTH_EXPIRED: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  PERMISSION_DENIED: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  UNSUPPORTED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-300",
  NOT_CONFIGURED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
};

/**
 * Smart Connect: one card per provider with one Connect button whose method (OAuth, API key,
 * webhook, MCP) comes from the server. A stored credential is never shown as working: providers
 * with one are checked live as soon as the list opens, and only a live read shows Verified.
 * Before a consent screen the user sees the scopes it asks for, and a read-only option when the
 * provider has one. From a chat, the request in progress is kept and resumed on return.
 */
export function SmartConnectCenter({ chatId }: { chatId?: string | null }) {
  const { lang } = useBilling();
  const ar = lang === "ar";
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [probes, setProbes] = useState<Record<string, Probe | { forbidden: true }>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [consent, setConsent] = useState<Plan | null>(null);

  const returnTo = chatId ? `/chat/${chatId}` : null;

  useEffect(() => {
    let cancelled = false;
    const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
    fetch(`/api/integrations/smart-connect${query}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: Payload) => {
        if (!cancelled) setData(body);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [returnTo]);

  const test = useCallback(async (provider: string) => {
    setBusy((current) => ({ ...current, [provider]: true }));
    try {
      const response = await fetch(`/api/integrations/${provider}/probe`, { method: "POST", cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        setProbes((current) => ({ ...current, [provider]: { forbidden: true } }));
        return;
      }
      const body = (await response.json().catch(() => null)) as Probe | null;
      if (body?.state) setProbes((current) => ({ ...current, [provider]: body }));
    } finally {
      setBusy((current) => ({ ...current, [provider]: false }));
    }
  }, []);

  // A credential alone is not "connected": check every stored one live, a few at a time.
  useEffect(() => {
    if (!data?.canTest) return;
    const stored = new Set([...data.stored.connected, ...data.stored.needsReconnect]);
    const queue = data.plans.map((plan) => plan.providerId).filter((id) => stored.has(id));
    let index = 0;
    const worker = async () => {
      while (index < queue.length) {
        const provider = queue[index++];
        await test(provider);
      }
    };
    void Promise.all([worker(), worker(), worker()]);
  }, [data, test]);

  const go = useCallback(
    (plan: Plan, url: string) => {
      if (chatId) savePendingTask(chatId, plan.providerId);
      window.location.assign(url);
    },
    [chatId],
  );

  const connect = useCallback(
    (plan: Plan) => {
      if (plan.method === "oauth") {
        setConsent(plan);
        return;
      }
      go(plan, plan.connectUrl);
    },
    [go],
  );

  const copy = useCallback(
    async (value: unknown) => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
        toast({ type: "success", description: ar ? "نُسخ القالب." : "Template copied." });
      } catch {
        toast({ type: "error", description: ar ? "تعذّر النسخ." : "Could not copy." });
      }
    },
    [ar],
  );

  const rows = useMemo(() => data?.plans ?? [], [data]);

  if (loadError) {
    return (
      <p className="text-amber-300 text-sm" role="alert">
        {ar ? "تعذّر تحميل مركز الاتصال." : "Could not load Smart Connect."}
      </p>
    );
  }
  if (!data) {
    return <p className="text-muted-foreground text-sm">{ar ? "جارٍ التحميل…" : "Loading…"}</p>;
  }

  return (
    <div className="flex flex-col gap-3" data-testid="smart-connect-center">
      <ul className="flex flex-col gap-3">
        {rows.map((plan) => {
          const provider = plan.providerId;
          const result = probes[provider];
          const forbidden = Boolean(result && "forbidden" in result);
          const probe = result && !("forbidden" in result) ? result : null;
          const storedState = data.stored.needsReconnect.includes(provider)
            ? "needs_reconnect"
            : data.stored.connected.includes(provider)
              ? "connected"
              : "none";
          const checking = busy[provider] && !probe;
          const state: PanelState = forbidden ? "PERMISSION_DENIED" : panelState({ stored: storedState, probe, executedAt: data.executable?.[provider] ?? null });
          const label = PANEL_STATE_LABELS[state];
          const broken = state === "AUTH_EXPIRED" || state === "PERMISSION_DENIED";
          const setup = state === "NOT_CONFIGURED" || state === "UNSUPPORTED";
          return (
            <li className="rounded-xl border p-3" data-provider={provider} data-state={state} key={provider}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{NAMES[provider] ?? provider}</span>
                  <span className="rounded-md border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {ar ? METHOD[plan.method].ar : METHOD[plan.method].en}
                  </span>
                </div>
                <span className={`rounded-md border px-2 py-0.5 text-[11px] ${TONE[state]}`}>
                  {checking ? (ar ? "جارٍ الفحص الحي…" : "Checking live…") : ar ? label.ar : label.en}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {(setup || broken) && (
                  <Button className="min-h-11" onClick={() => connect(plan)} size="sm">
                    {broken ? (ar ? "إصلاح الاتصال" : "Repair connection") : ar ? "ربط" : "Connect"}
                  </Button>
                )}
                {!setup && !broken && (
                  <Button className="min-h-11" onClick={() => connect(plan)} size="sm" variant="outline">
                    {ar ? "إعادة الربط" : "Reconnect"}
                  </Button>
                )}
                <Button
                  className="min-h-11"
                  disabled={busy[provider] || !data.canTest}
                  onClick={() => test(provider)}
                  size="sm"
                  variant="secondary"
                >
                  {busy[provider] ? (ar ? "جارٍ الفحص…" : "Testing…") : ar ? "اختبار آمن" : "Safe test"}
                </Button>
                <Button
                  aria-expanded={Boolean(open[provider])}
                  className="min-h-11"
                  onClick={() => setOpen((current) => ({ ...current, [provider]: !current[provider] }))}
                  size="sm"
                  variant="ghost"
                >
                  {ar ? "التشخيص" : "Diagnostics"}
                </Button>
                {plan.method === "webhook" && (
                  <Button className="min-h-11" onClick={() => copy(data.templates.n8n)} size="sm" variant="ghost">
                    {ar ? "قالب n8n" : "n8n template"}
                  </Button>
                )}
                {plan.method === "mcp" && (
                  <Button className="min-h-11" onClick={() => copy(data.templates.mcp)} size="sm" variant="ghost">
                    {ar ? "قالب MCP" : "MCP template"}
                  </Button>
                )}
              </div>

              {open[provider] && (
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs" data-testid={`diagnostics-${provider}`}>
                  <dt className="text-muted-foreground">{ar ? "الطريقة" : "Method"}</dt>
                  <dd>{ar ? METHOD[plan.method].ar : METHOD[plan.method].en}</dd>
                  <dt className="text-muted-foreground">{ar ? "الحالة" : "State"}</dt>
                  <dd dir="ltr">{probe?.state ?? state}</dd>
                  <dt className="text-muted-foreground">HTTP</dt>
                  <dd dir="ltr">{probe?.httpStatus ?? "—"}</dd>
                  <dt className="text-muted-foreground">{ar ? "الزمن" : "Latency"}</dt>
                  <dd dir="ltr">{probe?.latencyMs != null ? `${probe.latencyMs} ms` : "—"}</dd>
                  <dt className="text-muted-foreground">{ar ? "الرمز" : "Code"}</dt>
                  <dd dir="ltr">{probe?.code ?? "—"}</dd>
                  <dt className="text-muted-foreground">{ar ? "الحساب" : "Account"}</dt>
                  <dd dir="ltr">{probe?.account ?? "—"}</dd>
                  <dt className="text-muted-foreground">{ar ? "آخر فحص" : "Checked"}</dt>
                  <dd dir="ltr">{probe?.checkedAt ? new Date(probe.checkedAt).toLocaleString() : "—"}</dd>
                  {probe?.error && (
                    <>
                      <dt className="text-muted-foreground">{ar ? "الخطأ" : "Error"}</dt>
                      <dd dir="ltr">{probe.error}</dd>
                    </>
                  )}
                  {!data.canTest && (
                    <dd className="col-span-2 text-muted-foreground">
                      {ar ? "الاختبار الحي متاح لمالك مساحة العمل أو مديرها." : "Live tests are for workspace owners and admins."}
                    </dd>
                  )}
                  {plan.readOnlyNote && <dd className="col-span-2 text-muted-foreground">{ar ? plan.readOnlyNote.ar : plan.readOnlyNote.en}</dd>}
                </dl>
              )}
            </li>
          );
        })}
      </ul>

      <Dialog onOpenChange={(value) => !value && setConsent(null)} open={Boolean(consent)}>
        <DialogContent>
          {consent && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {ar ? `ربط ${NAMES[consent.providerId] ?? consent.providerId}` : `Connect ${NAMES[consent.providerId] ?? consent.providerId}`}
                </DialogTitle>
                <DialogDescription>
                  {ar
                    ? "ستنتقل إلى شاشة التفويض الرسمية للمزود. هذه الصلاحيات التي ستطلبها، ولن نوسّعها لاحقاً دون طلب جديد منك:"
                    : "You will go to the provider's official consent screen. These are the permissions it asks for; they are never widened without a new request from you:"}
                </DialogDescription>
              </DialogHeader>
              <ul className="flex flex-col gap-1 text-sm">
                {consent.scopes.length === 0 && (
                  <li className="text-muted-foreground">{ar ? "تُحدَّد على شاشة المزود." : "Set on the provider's screen."}</li>
                )}
                {consent.scopes.map((line) => (
                  <li className="flex items-center justify-between gap-2" key={line.scope}>
                    <span>{ar ? line.ar : line.en}</span>
                    <span className={`rounded border px-1.5 text-[10px] ${line.write ? "border-amber-500/40 text-amber-300" : "border-emerald-500/40 text-emerald-300"}`}>
                      {line.write ? (ar ? "كتابة" : "write") : ar ? "قراءة" : "read"}
                    </span>
                  </li>
                ))}
              </ul>
              {consent.readOnlyNote && <p className="text-muted-foreground text-xs">{ar ? consent.readOnlyNote.ar : consent.readOnlyNote.en}</p>}
              <DialogFooter className="flex-col gap-2 sm:flex-row">
                {consent.readOnlyConnectUrl && (
                  <Button className="min-h-11" onClick={() => go(consent, consent.readOnlyConnectUrl as string)} variant="outline">
                    {ar ? "قراءة فقط" : "Read only"}
                  </Button>
                )}
                <Button className="min-h-11" onClick={() => go(consent, consent.connectUrl)}>
                  {ar ? "متابعة إلى شاشة التفويض" : "Continue to consent screen"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
