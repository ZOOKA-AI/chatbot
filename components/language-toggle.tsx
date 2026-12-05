"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * Language switcher.
 *
 * It used to be a plain button that only wrote the zooka_lang cookie and called
 * location.reload(), so nothing on the site ever linked to /ar and the Arabic
 * landing page was never crawled. It now renders a real href: every Arabic page
 * points at /ar, and /ar points back at /.
 *
 * The pathname is read after mount on purpose. Reading it during render made
 * static prerendering of /blog/[slug] fail ("URL data in a Client Component
 * outside of Suspense"); the server HTML keeps the language default, and the
 * href corrects itself as soon as the page hydrates.
 */
export function LanguageToggle({
  lang,
  className,
}: {
  lang: "ar" | "en";
  className?: string;
}) {
  const [onArabicRoute, setOnArabicRoute] = useState<boolean | null>(null);
  const [path, setPath] = useState<string | null>(null);

  useEffect(() => {
    const current = window.location.pathname;
    setOnArabicRoute(current === "/ar" || current.startsWith("/ar/"));
    setPath(`${current}${window.location.search}`);
  }, []);

  // The landing pairs "/" and "/ar" keep their crawlable cross-links. Everywhere else
  // (the app, settings, docs) the switch offers the *other* language of the current
  // page and stays on that page: it used to always offer Arabic and send people to the
  // /ar landing, so an Arabic user in the app could not switch to English and an English
  // user lost the page they were on.
  const onLanding = onArabicRoute === true || path === "/" || path === null;
  const target: "ar" | "en" = onLanding
    ? onArabicRoute
      ? "en"
      : "ar"
    : lang === "ar"
      ? "en"
      : "ar";
  const label = target === "ar" ? "العربية" : "English";
  const href = onLanding
    ? onArabicRoute === true
      ? "/"
      : "/ar"
    : target === "en"
      ? `/en?next=${encodeURIComponent(path ?? "/")}`
      : (path ?? "/");

  return (
    <Link
      aria-label={target === "ar" ? "التبديل إلى العربية" : "Switch to English"}
      className={
        className ??
        "border-border bg-background hover:bg-muted absolute end-4 top-4 z-10 inline-flex min-h-11 items-center rounded-lg border px-4 py-2 text-sm font-medium transition-colors"
      }
      href={href}
      hrefLang={target}
      onClick={(event) => {
        document.cookie = `zooka_lang=${target}; path=/; max-age=31536000; samesite=lax`;
        if (!onLanding && target === "ar") {
          // Same page in Arabic: the language is read on the server, so reload rather than
          // a client navigation that would keep the English render until the next refresh.
          event.preventDefault();
          window.location.assign(path ?? "/");
        }
      }}
      prefetch={false}
      rel="alternate"
    >
      {label}
    </Link>
  );
}
