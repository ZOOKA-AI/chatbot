import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";

import { OperationalSkills } from "@/components/operational-skills";
import { WORKER_TOOLS } from "@/lib/agents/worker";

describe("operational skills catalog", () => {
  test("uses the worker registry and does not invent a passing test", () => {
    const html = renderToStaticMarkup(createElement(OperationalSkills, {
      lang: "en",
      registeredTools: new Set(Object.keys(WORKER_TOOLS)),
    }));

    expect(html).toContain("Production Deployment Verification");
    expect(html).toContain("TESTING");
    expect(html).toContain("NOT_READY");
    expect(html).toContain("db_audit_readonly");
    expect(html).not.toContain("OPERATIONAL");
    expect(html).not.toContain("PRODUCTION_DATABASE_URL");
  });

  test("localizes names, headings and missing tools", () => {
    const html = renderToStaticMarkup(createElement(OperationalSkills, {
      lang: "ar",
      registeredTools: new Set<string>(),
    }));

    expect(html).toContain("دليل المهارات التشغيلية");
    expect(html).toContain("تدقيق أمن قاعدة البيانات");
    expect(html).toContain("الأدوات المفقودة");
  });
});
