"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useBilling } from "@/components/billing-provider";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  type ConnectorState,
  PANEL_PROVIDERS,
  PANEL_STATE_LABELS,
  type PanelState,
  panelState,
  reauthorizationUrl,
} from "@/lib/agent/connector-status";

type Stored = { connected: string[]; needsReconnect: string[] };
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
};

const TONE: Record<PanelState, string> = {
  VERIFIED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  CONNECTED: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  AUTH_EXPIRED: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  PERMISSION_DENIED: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  UNSUPPORTED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-300",
  NOT_CONFIGURED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
};

/**
 * Connector health inside the chat, from the server only: the stored status, and a live identity
 * call on Retry (POST /api/integrations/[provider]/probe, owners and admins). Nothing here is
 * inferred from a model's answer, and VERIFIED appears only after a live read answered.
 */
export function ConnectorStatusPanel({ chatId }: { chatId: string }) {
  const { lang } = useBilling();
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  const [stored, setStored] = useState<Stored | null>(null);
  const [probes, setProbes] = useState<Record<string, Probe | { forbidden: true }>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/integrations/status", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: Stored) => {
        if (!cancelled) setStored(body);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const retry = useCallback(async (provider: string) => {
    setBusy((current) => ({ ...current, [provider]: true }));
    try {
      const response = await fetch(`/api/integrations/${provider}/probe`, { method: "POST", cache: "no-store" });
      if (response.status === 403 || response.status === 401) {
        setProbes((current) => ({ ...current, [provider]: { forbidden: true } }));
        return;
      }
      const body = (await response.json().catch(() => null)) as Probe | null;
      if (body?.state) setProbes((current) => ({ ...current, [provider]: body }));
    } finally {
      setBusy((current) => ({ ...current, [provider]: false }));
    }
  }, []);

  const returnTo = `/chat/${chatId}`;

  return (
    <Sheet onOpenChange={setOpen} open={open}>
      <SheetTrigger asChild>
        <Button className="h-8 px-2" data-testid="connector-status-trigger" variant="outline">
          {ar ? "الموصلات" : "Connectors"}
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md" side={ar ? "left" : "right"}>
        <SheetHeader>
          <SheetTitle>{ar ? "حالة الموصلات" : "Connector status"}</SheetTitle>
          <SheetDescription>
            {ar
              ? "من الخادم مباشرة. «مُتحقق» تعني أن قراءة حية نجحت الآن، لا أن النموذج قال ذلك."
              : "Straight from the server. Verified means a live read succeeded just now, not that the model said so."}
          </SheetDescription>
        </SheetHeader>

        {loadError && (
          <p className="px-4 text-amber-300 text-sm" role="alert">
            {ar ? "تعذّر تحميل حالة الموصلات." : "Could not load connector status."}
          </p>
        )}

        <ul className="flex flex-col gap-3 px-4 pb-6">
          {PANEL_PROVIDERS.map((provider) => {
            const result = probes[provider];
            const forbidden = Boolean(result && "forbidden" in result);
            const probe = result && !("forbidden" in result) ? result : null;
            const storedState = stored?.needsReconnect.includes(provider)
              ? "needs_reconnect"
              : stored?.connected.includes(provider)
                ? "connected"
                : "none";
            const state = forbidden ? "PERMISSION_DENIED" : panelState({ stored: storedState, probe });
            const label = PANEL_STATE_LABELS[state];
            const needsReconnect = state === "AUTH_EXPIRED" || state === "PERMISSION_DENIED" || state === "NOT_CONFIGURED";
            return (
              <li className="rounded-lg border p-3" data-provider={provider} data-state={state} key={provider}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{NAMES[provider] ?? provider}</span>
                  <span className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${TONE[state]}`}>
                    {state} · {ar ? label.ar : label.en}
                  </span>
                </div>
                {probe && (
                  <p className="mt-1 text-muted-foreground text-xs" dir="ltr">
                    HTTP {probe.httpStatus ?? "—"} · {probe.latencyMs ?? "—"} ms · {probe.code ?? "—"}
                    {probe.account ? ` · ${probe.account}` : ""}
                    {probe.checkedAt ? ` · ${new Date(probe.checkedAt).toLocaleTimeString()}` : ""}
                  </p>
                )}
                {forbidden && (
                  <p className="mt-1 text-muted-foreground text-xs">
                    {ar ? "الفحص الحي متاح لمالك مساحة العمل أو مديرها." : "Live checks are for workspace owners and admins."}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button disabled={busy[provider]} onClick={() => retry(provider)} size="sm" variant="secondary">
                    {busy[provider] ? (ar ? "جارٍ الفحص…" : "Checking…") : ar ? "إعادة المحاولة" : "Retry"}
                  </Button>
                  {needsReconnect && (
                    <Button asChild size="sm" variant="outline">
                      <a href={reauthorizationUrl(provider, returnTo)}>{ar ? "إعادة الربط" : "Reconnect"}</a>
                    </Button>
                  )}
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/settings/integrations#${provider}`}>{ar ? "التفاصيل" : "View details"}</Link>
                  </Button>
                  <Button asChild size="sm" variant="ghost">
                    <Link href="/workspace/commander">{ar ? "طلب موافقة" : "Request approval"}</Link>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
