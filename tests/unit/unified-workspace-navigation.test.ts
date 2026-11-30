import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CapabilityGrid } from "@/components/workspace-capabilities";
import {
  isStudioProviderNotReady,
  isWorkspaceNavigationPath,
  workspaceCapabilities,
  workspaceNavigation,
  workspaceNavigationFor,
} from "@/lib/navigation";

describe("unified workspace navigation", () => {
  it("uses the same ordered source for the sidebar and the mobile bar", () => {
    const sidebar = readFileSync(
      resolve(process.cwd(), "components/app-sidebar.tsx"),
      "utf8"
    );
    const mobile = readFileSync(
      resolve(process.cwd(), "components/mobile-bottom-nav.tsx"),
      "utf8"
    );

    expect(sidebar).toContain('from "@/lib/navigation"');
    expect(sidebar).toContain("workspaceNavigation");
    expect(mobile).toContain('from "@/lib/navigation"');
    expect(mobile).toContain("workspaceNavigationFor(isPlatformAdmin)");
    expect(mobile).toContain(".slice(0, 4)");
    expect(workspaceNavigation.slice(0, 4).map((item) => item.href)).toEqual([
      "/workspace/home",
      "/",
      "/workspace/agents",
      "/studio",
    ]);
  });

  it("links capability cards only to existing routes and provides Arabic and English labels", () => {
    expect(workspaceCapabilities.map((item) => item.id)).toEqual([
      "agents",
      "studio",
      "integrations",
      "projects",
      "documents",
      "automations",
      "schedules",
      "browser",
      "usage",
      "settings",
    ]);

    for (const item of workspaceCapabilities) {
      expect(item.workspaceOnly).toBe(true);
      expect(item.labelAr).toBeTruthy();
      expect(item.labelEn).toBeTruthy();
      const route = item.href.slice(1);
      const pageExists =
        existsSync(resolve(process.cwd(), "app/(chat)", route, "page.tsx")) ||
        existsSync(resolve(process.cwd(), "app", route, "page.tsx")) ||
        (item.href === "/studio" &&
          existsSync(
            resolve(process.cwd(), "app/studio/[[...section]]/page.tsx")
          ));
      expect(pageExists, item.href).toBe(true);
    }

    expect(
      workspaceNavigation.find((item) => item.id === "studio")
    ).toMatchObject({ href: "/studio", capability: true });
    expect(
      workspaceNavigation.find((item) => item.id === "workspace-studio")
    ).toMatchObject({ href: "/workspace/studio" });
  });

  it("shows a bilingual Not ready badge only when local ffmpeg reports not ready", () => {
    const providers = [{ provider: "local-ffmpeg", ready: false }];
    expect(isStudioProviderNotReady(providers)).toBe(true);
    expect(
      isStudioProviderNotReady([{ provider: "local-ffmpeg", ready: true }])
    ).toBe(false);
    expect(isStudioProviderNotReady(undefined)).toBe(false);

    const english = renderToStaticMarkup(
      createElement(CapabilityGrid, { lang: "en", studioNotReady: true })
    );
    const arabic = renderToStaticMarkup(
      createElement(CapabilityGrid, { lang: "ar", studioNotReady: true })
    );
    const ready = renderToStaticMarkup(
      createElement(CapabilityGrid, { lang: "en", studioNotReady: false })
    );

    expect(english).toContain("Not ready");
    expect(english).toContain('href="/studio"');
    expect(english).toContain(">Agents</h2>");
    expect(english).toContain(">Work</h2>");
    expect(english).toContain(">Workspace</h2>");
    expect(arabic).toContain("غير جاهز");
    expect(arabic).toContain('dir="rtl"');
    expect(ready).not.toContain("Not ready");
  });

  it("keeps app navigation off marketing routes", () => {
    expect(isWorkspaceNavigationPath("/")).toBe(true);
    expect(isWorkspaceNavigationPath("/workspace/projects")).toBe(true);
    expect(isWorkspaceNavigationPath("/pricing")).toBe(false);
    expect(isWorkspaceNavigationPath("/about")).toBe(false);
  });

  it("only exposes the admin center to a platform admin and marks notifications unavailable", () => {
    expect(
      workspaceNavigationFor(false).some((item) => item.id === "admin-center")
    ).toBe(false);
    expect(
      workspaceNavigationFor(true).some((item) => item.href === "/admin")
    ).toBe(true);

    const notifications = workspaceNavigation.find(
      (item) => item.id === "notifications"
    );
    expect(notifications?.href).toBe("/settings#notifications");
    expect(notifications?.labelEn).toContain("Not ready");
  });
});

describe("no orphaned app pages", () => {
  it("every signed-in app page is reachable from the unified navigation", async () => {
    const { readFileSync } = await import("node:fs");
    const { execSync } = await import("node:child_process");
    const nav = readFileSync("lib/navigation.ts", "utf8");
    const hrefs = new Set(
      [...nav.matchAll(/href: "([^"#?]+)/g)].map((m) => m[1])
    );
    const pages = execSync("git ls-files 'app/**/page.tsx'", {
      encoding: "utf8",
    })
      .trim()
      .split("\n");
    const appRoutes = pages
      .map(
        (f) =>
          f
            .replace(/^app/, "")
            .replace(/\/page\.tsx$/, "")
            .replace(/\/\([^)]+\)/g, "") || "/"
      )
      .filter((r) => !r.includes("["))
      // Marketing, auth, legal and admin-console pages live outside the app shell or under /admin.
      .filter((r) => /^\/(workspace|settings|dashboard)(\/|$)/.test(r));
    const items = nav.slice(nav.indexOf("export const workspaceNavigation"));
    const ids = [...items.matchAll(/\bid: "([^"]+)"/g)].map((m) => m[1]);
    const missing = appRoutes.filter(
      (r) => ![...hrefs].some((h) => h === r || r.startsWith(`${h}/`))
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(missing).toEqual([]);
  });
});
