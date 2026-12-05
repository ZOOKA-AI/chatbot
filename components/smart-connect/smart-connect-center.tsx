"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TokenConnectionControl } from "@/components/token-connection-control";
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
  /** consent: provider approval page · shop: store name, then approval · token: paste a key · advanced: full settings. */
  action?: "consent" | "shop" | "token" | "advanced";
  name?: string | null;
  nameAr?: string | null;
  description?: string | null;
  descriptionAr?: string | null;
  category?: string;
  tokenHint?: { ar: string; en: string; docsUrl: string } | null;
  guide?: {
    credential: { ar: string; en: string };
    prerequisites: { ar: string; en: string }[];
    steps: { ar: string; en: string }[];
  } | null;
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

const CATEGORIES: Record<string, { ar: string; en: string }> = {
  communication: { ar: "التواصل", en: "Communication" },
  social: { ar: "التواصل الاجتماعي", en: "Social" },
  ads: { ar: "الإعلانات", en: "Advertising" },
  dev: { ar: "التطوير", en: "Developer" },
  storage: { ar: "التخزين", en: "Storage" },
  productivity: { ar: "الإنتاجية", en: "Productivity" },
  finance: { ar: "المالية", en: "Finance" },
  travel: { ar: "السفر", en: "Travel" },
  automation: { ar: "الأتمتة", en: "Automation" },
  geo: { ar: "الخرائط", en: "Maps" },
  listing: { ar: "الملف التجاري", en: "Business listing" },
  commerce: { ar: "المتاجر", en: "Commerce" },
};

function initials(name: string) {
  return name.replace(/[^A-Za-z0-9 ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";
}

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
export function SmartConnectCenter({ chatId, lang: pageLang }: { chatId?: string | null; lang?: "ar" | "en" }) {
  const { lang: billingLang } = useBilling();
  // The page passes the language it rendered in, so the directory never mixes Arabic and English.
  const lang = pageLang ?? billingLang;
  const ar = lang === "ar";
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [probes, setProbes] = useState<Record<string, Probe | { forbidden: true }>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [consent, setConsent] = useState<Plan | null>(null);
  const [tokenFor, setTokenFor] = useState<Plan | null>(null);
  const [shopFor, setShopFor] = useState<Plan | null>(null);
  const [shop, setShop] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("all");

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
      if (plan.action === "shop") {
        setShopFor(plan);
        return;
      }
      if (plan.action === "token") {
        setTokenFor(plan);
        return;
      }
      if (plan.action === "advanced") {
        go(plan, `/settings/integrations?advanced=1#${plan.providerId}`);
        return;
      }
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

  const displayName = useCallback(
    (plan: Plan) => (ar ? plan.nameAr : plan.name) ?? NAMES[plan.providerId] ?? plan.providerId,
    [ar],
  );

  const stateOf = useCallback(
    (plan: Plan): PanelState => {
      if (!data) return "NOT_CONFIGURED";
      const result = probes[plan.providerId];
      if (result && "forbidden" in result) return "PERMISSION_DENIED";
      const storedState = data.stored.needsReconnect.includes(plan.providerId)
        ? "needs_reconnect"
        : data.stored.connected.includes(plan.providerId)
          ? "connected"
          : "none";
      return panelState({ stored: storedState, probe: result ?? null, executedAt: data.executable?.[plan.providerId] ?? null });
    },
    [data, probes],
  );

  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const plan of data?.plans ?? []) if (plan.category) seen.add(plan.category);
    return [...seen];
  }, [data]);

  const rows = useMemo(() => {
    const all = data?.plans ?? [];
    const needle = query.trim().toLowerCase();
    const rank = (plan: Plan) => {
      const state = stateOf(plan);
      if (state === "AUTH_EXPIRED" || state === "PERMISSION_DENIED") return 0;
      if (state === "VERIFIED" || state === "EXECUTABLE" || state === "CONNECTED") return 1;
      return 2;
    };
    return all
      .filter((plan) => {
        if (filter === "connected" && rank(plan) === 2) return false;
        if (filter !== "all" && filter !== "connected" && plan.category !== filter) return false;
        if (!needle) return true;
        return [plan.providerId, plan.name, plan.nameAr, plan.description, plan.descriptionAr]
          .some((value) => value?.toLowerCase().includes(needle));
      })
      .map((plan, index) => ({ plan, index }))
      .sort((a, b) => rank(a.plan) - rank(b.plan) || a.index - b.index)
      .map(({ plan }) => plan);
  }, [data, query, filter, stateOf]);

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
    <div className="flex flex-col gap-3" data-testid="smart-connect-center" dir={ar ? "rtl" : "ltr"}>
      <div className="flex flex-col gap-2">
        <input
          aria-label={ar ? "ابحث عن موصل" : "Search connectors"}
          className="bg-background min-h-11 w-full rounded-lg border px-3 text-sm"
          onChange={(event) => setQuery(event.target.value)}
          placeholder={ar ? "ابحث: Shopify، Gmail، إعلانات…" : "Search: Shopify, Gmail, ads…"}
          type="search"
          value={query}
        />
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
          {["all", "connected", ...categories].map((key) => (
            <button
              aria-selected={filter === key}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs ${filter === key ? "bg-foreground text-background" : "text-muted-foreground"}`}
              key={key}
              onClick={() => setFilter(key)}
              role="tab"
              type="button"
            >
              {key === "all" ? (ar ? "الكل" : "All") : key === "connected" ? (ar ? "المتصلة" : "Connected") : ar ? (CATEGORIES[key]?.ar ?? key) : (CATEGORIES[key]?.en ?? key)}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 && (
        <p className="text-muted-foreground text-sm">{ar ? "لا يوجد موصل بهذا الاسم." : "No connector matches."}</p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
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
            <li className="flex flex-col justify-between rounded-xl border p-3" data-provider={provider} data-state={state} key={provider}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-3">
                  <span aria-hidden className="bg-muted flex size-10 shrink-0 items-center justify-center rounded-lg font-semibold text-sm">
                    {initials(plan.name ?? NAMES[provider] ?? provider)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium leading-tight">{displayName(plan)}</p>
                    {(ar ? plan.descriptionAr : plan.description) && (
                      <p className="line-clamp-2 text-muted-foreground text-xs">{ar ? plan.descriptionAr : plan.description}</p>
                    )}
                  </div>
                </div>
                <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] ${TONE[state]}`}>
                  {checking ? (ar ? "جارٍ الفحص الحي…" : "Checking live…") : ar ? label.ar : label.en}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {(setup || broken) && (
                  <Button className="min-h-11" onClick={() => connect(plan)} size="sm">
                    {broken
                      ? ar
                        ? "إصلاح الاتصال"
                        : "Repair connection"
                      : plan.action === "consent" || plan.action === "shop"
                        ? ar
                          ? "ربط بضغطة"
                          : "Connect"
                        : plan.action === "token"
                          ? ar
                            ? "ربط بمفتاح"
                            : "Connect with key"
                          : ar
                            ? "إعداد"
                            : "Set up"}
                  </Button>
                )}
                {!setup && !broken && (
                  <Button className="min-h-11" onClick={() => connect(plan)} size="sm" variant="outline">
                    {ar ? "إعادة الربط" : "Reconnect"}
                  </Button>
                )}
                {!setup && (
                <Button
                  className="min-h-11"
                  disabled={busy[provider] || !data.canTest}
                  onClick={() => test(provider)}
                  size="sm"
                  variant="secondary"
                >
                  {busy[provider] ? (ar ? "جارٍ الفحص…" : "Testing…") : ar ? "اختبار آمن" : "Safe test"}
                </Button>
                )}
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
                  {ar ? `ربط ${displayName(consent)}` : `Connect ${displayName(consent)}`}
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

      <Dialog onOpenChange={(value) => !value && setShopFor(null)} open={Boolean(shopFor)}>
        <DialogContent>
          {shopFor && (
            <>
              <DialogHeader>
                <DialogTitle>{ar ? `ربط ${displayName(shopFor)}` : `Connect ${displayName(shopFor)}`}</DialogTitle>
                <DialogDescription>
                  {ar
                    ? "اكتب اسم متجرك، وستُفتح صفحة الموافقة الرسمية للمتجر. وافق وستعود متصلاً دون نسخ أي مفتاح."
                    : "Type your store name; the store's own approval page opens. Approve and you come back connected, no key to copy."}
                </DialogDescription>
              </DialogHeader>
              <input
                aria-label={ar ? "اسم المتجر" : "Store name"}
                className="bg-background min-h-11 w-full rounded-lg border px-3 text-sm"
                dir="ltr"
                onChange={(event) => setShop(event.target.value)}
                placeholder="mystore.myshopify.com"
                value={shop}
              />
              <ul className="flex flex-col gap-1 text-sm">
                {shopFor.scopes.map((line) => (
                  <li className="flex items-center justify-between gap-2" key={line.scope}>
                    <span>{ar ? line.ar : line.en}</span>
                    <span className="rounded border border-emerald-500/40 px-1.5 text-[10px] text-emerald-300">
                      {line.write ? (ar ? "كتابة" : "write") : ar ? "قراءة" : "read"}
                    </span>
                  </li>
                ))}
              </ul>
              <DialogFooter>
                <Button
                  className="min-h-11"
                  disabled={!shop.trim()}
                  onClick={() => {
                    const back = returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : "";
                    go(shopFor, `/api/integrations/${shopFor.providerId}/connect?shop=${encodeURIComponent(shop.trim())}${back}`);
                  }}
                >
                  {ar ? "متابعة إلى صفحة الموافقة" : "Continue to approval"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={(value) => !value && setTokenFor(null)} open={Boolean(tokenFor)}>
        <DialogContent>
          {tokenFor && (
            <>
              <DialogHeader>
                <DialogTitle>{ar ? `ربط ${displayName(tokenFor)}` : `Connect ${displayName(tokenFor)}`}</DialogTitle>
                <DialogDescription>
                  {ar
                    ? "هذه الخدمة تُربط بمفتاح وصول من حسابك. نتحقق منه بقراءة حية قبل الحفظ، ويُحفظ مشفّراً ولا يظهر في المحادثة."
                    : "This service connects with an access key from your account. It is checked with a live read before saving and stored encrypted, never shown in chat."}
                </DialogDescription>
              </DialogHeader>
              {tokenFor.guide && (
                <div className="flex max-h-56 flex-col gap-2 overflow-y-auto rounded-lg border p-3 text-sm">
                  <p className="font-medium">
                    {ar ? "المطلوب: " : "You need: "}
                    {ar ? tokenFor.guide.credential.ar : tokenFor.guide.credential.en}
                  </p>
                  {tokenFor.guide.prerequisites.length > 0 && (
                    <ul className="list-disc ps-5 text-muted-foreground text-xs">
                      {tokenFor.guide.prerequisites.map((item) => (
                        <li key={item.en}>{ar ? item.ar : item.en}</li>
                      ))}
                    </ul>
                  )}
                  <ol className="list-decimal ps-5 text-xs">
                    {tokenFor.guide.steps.map((step) => (
                      <li className="py-0.5" key={step.en}>
                        {ar ? step.ar : step.en}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <TokenConnectionControl
                canManage={data.canTest}
                label={displayName(tokenFor)}
                lang={ar ? "ar" : "en"}
                provider={tokenFor.providerId}
                tokenHint={tokenFor.tokenHint ? (ar ? tokenFor.tokenHint.ar : tokenFor.tokenHint.en) : ar ? "مفتاح الوصول" : "Access key"}
              />
              <DialogFooter className="flex-col gap-2 sm:flex-row">
                {tokenFor.tokenHint?.docsUrl && (
                  <a className="text-xs underline" href={tokenFor.tokenHint.docsUrl} rel="noreferrer" target="_blank">
                    {ar ? "من أين أحصل على المفتاح؟" : "Where do I get the key?"}
                  </a>
                )}
                <a className="text-xs underline" href={`/settings/integrations?advanced=1#${tokenFor.providerId}`}>
                  {ar ? "الدليل الكامل خطوة بخطوة" : "Full step-by-step guide"}
                </a>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
