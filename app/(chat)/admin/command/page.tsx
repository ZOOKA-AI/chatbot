import { AdminDenied, adminPageContext } from "@/lib/admin/page-guard";
import { AgentCommandConsole } from "@/components/agent-command-console";
import { AgentConsole } from "@/components/agent-console";
import { AgentBrowserDock } from "@/components/agent-browser-dock";
import { getBilling } from "@/lib/admin/sections";
import { SectionView } from "@/components/admin/ui";

export const metadata = { title: "الوكيل الأعلى — ZOOKA-AI" };

const PLAN_LIMITS: Record<string, number> = {
  free: 30,
  starter: 100,
  pro: 500,
  business: 2000,
};

/**
 * The Super Admin Agent, wired to the same brain the workspace already uses.
 *
 * The chat and deterministic command entry point each reuse their existing
 * audited server paths. The administration page does not grant extra rights.
 */
export default async function AdminCommandPage() {
  const admin = await adminPageContext();
  if (!admin) return <AdminDenied />;
  const lang = admin.lang;
  const billing = await getBilling(admin.organizationId);
  const limit = PLAN_LIMITS[billing.plan] ?? PLAN_LIMITS.free;

  return (
    <SectionView
      lang={lang}
      title={lang === "ar" ? "الوكيل الأعلى" : "Super admin agent"}
      description={
        lang === "ar"
          ? "محادثة واحدة تنفّذ وتراقب وتشرح. كل أمر يمر بقائمة الأوامر أدناه، وحدوده معلنة قبل التنفيذ."
          : "One conversation to run, watch and explain. Every command goes through the catalogue below, with its limits declared before it runs."
      }
    >
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-xl border border-white/10 bg-[#070d18] p-3">
          <AgentConsole limit={limit} plan={billing.plan} used={billing.agentRuns} />
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <AgentCommandConsole />
        </div>
      </div>
      <AgentBrowserDock />
    </SectionView>
  );
}
