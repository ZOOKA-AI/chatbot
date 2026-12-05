# فهرس الأدلة | ZOOKA master execution, issue 344

هذا ملحق بيانات للتقرير الواحد في [السجل المركزي](https://github.com/ZOOKA-AI/platform/issues/344#issuecomment-7434746127)، وليس فرع تطبيق أو إصدارًا للمنتج. خط الأساس: `5a2dfbd31dc43890b738b3dbd495f4b37eb1f85f`. توقيت لقطة النشر من GitHub موجود في `deployments.json`. القرار **HOLD**.

| الملف | القراءة الصحيحة |
|---|---|
| [master-orders.csv](master-orders.csv) | 45 قسمًا من أمر المالك الحالي، و21 عموداً. لا تساوي صفوف إدارة السجل اختبارات قبول المنتج. خانة المسؤول دور متابعة وليست إثبات تفويض خارجي جديد. |
| [pulls.csv](pulls.csv) و[issues.csv](issues.csv) | صف لكل PR ولكل Issue غير PR؛ `DEPENDENCIES=NOT_ESTABLISHED` لا تعني عدم وجود اعتماديات. ارتباطات الـtimeline وملفات PR أدلة مرشحة وليست إثبات إغلاق. `CLOSED_UNMERGED` لا تعني عدم التنفيذ في مكان آخر. |
| [coverage.csv](coverage.csv) و[contextual-sources.csv](contextual-sources.csv) و[triage.csv](triage.csv) | فُحصت بايتات 1754 ملفًا آليًا. وُثق فحص سياقي محدد لـ31 مساراً من `main`؛ لا يعني فحص الملف كاملاً، ولا تحوّل الكلمات المفتاحية إلى أعطال. |
| [tests.csv](tests.csv) و[workflow-runs.json](workflow-runs.json) | نتائج محلية مع الـSHA وفصل الرأس القديم والاختبارات المعادة عن الحالية. العدد المميز هو ملف الاختبار + اسم الحالة الكامل؛ لا تُجمع الإعادات أو CI بعدّها مرة أخرى. |
| [branches.csv](branches.csv) و[releases.csv](releases.csv) | جرد مراجع، وليس مراجعة تفصيلية لكل نسخة من كل ملف. |
| [historical-orders.csv](historical-orders.csv)، [historical-acceptance.csv](historical-acceptance.csv)، [registry-sources.csv](registry-sources.csv)، [resume-points.csv](resume-points.csv) | 34 أمرًا مرقّمًا و205 شروط و16 نقطة استئناف على `main`؛ الـ43 إحالة في `docs/registry/acceptance.json`. فهرس تعليقات #344 يُشير إلى المصادر ولا يثبت تصنيف كل أمر غير مرقّم. أرقام 01–45 في المصفوفة تخص الأمر الحالي، لا أرقام ORD التاريخية. |
| [deployments.json](deployments.json)، [media-facts.json](media-facts.json)، [document-facts.json](document-facts.json) | معرّفات GitHub لا native Vercel؛ نتيجة مختبر محلي لا تثبت توفر المحرك أو التنزيل على النطاق العام. |
| [connectors.csv](connectors.csv)، [models.csv](models.csv)، [sovereignty.csv](sovereignty.csv)، [oss-options.csv](oss-options.csv) | المسار البرمجي لا يثبت اتصال عميل. نماذج الأوزان وبيانات التدريب والصوت لها حقوق مستقلة عن ترخيص المحرك. |

**Test provenance:** `audio` used the same full Git tree as the externally synchronized realtime branch (not its commit ID). Two old Shopify billing failures are retained in `tests.csv` under `OLD_HEAD_FAILURE_SUPERSEDED`. The ten initial approval skips subsequently executed against isolated PostgreSQL. The remaining opt-in live provider test was not run. Counts cover selected local tests only.

**Deployment interpretation:** production ancestry means a merged commit is an ancestor of the SHA in a successful GitHub deployment record. It does not rule out a later revert, prove the public alias or verify a feature. False, skipped, or unreported provider proofs must not become “connected”.

**Review scope:** `DATABASE_IMPACT` and `PRODUCTION_IMPACT` are path-based triage flags, not architectural approvals. `NO_SCHEMA_PATH_IDENTIFIED` is not a no-migration guarantee. Selected `SOURCE_FILE` identifies the source for the particular order; other PRs in the same row can have different heads. Tool/API unavailability was not worked around with broader grants.

**Limits:** no extra copy of registry comment bodies, secret values, raw logs, tenant rows, personal email, provider credentials, private Word/Excel or mail was included. No cost was initiated for paid provider calls, payments or purchases; CI, hosting and agent cost are unmetered here.
