import { describe, expect, test } from "vitest";
import { rtlLineRuns } from "@/lib/export/arabic";

/**
 * A mixed line used to be drawn as one visual-order string, so `pdftotext` returned the Arabic
 * words reversed even though the page looked right. The runs below are what keeps the reading
 * order in the text stream while the words are still placed right to left on the page.
 */
describe("rtlLineRuns", () => {
  test("keeps the reading order and marks each word", () => {
    const runs = rtlLineRuns("نمو الطلبات 15% في دبي");
    expect(runs.map((r) => r.text)).toEqual(["نمو", "الطلبات", "15%", "في", "دبي"]);
    expect(runs.map((r) => r.rtl)).toEqual([true, true, false, true, true]);
  });

  test("a number stays one left-to-right run", () => {
    const runs = rtlLineRuns("إجمالي 1200 درهم");
    expect(runs[1]).toEqual({ text: "1200", rtl: false });
  });

  test("consecutive Latin words stay one run, in their own order", () => {
    const runs = rtlLineRuns("خطة ZOOKA AI أسبوعية");
    expect(runs).toEqual([
      { text: "خطة", rtl: true },
      { text: "ZOOKA AI", rtl: false },
      { text: "أسبوعية", rtl: true },
    ]);
  });

  test("a Latin-only line is one left-to-right run", () => {
    expect(rtlLineRuns("Weekly plan 2026")).toEqual([
      { text: "Weekly plan 2026", rtl: false },
    ]);
  });
});
