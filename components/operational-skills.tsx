import { OPS_SKILLS, skillReadiness } from "@/lib/skills/ops-catalog";

type Props = {
  lang: "ar" | "en";
  registeredTools: ReadonlySet<string>;
};

const categories = {
  database: ["قواعد البيانات", "Database"],
  security: ["الأمان", "Security"],
  github: ["GitHub", "GitHub"],
  deploy: ["النشر", "Deployment"],
  diagnostics: ["التشخيص", "Diagnostics"],
  coordination: ["التنسيق", "Coordination"],
  integrations: ["التكاملات", "Integrations"],
  browser: ["المتصفح", "Browser"],
} as const;

export function OperationalSkills({ lang, registeredTools }: Props) {
  const ar = lang === "ar";
  return (
    <section aria-labelledby="operational-skills-heading" className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold" id="operational-skills-heading">
          {ar ? "دليل المهارات التشغيلية" : "Operational skills catalog"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {ar
            ? "يعرض الدليل توفر الأدوات فقط. تشغيل المهارات وتسجيل الاختبارات غير متاحين بعد."
            : "This catalog shows tool availability only. Skill execution and recorded tests are not available yet."}
        </p>
      </div>
      {Object.entries(categories).map(([category, labels]) => (
        <div className="space-y-2" key={category}>
          <h3 className="font-semibold">{labels[ar ? 0 : 1]}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {OPS_SKILLS.filter((skill) => skill.category === category).map((skill) => {
              const readiness = skillReadiness(skill, registeredTools);
              return (
                <article className="space-y-2 rounded-lg border p-4" key={skill.id}>
                  <h4 className="font-medium">{ar ? skill.nameAr : skill.nameEn}</h4>
                  <p className="text-sm">
                    {readiness.status === "NOT_READY"
                      ? (ar ? "غير جاهزة" : "Not ready")
                      : (ar ? "قيد الاختبار" : "Testing")}
                    {" · "}{readiness.status}
                  </p>
                  {readiness.status === "NOT_READY" && (
                    <p className="text-sm">
                      {ar ? "الأدوات المفقودة: " : "Missing tools: "}
                      <span dir="ltr">{readiness.missingTools.join(", ")}</span>
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {ar ? "الأدوات المطلوبة: " : "Required tools: "}
                    <span dir="ltr">{skill.requiredTools.join(", ")}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {ar ? "حد التكلفة: " : "Cost limit: "}${skill.costLimitUsd.toFixed(2)}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
