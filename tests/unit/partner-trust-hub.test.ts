import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import PartnerJoinPage, {
  metadata as joinMetadata,
} from "@/app/(chat)/partners/join/page";
import PartnersPage, {
  metadata as partnersMetadata,
} from "@/app/(chat)/partners/page";

const { getCookie } = vi.hoisted(() => ({ getCookie: vi.fn() }));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: getCookie }),
}));

vi.mock("@/components/marketing/site-header", () => ({
  SiteHeader: () => null,
}));

describe("public partner and trust pages", () => {
  it.each([
    { dir: "rtl", heading: "الشركاء والثقة", lang: "ar" },
    { dir: "ltr", heading: "Partners and Trust", lang: "en" },
  ])(
    "exposes the partner and security resources in $lang",
    async ({ dir, heading, lang }) => {
      getCookie.mockReturnValue({ value: lang });
      const markup = renderToStaticMarkup(await PartnersPage());
      const policy = readFileSync("SECURITY.md", "utf8");

      expect(markup).toContain(`dir="${dir}" lang="${lang}"`);
      expect(markup).toContain(heading);
      expect(markup).toContain('id="trust"');
      for (const href of [
        "#trust",
        "/partners/join",
        "/developer",
        "/pricing",
        "/contact",
        "/privacy",
        "/terms",
        "https://github.com/ZOOKA-AI/platform/blob/main/SECURITY.md",
      ]) {
        expect(markup).toContain(`href="${href}"`);
      }

      expect(policy).toContain("Email: security@zooka-ai.com");
      expect(markup).toContain('href="mailto:security@zooka-ai.com"');
      expect(markup).not.toContain("20%");
      expect(partnersMetadata.description).not.toContain("20%");
    }
  );

  it.each(["ar", "en"])(
    "preserves the WhatsApp and contact paths in %s",
    async (lang) => {
      getCookie.mockReturnValue({ value: lang });
      const markup = renderToStaticMarkup(await PartnerJoinPage());

      expect(markup).toContain('href="/wa"');
      expect(markup).toContain('href="/contact"');
      expect(markup).toContain('href="/partners"');
      expect(markup).not.toMatch(/20%|خلال يوم عمل|within one business day/);
      expect(joinMetadata.description).not.toContain("20%");
    }
  );
});
