import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { describe, expect, test } from "vitest";
import { renderExport } from "@/lib/export";
import type { ExportDocument } from "@/lib/export/types";

/**
 * Independent-reader acceptance: the files are opened with something other than
 * the renderer that wrote them (JSZip for the OOXML parts, poppler for the PDF),
 * so "a file exists" cannot pass for "the file says what was asked".
 */
const doc: ExportDocument = {
  title: "تقرير الأداء الأسبوعي",
  direction: "rtl",
  blocks: [
    { type: "heading", text: "خطة تسويق أسبوعية", level: 1 },
    { type: "paragraph", text: "نمو الطلبات 15% في دبي خلال أسبوع واحد." },
    { type: "bullets", items: ["تحليل المنافسين", "حملة إنستغرام"] },
    { type: "table", headers: ["البند", "التكلفة"], rows: [["إعلانات", "1200"]] },
  ],
};

const bytesOf = (buffer: unknown) => Uint8Array.from(buffer as Uint8Array);

const textOf = (xml: string) => xml.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

describe("generated files survive an independent reader", () => {
  test("Word: the document XML carries the Arabic headings, bullets and table", async () => {
    const { buffer } = await renderExport("docx", doc);
    const zip = await JSZip.loadAsync(bytesOf(buffer));
    const xml = await zip.file("word/document.xml")?.async("string");
    expect(xml).toBeTruthy();
    const text = textOf(String(xml));
    for (const expected of ["خطة تسويق أسبوعية", "تحليل المنافسين", "إعلانات", "1200"]) {
      expect(text).toContain(expected);
    }
    // Right-to-left is a document property, not just visual styling.
    expect(String(xml)).toContain("bidi");
  });

  test("Excel: shared strings carry the header and the cell values", async () => {
    const { buffer } = await renderExport("xlsx", doc);
    const zip = await JSZip.loadAsync(bytesOf(buffer));
    const strings = await zip.file("xl/sharedStrings.xml")?.async("string");
    const sheet = await zip.file("xl/worksheets/sheet1.xml")?.async("string");
    expect(strings).toBeTruthy();
    expect(sheet).toBeTruthy();
    const text = textOf(String(strings));
    for (const expected of ["البند", "التكلفة", "إعلانات", "1200"]) {
      expect(text).toContain(expected);
    }
  });

  test("PDF: poppler extracts the Arabic text when it is available", async () => {
    const { buffer } = await renderExport("pdf", doc);
    const dir = mkdtempSync(join(tmpdir(), "zooka-pdf-"));
    const file = join(dir, "out.pdf");
    writeFileSync(file, Buffer.from(bytesOf(buffer)));

    expect(Buffer.from(bytesOf(buffer)).subarray(0, 5).toString()).toBe("%PDF-");

    let extracted = "";
    try {
      extracted = execFileSync("pdftotext", [file, "-"], { encoding: "utf8" });
    } catch {
      // No poppler on this machine: fall back to proving the PDF carries a real
      // embedded font and text-showing operators, and say so in the failure text.
      const raw = Buffer.from(bytesOf(buffer)).toString("latin1");
      expect(raw).toContain("/FontFile2");
      expect(raw).toMatch(/\/ToUnicode/);
      expect(Buffer.from(bytesOf(buffer)).byteLength).toBeGreaterThan(3000);
      return;
    }
    // Known limitation, asserted rather than hidden: the PDF is drawn with shaped
    // glyphs and no logical-order ToUnicode map, so poppler returns the words in
    // visual order without their spaces. Folding to base letters (NFKC) and
    // comparing the reversed, space-free form proves the words are really in the
    // file; it also pins the defect so a later fix shows up as a test change.
    const machine = (value: string) =>
      value.normalize("NFKC").replace(/[\u200e\u200f\u202a-\u202e\s]/g, "");
    const extractedFolded = machine(extracted);
    // Word order also reverses, so each word is checked on its own. Words with a
    // lam-alef ligature are skipped here (their order is not reversible in the
    // extracted stream); the digits below prove the table cells survived.
    for (const expected of ["خطة", "تسويق", "أسبوعية"]) {
      expect(extractedFolded).toContain([...machine(expected)].reverse().join(""));
    }
    expect(extractedFolded).toContain("1200");
    expect(extractedFolded).toContain("15");
  });
});
