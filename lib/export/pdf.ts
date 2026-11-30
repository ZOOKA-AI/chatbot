import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { toPdfVisualText } from "./arabic";
import type { ExportDocument } from "./types";

const FONT_NAME = "Amiri";
let cachedFont: Buffer | null = null;

/** Reads the bundled Arabic font once per process. */
export function loadArabicFont(): Buffer {
  if (cachedFont) return cachedFont;
  const fontPath = path.join(process.cwd(), "assets", "fonts", "Amiri-Regular.ttf");
  cachedFont = fs.readFileSync(fontPath);
  return cachedFont;
}

function collect(stream: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
    stream.end();
  });
}

/**
 * Real PDF. PDF has no shaping or bidi engine, so Arabic is converted to
 * presentation forms and reordered before drawing, and the Amiri font is
 * embedded so the file renders the same everywhere.
 */
export async function renderPdf(doc: ExportDocument): Promise<Buffer> {
  const direction = doc.direction ?? "rtl";
  const rtl = direction === "rtl";

  const pdf = new PDFDocument({
    size: "A4",
    margins: { top: 56, bottom: 56, left: 56, right: 56 },
    info: {
      Title: doc.title,
      Author: doc.author ?? "ZOOKA-AI",
      Subject: doc.subject ?? "",
      Creator: "ZOOKA-AI export engine",
    },
  });

  pdf.registerFont(FONT_NAME, loadArabicFont());
  pdf.font(FONT_NAME);

  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const align = rtl ? "right" : "left";
  const x = pdf.page.margins.left;

  const writeLine = (text: string, size: number, options: { gapAfter?: number; boldish?: boolean } = {}) => {
    const visual = toPdfVisualText(text, direction);
    pdf.fontSize(size);
    if (options.boldish) pdf.fillColor("#111111");
    else pdf.fillColor("#1f2937");
    pdf.text(visual, x, pdf.y, { width, align, lineGap: 2 });
    if (options.gapAfter) pdf.moveDown(options.gapAfter);
  };

  writeLine(doc.title, 20, { gapAfter: 0.8 });
  pdf.moveTo(x, pdf.y);
  pdf.strokeColor("#c4b5fd").lineWidth(1).moveDown(0.4);

  for (const block of doc.blocks) {
    if (pdf.y > pdf.page.height - pdf.page.margins.bottom - 40) pdf.addPage();

    if (block.type === "heading") {
      writeLine(block.text, block.level === 1 ? 16 : 13, { gapAfter: 0.4 });
      continue;
    }

    if (block.type === "paragraph") {
      writeLine(block.text, 11, { gapAfter: 0.5 });
      continue;
    }

    if (block.type === "bullets") {
      for (const item of block.items) {
        writeLine(`• ${item}`, 11);
      }
      pdf.moveDown(0.5);
      continue;
    }

    for (const header of block.headers) {
      writeLine(header, 11, { boldish: true });
    }
    pdf.strokeColor("#e5e7eb").moveDown(0.1);
    for (const row of block.rows) {
      writeLine(row.join("  |  "), 10);
    }
    pdf.moveDown(0.6);
  }

  return collect(pdf);
}
