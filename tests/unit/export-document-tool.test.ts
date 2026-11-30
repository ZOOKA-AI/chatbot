import { beforeEach, describe, expect, test, vi } from "vitest";

const put = vi.fn();

vi.mock("@vercel/blob", () => ({ put: (...args: unknown[]) => put(...args) }));

const { createExportDocument, exportDocumentInput } = await import(
  "@/lib/ai/tools/export-document"
);

const arabicBlocks = [
  { type: "heading" as const, text: "خطة تسويق أسبوعية", level: 1 as const },
  {
    type: "paragraph" as const,
    text: "خطة لمطعم في دبي ترفع الطلبات 15% خلال أسبوع.",
  },
  { type: "bullets" as const, items: ["تحليل المنافسين", "محتوى إنستغرام"] },
  {
    type: "table" as const,
    headers: ["البند", "التكلفة"],
    rows: [["إعلانات", "1,200"]],
  },
];

function tool() {
  return createExportDocument({ organizationId: "org-1" }) as unknown as {
    execute: (input: unknown) => Promise<Record<string, unknown>>;
  };
}

beforeEach(() => {
  put.mockReset();
  put.mockImplementation(async (pathname: string) => ({ pathname }));
});

describe("exportDocument tool", () => {
  test("accepts the block shapes the engine renders", () => {
    const parsed = exportDocumentInput.safeParse({
      title: "تقرير",
      format: "pdf",
      blocks: arabicBlocks,
    });
    expect(parsed.success).toBe(true);
  });

  test("rejects an unknown format and an empty block list", () => {
    expect(
      exportDocumentInput.safeParse({ title: "x", format: "pptx", blocks: arabicBlocks })
        .success
    ).toBe(false);
    expect(
      exportDocumentInput.safeParse({ title: "x", format: "docx", blocks: [] }).success
    ).toBe(false);
  });

  test("rejects a table row wider than its header row", async () => {
    await expect(
      tool().execute({
        title: "جدول",
        format: "xlsx",
        blocks: [{ type: "table", headers: ["أ"], rows: [["1", "2"]] }],
      })
    ).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
  });

  test.each(["docx", "pdf", "xlsx"] as const)(
    "stores a real %s under the workspace prefix and returns an authenticated url",
    async (format) => {
      const result = await tool().execute({
        title: "تقرير زوكا",
        format,
        blocks: arabicBlocks,
      });

      expect(put).toHaveBeenCalledTimes(1);
      const [pathname, bytes, options] = put.mock.calls[0];
      expect(String(pathname).startsWith("org-1/exports/")).toBe(true);
      expect(String(pathname).endsWith(`.${format}`)).toBe(true);
      expect(Buffer.isBuffer(bytes) || bytes instanceof Uint8Array).toBe(true);
      expect((bytes as Uint8Array).byteLength).toBeGreaterThan(1000);
      expect(options).toMatchObject({ access: "private", addRandomSuffix: true });

      expect(String(result.url)).toMatch(/^\/api\/files\/org-1\/exports\//);
      expect(result.format).toBe(format);
      expect(String(result.filename)).toContain("تقرير");
      expect(String(result.filename).endsWith(`.${format}`)).toBe(true);
      expect(result.bytes).toBeGreaterThan(1000);
    }
  );

  test("never reports a url when storage fails", async () => {
    put.mockRejectedValueOnce(new Error("blob down"));
    const result = await tool().execute({
      title: "تقرير",
      format: "pdf",
      blocks: arabicBlocks,
    });
    expect(result.url).toBeUndefined();
    expect(result.error).toBe("storage");
  });
});
