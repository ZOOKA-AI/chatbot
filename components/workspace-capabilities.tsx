"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useBilling } from "@/components/billing-provider";
import {
  isStudioProviderNotReady,
  workspaceCapabilities,
} from "@/lib/navigation";
import type { Lang } from "@/lib/i18n";

export function CapabilityGrid({
  lang,
  studioNotReady,
}: {
  lang: Lang;
  studioNotReady: boolean;
}) {
  const isArabic = lang === "ar";

  return (
    <nav
      aria-label={isArabic ? "إمكانات مساحة العمل" : "Workspace capabilities"}
      className="mx-auto w-full max-w-5xl px-4 pb-8 pt-6"
      dir={isArabic ? "rtl" : "ltr"}
      lang={lang}
    >
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
        {workspaceCapabilities.map((item) => {
          const Icon = item.icon;
          const notReady = item.id === "studio" && studioNotReady;

          return (
            <li key={item.id}>
              <Link
                className="relative flex min-h-28 flex-col items-center justify-center gap-3 rounded-xl border p-3 text-center transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                href={item.href}
              >
                {notReady && (
                  <span
                    className="absolute end-2 top-2 rounded-full border px-2 py-0.5 text-[10px] leading-none"
                    data-testid="capability-studio-not-ready"
                  >
                    {isArabic ? "غير جاهز" : "Not ready"}
                  </span>
                )}
                <Icon aria-hidden="true" className="size-6" />
                <span className="text-sm font-medium">
                  {isArabic ? item.labelAr : item.labelEn}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function WorkspaceCapabilities() {
  const { lang } = useBilling();
  const [studioNotReady, setStudioNotReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/studio/providers", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { providers?: unknown };
      })
      .then((data) => {
        if (!cancelled && data) {
          setStudioNotReady(isStudioProviderNotReady(data.providers));
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  return <CapabilityGrid lang={lang} studioNotReady={studioNotReady} />;
}
