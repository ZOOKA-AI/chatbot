/**
 * Tool focus for multi-connector agent requests.
 *
 * Production 2026-11-29 (chat ccbcd539-b188-4b57-b982-c956260fc612): with every tool family
 * exposed at once, a request naming three connectors (Vercel + GitHub + n8n) came back as a
 * literal fill-in-the-blank template with `0` tools executed, while the same model and the same
 * Agent mode ran a single-connector request correctly in 450 ms and 324 ms. A small model handed
 * roughly sixty tools and a three-part instruction answers from general knowledge instead of
 * planning.
 *
 * This narrows the tools exposed for that turn to the families the message actually names, plus
 * the tools every multi-step run needs. It never restricts a single-family or a general request:
 * focus applies only when two or more connector families are named, which is exactly the case
 * that failed. Everything else keeps the full toolset.
 */

type Family = {
  id: string;
  /** Matches the tool name for this family. */
  tool: RegExp;
  /** Matches the user's message in English or Arabic. */
  words: RegExp;
};

const FAMILIES: Family[] = [
  { id: "github", tool: /github/i, words: /github|git ?hub|جيت ?هاب|مستودع|ريبو|repositor/i },
  { id: "vercel", tool: /vercel/i, words: /vercel|فيرسل|فيرسيل|نشر|deploy/i },
  { id: "n8n", tool: /n8n/i, words: /n8n|ان ?8 ?n|سير عمل|workflows?/i },
  { id: "supabase", tool: /supabase/i, words: /supabase|سوبابيس|قاعدة البيانات|database/i },
  { id: "gmail", tool: /gmail/i, words: /gmail|جيميل|بريد|ايميل|إيميل|mail|inbox|وارد/i },
  { id: "drive", tool: /drive/i, words: /drive|درايف|جوجل درايف|ملفات|files/i },
  { id: "calendar", tool: /calendar/i, words: /calendar|تقويم|كالندر|موعد|مواعيد|events?/i },
  { id: "stripe", tool: /stripe/i, words: /stripe|سترایب|سترايب|فواتير|invoice|subscription|اشتراك/i },
  { id: "instagram", tool: /instagram/i, words: /instagram|انستجرام|إنستجرام|انستقرام/i },
  { id: "facebook", tool: /facebook/i, words: /facebook|فيسبوك|فيس بوك|ميتا/i },
  { id: "linkedin", tool: /linkedin/i, words: /linkedin|لينكدان|لينكدإن/i },
  { id: "snapchat", tool: /snapchat/i, words: /snapchat|سناب/i },
  { id: "googleads", tool: /googleads/i, words: /google ads|جوجل ادز|جوجل إعلانات|ads account|حساب إعلاني/i },
  { id: "telegram", tool: /telegram/i, words: /telegram|تلجرام|تليجرام|تلغرام/i },
  { id: "x", tool: /^postToX$|^readXProfile$/i, words: /\btwitter\b|\bX\b|تويتر/i },
];

/**
 * Tools a multi-step run needs whatever the family: the plan card, and the two calls that prove
 * a connection or explain a provider. They are cheap and the model is told to use them.
 */
const ALWAYS = [
  "showTaskProgress",
  "testConnectorConnection",
  "listConnectorMatrix",
  "describeConnector",
  "readPlatformSections",
  "load_skill",
];

export function detectFamilies(text: string): string[] {
  const ids: string[] = [];
  for (const family of FAMILIES) {
    if (family.words.test(text)) ids.push(family.id);
  }
  return ids;
}

/**
 * Returns the tool names to expose for this turn, or null to keep every tool.
 *
 * Null means "do not restrict": no family detected, or only one. A multi-connector request is the
 * only case where a narrowed set measurably helps, and restricting anything else would hide a
 * tool the user did not name.
 */
export function focusToolNames(text: string, allNames: readonly string[]): string[] | null {
  if (!text.trim()) return null;
  const families = detectFamilies(text);
  if (families.length < 2) return null;

  const wanted = FAMILIES.filter((family) => families.includes(family.id));
  const focused = allNames.filter(
    (name) => ALWAYS.includes(name) || wanted.some((family) => family.tool.test(name)),
  );
  // A family the message names may have no tools in this deployment (not connected, not built).
  // If narrowing leaves nothing beyond the always-on core, keep the full set rather than hiding
  // everything: the model must still be able to answer and say what is unavailable.
  return focused.filter((name) => !ALWAYS.includes(name)).length >= 2 ? focused : null;
}
