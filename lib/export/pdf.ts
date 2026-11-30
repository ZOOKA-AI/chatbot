import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { hasArabic, shapeArabic, toPdfVisualText } from "./arabic";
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


/** True when a line is Arabic only, so it can be drawn cluster by cluster. */
function isPureArabic(text: string) {
  return hasArabic(text) && !/[A-Za-z0-9]/.test(text);
}

/**
 * Draws a pure-Arabic line so the glyphs land right-to-left but the text stream
 * stays in logical order. PDF has no bidi engine: the old path wrote the
 * visual-order string, which looked right and extracted reversed. Here each
 * shaped cluster is placed explicitly, right to left, while the stream keeps the
 * reading order, so copy, search and pdftotext return the original words.
 * Returns the y after the last line.
 */
function drawArabicLogical(
  pdf: PDFKit.PDFDocument,
  text: string,
  options: { x: number; width: number; y: number; size: number }
) {
  const { x, width, size } = options;
  const rightEdge = x + width;
  const lineHeight = size * 1.6;
  const spaceWidth = pdf.widthOfString(" ");
  let lineY = options.y;
  let cursor = rightEdge;

  for (const word of text.split(/\s+/).filter(Boolean)) {
    const clusters = Array.from(shapeArabic(word));
    const widths = clusters.map((cluster) => pdf.widthOfString(cluster));
    const wordWidth = widths.reduce((total, w) => total + w, 0);

    if (cursor - wordWidth < x && cursor !== rightEdge) {
      lineY += lineHeight;
      cursor = rightEdge;
    }

    let consumed = 0;
    for (let index = 0; index < clusters.length; index += 1) {
      consumed += widths[index];
      // Cluster 0 is the first letter read, so it sits furthest right.
      pdf.text(clusters[index], cursor - consumed, lineY, { lineBreak: false });
    }
    cursor -= wordWidth + spaceWidth;
  }

  return lineY + lineHeight;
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
    pdf.fontSize(size);
    if (options.boldish) pdf.fillColor("#111111");
    else pdf.fillColor("#1f2937");

    // Arabic-only lines keep logical order in the stream; mixed lines still use the
    // visual string, because placing Latin runs inside an RTL line needs the full
    // bidi algorithm and is not part of this fix.
    if (rtl && isPureArabic(text)) {
      const nextY = drawArabicLogical(pdf, text, { x, width, y: pdf.y, size });
      pdf.y = nextY;
      if (options.gapAfter) pdf.moveDown(options.gapAfter);
      return;
    }

    const visual = toPdfVisualText(text, direction);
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
