import { AdminDenied, adminPageContext } from "@/lib/admin/page-guard";
import { MetricGrid, SectionView } from "@/components/admin/ui";
import {
  credentialRegistry,
  STATUS_LABELS,
  summarizeCredentials,
  type CredentialEntry,
} from "@/lib/admin/credentials";
import type { Metric } from "@/lib/admin/types";

export const metadata = { title: "مركز إدارة الاعتمادات — ZOOKA-AI" };

const STATUS_STYLE: Record<CredentialEntry["status"], string> = {
  live: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  dead: "border-rose-500/30 bg-rose-500/15 text-rose-300",
  blocked: "border-amber-500/30 bg-amber-500/15 text-amber-300",
  missing: "border-slate-500/30 bg-slate-500/15 text-slate-300",
  not_a_secret: "border-fuchsia-500/30 bg-fuchsia-500/15 text-fuchsia-300",
  unused: "border-sky-500/30 bg-sky-500/15 text-sky-300",
};

/**
 * Credential control center.
 *
 * It shows where every credential lives and whether it still works. It never shows a value: the
 * registry it reads has no values in it at all, so there is nothing here to leak, screenshot or copy.
 */
export default async function CredentialsPage() {
  const admin = await adminPageContext();
  if (!admin) return <AdminDenied />;
  const lang = admin.lang;
  const ar = lang === "ar";
  const summary = summarizeCredentials();
  const entries = [...credentialRegistry.entries].sort((a, b) => {
    const rank = (status: CredentialEntry["status"]) =>
      ["dead", "blocked", "not_a_secret", "missing", "unused", "live"].indexOf(status);
    return rank(a.status) - rank(b.status) || a.service.localeCompare(b.service);
  });

  const metrics: Metric[] = [
    {
      key: "credentials_total",
      labelAr: "اعتمادات مسجّلة",
      labelEn: "Registered credentials",
      value: summary.total,
      state: "ok",
      source: "data/credential-registry.json",
    },
    {
      key: "credentials_live",
      labelAr: "تعمل الآن",
      labelEn: "Working now",
      value: summary.live,
      state: "ok",
      source: ar ? "تحقق قراءة فقط 3.12.2026" : "Read-only probe 2026-12-03",
    },
    {
      key: "credentials_dead",
      labelAr: "منتهية",
      labelEn: "Dead",
      value: summary.dead,
      state: summary.dead > 0 ? "error" : "empty",
      source: ar ? "رد الخدمة برفض المصادقة" : "Provider rejected authentication",
    },
    {
      key: "credentials_missing",
      labelAr: "غير موجودة",
      labelEn: "Missing",
      value: summary.missing,
      state: summary.missing > 0 ? "not_configured" : "empty",
      source: ar ? "لا قيمة ولا مسار في أي مورد" : "No value and no path in any resource",
    },
  ];

  return (
    <SectionView
      lang={lang}
      title={ar ? "مركز إدارة الاعتمادات" : "Credential control center"}
      description={
        ar
          ? "أين يعيش كل اعتماد، وماذا يسمح له أن يفعل، وآخر مرة أُثبت فيها، وما زال ناقصًا. لا تُعرض أي قيمة سرية في هذه الصفحة، ولا يستطيع السجل نفسه أن يحملها."
          : "Where each credential lives, what it may do, when it was last proven and what is still missing. No secret value appears on this page, and the registry itself cannot carry one."
      }
    >
      <MetricGrid metrics={metrics} lang={lang} />

      <div className="overflow-x-auto rounded-xl border border-white/10 bg-white/[0.03]">
        <table className="w-full min-w-[900px] text-right text-xs" dir={ar ? "rtl" : "ltr"}>
          <thead className="text-white/50">
            <tr className="border-b border-white/10">
              <th className="p-2 font-medium">{ar ? "الخدمة" : "Service"}</th>
              <th className="p-2 font-medium">{ar ? "الحالة" : "Status"}</th>
              <th className="p-2 font-medium">{ar ? "أين تعيش" : "Stored at"}</th>
              <th className="p-2 font-medium">{ar ? "آخر تحقق" : "Last verified"}</th>
              <th className="p-2 font-medium">{ar ? "التجديد" : "Renewable"}</th>
              <th className="p-2 font-medium">{ar ? "ما زال ناقصًا" : "Still missing"}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr className="border-b border-white/5 align-top" key={entry.id}>
                <td className="p-2">
                  <p className="font-medium text-white/90">{entry.service}</p>
                  <p className="text-white/45">{entry.account}</p>
                </td>
                <td className="p-2">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] ${STATUS_STYLE[entry.status]}`}
                  >
                    {ar ? STATUS_LABELS[entry.status].ar : STATUS_LABELS[entry.status].en}
                  </span>
                </td>
                <td className="p-2 text-white/60" dir="ltr">
                  {entry.storage}
                </td>
                <td className="p-2 text-white/60" dir="ltr">
                  {entry.last_verified}
                </td>
                <td className="p-2 text-white/60">{entry.renewable}</td>
                <td className="p-2 text-white/60">{entry.gap}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white/60">
        <p className="font-medium text-white/80">
          {ar ? "قواعد ثابتة في هذا المركز" : "Rules fixed in this center"}
        </p>
        <ul className="mt-1 list-inside list-disc space-y-0.5">
          {credentialRegistry.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
        <p className="mt-2 text-white/45">
          {ar
            ? "التجديد التلقائي والنسخ المشفّر والتنبيهات تعمل من الوكلاء والخزنة، لا من هذه الصفحة: اللوحة تقرأ وتشرح، ولا تحمل مفتاحًا."
            : "Automatic refresh, encrypted backup and alerts run from the agents and the vault, not from this page: the panel reads and explains, and holds no key."}
        </p>
      </div>
    </SectionView>
  );
}
