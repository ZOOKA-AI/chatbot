import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminAgentWorkbench } from "@/components/admin/agent-workbench";
import { adminPageContext } from "@/lib/admin/page-guard";

export const metadata: Metadata = {
  title: "ZOOKA Sovereign Agent",
  robots: { index: false, follow: false },
};

export default async function SovereignAgentPage() {
  const owner = await adminPageContext("super_admin");
  if (!owner) {
    notFound();
  }

  const ar = owner.lang === "ar";
  return (
    <>
      <AdminAgentWorkbench
        lang={owner.lang}
        organizationId={owner.organizationId}
        title={ar ? "وكيل زوكا السيادي" : "ZOOKA Sovereign Agent"}
      />
      <Link
        className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-white/10 px-4 text-sm font-medium text-white"
        href="/workspace/commander"
      >
        {ar ? "سجل تنفيذ المهام" : "Task execution history"}
      </Link>
    </>
  );
}
