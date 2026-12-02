"use client";

import { useCallback, useEffect, useState } from "react";

import type { ControlSurface, InfraRow, ServiceState } from "@/lib/admin/control-types";

/**
 * The command center's action surface.
 *
 * Every button here calls `/api/admin/control`, which re-checks the platform grant and writes a
 * PlatformAuditLog row. Nothing is optimistic: the panel shows what the server returned, and a
 * source it could not read keeps its own "unavailable" sentence rather than a plausible number.
 */
const MIN_REASON = 8;
const MIN_REJECTION = 4;

const STATE_STYLE: Record<ServiceState, string> = {
  operational: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  degraded: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  unavailable: "border-rose-400/30 bg-rose-400/10 text-rose-300",
  unknown: "border-white/15 bg-white/5 text-white/60",
};

const STATE_LABEL = {
  operational: { ar: "يعمل", en: "operational" },
  degraded: { ar: "متدهور", en: "degraded" },
  unavailable: { ar: "غير متاح", en: "unavailable" },
  unknown: { ar: "غير معروف", en: "unknown" },
} as const;

function timeOf(iso: string | null, lang: "ar" | "en"): string {
  if (!iso) return lang === "ar" ? "غير متاح" : "unavailable";
  return new Date(iso).toLocaleString(lang === "ar" ? "ar-AE" : "en-GB", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Dubai",
  });
}

function Badge({ state, lang }: { state: ServiceState; lang: "ar" | "en" }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] ${STATE_STYLE[state]}`}>
      {lang === "ar" ? STATE_LABEL[state].ar : STATE_LABEL[state].en}
    </span>
  );
}

export function ControlPanel({ lang }: { lang: "ar" | "en" }) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [surface, setSurface] = useState<ControlSurface | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stopOpen, setStopOpen] = useState(false);
  const [stopReason, setStopReason] = useState("");
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [openApproval, setOpenApproval] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/control", { cache: "no-store" });
    if (!response.ok) throw new Error(`read failed (${response.status})`);
    setSurface((await response.json()) as ControlSurface);
  }, []);

  useEffect(() => {
    load().catch((cause: Error) => setError(cause.message));
  }, [load]);

  async function act(key: string, body: Record<string, unknown>, done: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; surface?: ControlSurface };
      if (!response.ok) throw new Error(payload.error ?? `failed (${response.status})`);
      if (payload.surface) setSurface(payload.surface);
      else await load();
      setNotice(done);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "failed");
    } finally {
      setBusy(null);
    }
  }

  const engaged = surface?.emergency.engaged ?? false;

  return (
    <section aria-label={t("مركز الإجراءات السريعة", "Quick actions")} className="space-y-4">
      {engaged ? (
        <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {t("الإيقاف الطارئ مفعّل: تنفيذ الوكلاء متوقف.", "Emergency stop is engaged: agent execution is paused.")}{" "}
          {surface?.emergency.reason ? <span className="text-rose-200/80">({surface.emergency.reason})</span> : null}
        </p>
      ) : null}

      <div className="rounded-xl border border-white/10 bg-[#0f1726] p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">{t("مركز الإجراءات السريعة", "Quick actions")}</h2>
          <p className="font-mono text-[10px] text-white/40">
            {t("آخر قراءة", "read")} {timeOf(surface?.readAt ?? null, lang)} · {surface?.environment ?? "—"}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => act("refresh", { action: "refresh" }, t("حُدّثت البيانات.", "Refreshed."))}
            className="rounded-lg border border-violet-400/30 bg-violet-500/15 px-3 py-2 text-xs text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-50"
          >
            {busy === "refresh" ? t("جارٍ التحديث…", "Refreshing…") : t("تحديث الآن", "Refresh now")}
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => act("resync", { action: "resync" }, t("أُعيدت المزامنة من المصادر.", "Resynced from sources."))}
            className="rounded-lg border border-sky-400/30 bg-sky-500/15 px-3 py-2 text-xs text-sky-100 transition hover:bg-sky-500/25 disabled:opacity-50"
          >
            {busy === "resync" ? t("جارٍ المزامنة…", "Resyncing…") : t("إعادة مزامنة", "Resync")}
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => (engaged ? act("stop", { action: "emergency_stop", engaged: false, reason: stopReason || "released from the command center" }, t("أُطلق الإيقاف.", "Stop released.")) : setStopOpen(true))}
            className="rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-100 transition hover:bg-rose-500/25 disabled:opacity-50"
          >
            {engaged ? t("إطلاق الإيقاف", "Release stop") : t("إيقاف طارئ", "Emergency stop")}
          </button>

          <a
            href="#approvals"
            className="rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-center text-xs text-emerald-100 transition hover:bg-emerald-500/25"
          >
            {t("اعتماد", "Approve")}
          </a>
        </div>

        {stopOpen ? (
          <div className="mt-3 rounded-lg border border-rose-400/30 bg-rose-500/10 p-3">
            <p className="text-xs text-rose-100">
              {t("الإيقاف يمنع تنفيذ الوكلاء فورًا. اكتب السبب (8 أحرف على الأقل) للتأكيد.", "This pauses agent execution immediately. Type a reason (8+ characters) to confirm.")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                value={stopReason}
                onChange={(event) => setStopReason(event.target.value)}
                placeholder={t("سبب الإيقاف", "Reason for stopping")}
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs text-white outline-none focus:border-rose-400/60"
              />
              <button
                type="button"
                disabled={stopReason.trim().length < MIN_REASON || busy !== null}
                onClick={async () => {
                  await act("stop", { action: "emergency_stop", engaged: true, reason: stopReason.trim() }, t("فُعّل الإيقاف الطارئ.", "Emergency stop engaged."));
                  setStopOpen(false);
                }}
                className="rounded-lg bg-rose-500 px-3 py-2 text-xs font-medium text-white disabled:opacity-40"
              >
                {t("تأكيد الإيقاف", "Confirm stop")}
              </button>
              <button type="button" onClick={() => setStopOpen(false)} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/70">
                {t("إلغاء", "Cancel")}
              </button>
            </div>
          </div>
        ) : null}

        {notice ? <p className="mt-2 text-[11px] text-emerald-300">{notice}</p> : null}
        {error ? <p role="alert" className="mt-2 text-[11px] text-rose-300">{error}</p> : null}
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0f1726] p-3">
        <h2 className="mb-3 text-sm font-semibold text-white">{t("حالة البنية والنشر", "Infrastructure and deployment")}</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-start text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-white/35">
              <tr>
                <th className="py-1 text-start">{t("الخدمة", "Service")}</th>
                <th className="py-1 text-start">{t("البيئة", "Environment")}</th>
                <th className="py-1 text-start">{t("الحالة", "State")}</th>
                <th className="py-1 text-start">{t("التفصيل", "Detail")}</th>
                <th className="py-1 text-start">{t("وقت القياس", "Observed")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {(surface?.infra ?? []).map((row: InfraRow, index) => (
                <tr key={`${row.service}-${row.environment}-${index}`} className="align-top">
                  <td className="py-2 pe-2 text-white/85">{row.service}</td>
                  <td className="py-2 pe-2 font-mono text-[10px] text-white/50">{row.environment}</td>
                  <td className="py-2 pe-2"><Badge state={row.state} lang={lang} /></td>
                  <td className="py-2 pe-2 text-white/60">
                    {row.href ? (
                      <a href={row.href} target="_blank" rel="noreferrer" className="underline decoration-white/20 hover:text-white">
                        {row.detail}
                      </a>
                    ) : (
                      row.detail
                    )}
                  </td>
                  <td className="py-2 font-mono text-[10px] text-white/40">{timeOf(row.observedAt, lang)}</td>
                </tr>
              ))}
              {surface && surface.infra.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-3 text-white/50">
                    {t("لا توجد قراءات متاحة. السبب في قائمة المصادر أدناه.", "No readings available. The reason is in the sources list below.")}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        {surface ? (
          <ul className="mt-3 space-y-1 border-t border-white/5 pt-2 text-[10px] text-white/45">
            {surface.sources.map((source) => (
              <li key={source.key} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-white/60">{source.key}</span>
                <Badge state={source.state} lang={lang} />
                {source.detail ? <span className="text-rose-300/80">{source.detail}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div id="approvals" className="scroll-mt-4 rounded-xl border border-white/10 bg-[#0f1726] p-3">
        <h2 className="mb-3 text-sm font-semibold text-white">{t("طلبات بانتظار الاعتماد", "Awaiting approval")}</h2>
        {surface && surface.approvals.length === 0 ? (
          <p className="text-xs text-white/50">{t("لا طلبات معلّقة الآن.", "Nothing pending right now.")}</p>
        ) : null}
        <ul className="space-y-2">
          {(surface?.approvals ?? []).map((approval) => (
            <li key={approval.id} className="rounded-lg border border-white/10 bg-black/20 p-2">
              <p className="text-xs text-white/85">{approval.taskTitle ?? approval.reason}</p>
              <p className="mt-0.5 font-mono text-[10px] text-white/40">
                {approval.organizationId} · {timeOf(approval.createdAt, lang)}
              </p>
              {openApproval === approval.id ? (
                <p className="mt-1 rounded bg-white/5 p-2 text-[11px] text-white/70">{approval.reason}</p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => act(`a-${approval.id}`, { action: "approval", approvalId: approval.id, decision: "approved" }, t("اعتُمد الطلب.", "Approved."))}
                  className="rounded-lg bg-emerald-500/90 px-2.5 py-1 text-[11px] font-medium text-emerald-950 disabled:opacity-40"
                >
                  {t("اعتماد", "Approve")}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setRejectFor(approval.id);
                    setRejectReason("");
                  }}
                  className="rounded-lg border border-rose-400/40 px-2.5 py-1 text-[11px] text-rose-200 disabled:opacity-40"
                >
                  {t("رفض", "Reject")}
                </button>
                <button
                  type="button"
                  onClick={() => setOpenApproval(openApproval === approval.id ? null : approval.id)}
                  className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-white/70"
                >
                  {t("عرض", "View")}
                </button>
              </div>
              {rejectFor === approval.id ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    value={rejectReason}
                    onChange={(event) => setRejectReason(event.target.value)}
                    placeholder={t("سبب الرفض (4 أحرف على الأقل)", "Reason (4+ characters)")}
                    className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-2 py-1 text-[11px] text-white outline-none focus:border-rose-400/60"
                  />
                  <button
                    type="button"
                    disabled={rejectReason.trim().length < MIN_REJECTION || busy !== null}
                    onClick={async () => {
                      await act(`r-${approval.id}`, { action: "approval", approvalId: approval.id, decision: "rejected", reason: rejectReason.trim() }, t("رُفض الطلب.", "Rejected."));
                      setRejectFor(null);
                    }}
                    className="rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40"
                  >
                    {t("تأكيد الرفض", "Confirm")}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0f1726] p-3">
        <h2 className="mb-2 text-sm font-semibold text-white">{t("سجل الأحداث الأخيرة", "Recent events")}</h2>
        {surface && surface.events.length === 0 ? (
          <p className="text-xs text-white/50">{t("لا أحداث مسجلة بعد.", "No events recorded yet.")}</p>
        ) : null}
        <ul className="divide-y divide-white/5">
          {(surface?.events ?? []).map((event) => (
            <li key={event.id} className="flex flex-wrap items-baseline gap-2 py-1.5 text-[11px]">
              <span className="font-mono text-white/70">{event.action}</span>
              <span
                className={
                  event.outcome === "success"
                    ? "text-emerald-300/80"
                    : event.outcome === "refused"
                      ? "text-amber-300/80"
                      : "text-rose-300/80"
                }
              >
                {event.outcome}
              </span>
              {event.target ? <span className="font-mono text-white/35">{event.target}</span> : null}
              <span className="ms-auto font-mono text-white/35">{timeOf(event.createdAt, lang)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
