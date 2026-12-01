import bidiFactory from "bidi-js";
import { ArabicShaper } from "arabic-persian-reshaper";

const bidi = bidiFactory();

/** Arabic letters with their presentation forms (U+FE70..U+FEFF). */
const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

export function hasArabic(text: string): boolean {
  return ARABIC_LETTER.test(text);
}

/**
 * Converts logical Arabic letters into their contextual presentation forms
 * (initial / medial / final / isolated), which is what a PDF text run needs
 * because PDF has no shaping engine of its own.
 */
export function shapeArabic(text: string): string {
  if (!text) return "";
  return hasArabic(text) ? ArabicShaper.convertArabic(text) : text;
}

/**
 * Orders a shaped string for left-to-right drawing in a right-to-left paragraph:
 * Arabic runs are reversed, Latin and digits keep their internal order.
 */
export function reorderForDisplay(text: string, direction: "rtl" | "ltr"): string {
  if (!text) return "";
  if (direction === "ltr") return text;
  const levels = bidi.getEmbeddingLevels(text, "rtl");
  return bidi.getReorderedString(text, levels);
}

/**
 * Full pipeline for a PDF text run: shape, then reorder. Latin-only text is
 * returned untouched so numbers and URLs never get reversed.
 */
export function toPdfVisualText(text: string, direction: "rtl" | "ltr"): string {
  if (!text) return "";
  if (direction === "ltr" || !hasArabic(text)) return text;
  return reorderForDisplay(shapeArabic(text), "rtl");
}

/** True when a string carries shaped Arabic glyphs (U+FE70..U+FEFF). */
export function isShapedArabic(text: string): boolean {
  return /[\uFE70-\uFEFF]/.test(text);
}

/**
 * Splits a right-to-left line into runs and marks the direction of each one.
 *
 * PDF has no bidi engine, so a mixed line used to be written as one visual-order string: the page
 * looked right and `pdftotext` returned the Arabic words reversed. A run is `rtl` when it carries
 * Arabic letters and `ltr` when it is Latin or a number. Consecutive Latin words are kept together
 * as one run, because `ZOOKA AI` is a single left-to-right phrase inside the sentence and must not
 * be split and mirrored word by word.
 */
export function rtlLineRuns(text: string): Array<{ text: string; rtl: boolean }> {
  const runs: Array<{ text: string; rtl: boolean }> = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const rtl = hasArabic(word);
    const last = runs[runs.length - 1];
    if (last && last.rtl === rtl && !rtl) {
      last.text = `${last.text} ${word}`;
    } else {
      runs.push({ text: word, rtl });
    }
  }
  return runs;
}
