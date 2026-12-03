/**
 * Home task templates, each with a preference order of models instead of one fixed id.
 *
 * Every preset used to name a single model, and three of the four were ids this deployment
 * cannot call: `xai/grok-4.1-fast-non-reasoning` and `google/gemini-3-pro-preview` are no
 * longer published by the gateway, and `anthropic/claude-haiku-4.5` is refused on this
 * account ("Free tier users do not have access to this model"). Pressing "Summarize a link"
 * therefore failed or silently rerouted. A preset now resolves to the first model the
 * availability endpoint reports as servable, so it can never point at a dead id.
 */

export type AgentPreset = {
  id: string;
  /** Preference order; the first id that is not in the unavailable set wins. */
  modelIds: readonly string[];
  label: { ar: string; en: string };
  prompt: { ar: string; en: string };
};

/** Order matters: the first servable model is used, so keep the best first. */
const SERVABLE_ORDER = [
  "openai/gpt-4.1-mini",
  "google/gemini-2.5-flash-lite",
  "openai/gpt-5-mini",
] as const;

export const agentPresets: readonly AgentPreset[] = [
  {
    id: "quick-task",
    modelIds: SERVABLE_ORDER,
    label: { ar: "مهمة سريعة", en: "Quick task" },
    prompt: {
      ar: "أنجز المهمة التالية باستخدام الأدوات المتاحة عند الحاجة: [اكتب المهمة]. ثم لخّص ما اكتمل وما تعذّر بوضوح.",
      en: "Complete this task using available tools when needed: [describe the task]. Then clearly summarize what succeeded and what could not be completed.",
    },
  },
  {
    id: "research",
    modelIds: SERVABLE_ORDER,
    label: { ar: "بحث ومقارنة", en: "Research and compare" },
    prompt: {
      ar: "ابحث على الويب عن [الموضوع]، واستند إلى المصادر التي عثرت عليها، ثم قارن النتائج في نقاط واضحة. اذكر ما لم تتمكن من التحقق منه.",
      en: "Research [topic] on the web, use the sources you find, and compare the results in clear bullet points. Call out anything you could not verify.",
    },
  },
  {
    id: "document",
    modelIds: SERVABLE_ORDER,
    label: { ar: "إنشاء مستند", en: "Create a document" },
    prompt: {
      ar: "أنشئ مستنداً منظماً عن [الموضوع] باستخدام أداة إنشاء المستند. اجعل العنوان واضحاً، وقسّم المحتوى إلى أقسام عملية، ثم لخّص ما أنشأته هنا.",
      en: "Create a structured document about [topic] using the document tool. Give it a clear title and practical sections, then summarize what you created here.",
    },
  },
  {
    id: "url-summary",
    modelIds: SERVABLE_ORDER,
    label: { ar: "تلخيص رابط", en: "Summarize a link" },
    prompt: {
      ar: "اقرأ هذا الرابط العام: [ضع الرابط هنا]. لخّص محتواه، وافصل بين الحقائق والاستنتاجات، واذكر إن تعذر الوصول إليه.",
      en: "Read this public URL: [paste the URL here]. Summarize its content, separate facts from inferences, and say if you could not access it.",
    },
  },
];

/**
 * The model a preset should run on right now, or null when this deployment can call none of
 * its preferences. Null hides the preset instead of offering a task that cannot run.
 */
export function resolvePresetModelId(
  preset: AgentPreset,
  unavailable: ReadonlySet<string>
): string | null {
  return preset.modelIds.find((id) => !unavailable.has(id)) ?? null;
}
