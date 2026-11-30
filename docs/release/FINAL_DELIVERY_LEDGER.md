# ZOOKA AI: Final Delivery Ledger (single execution list)

**Snapshot:** 2026-11-30 15:50 UTC · `main` = `f377bc6` · Phase: **FEATURE FREEZE = ENABLED**
**Rule:** nothing is marked done without evidence (PR + green gate + live check). Live task ownership stays in #344.

## Production state (evidence: Vercel API, project `chatbot`, team `zooka-ai1`)
- Latest production builds: `dpl_HdY5…` (#380, `f377bc6`) and `dpl_F3dB…` (#378), both READY but **carrying the client crash** (see #344 incident 15:39Z).
- Serving: rollback to #377 `dpl_98AjxBsJDQncuMMthxBjdCiwwADp` (per #344). Auto-promote is off until #381 is promoted explicitly.
- #344 13:23Z: the Vercel production check for `f377bc6` reported "account deployment blocked". **Owner must check the Vercel account/billing status.**

## Ledger

Legend: ✅ done with evidence · 🔄 in progress (owner named) · ⛔ blocked (reason) · ❌ not started

| # | Item | Status | Evidence / owner / blocker |
|---|---|---|---|
| 1 | Signed-in pages crash (from #378) | ✅ code | #381 merged as `3cd7567` (15:48Z). Production promotion and live check belong to the incident session |
| 2 | Sidebar / unified workspace (#359) | 🔄 | #360: earlier gate green, re-run in progress (46452648216); **awaiting owner UI approval** |
| 3 | Chat at the top of the home page, centers below | 🔄 | Part of #360 |
| 4 | Unified menus and navigation | 🔄 | Part of #360 (one navigation source) |
| 5 | Remove the marketing footer from the workspace | ❌ | Not in #360's scope as recorded; needs a check after #360 merges |
| 6 | Unified visual identity | 🔄 | Partly in #360; `docs/brand/` exists |
| 7 | Skills engine (#370) | 🔄 | #371 draft (Copilot). Acceptance: "افحص المنصة" on mobile |
| 8 | Word / PDF / Excel / PowerPoint / ZIP files | ❌ | **No generation library in `package.json`** (docx, pptxgenjs, exceljs, pdf-lib, jszip: none). CSV/HTML/JSON/MD: not verified as downloadable outputs |
| 9 | Websites and apps engine | ❌ | No evidence of an engine that ships a deployable output |
| 10 | Tavily smart search | ⛔ | Code exists (`lib/ai/tools/web-search.ts`) and is honestly NOT READY: **`TAVILY_API_KEY` is not set in any Vercel environment**. Needs the owner's key/cost approval |
| 11 | Multi-model gateway | ✅ (partial) | Production logs in #344: model fallback works (haiku → gpt-4.1-mini) |
| 12 | Automatic model selection | ❌ verification | No acceptance test recorded |
| 13 | Agents | 🔄 | Live logs clean (#344); no full acceptance run |
| 14 | Browser / computer control | ❌ verification | #120 (live tab adoption) open since earlier rounds |
| 15 | Image generation | ✅ per report | Paid generation is off (`PAID_GENERATION_ENABLED` set; policy = false) |
| 16 | Video generation (#341) | ⛔ | No executable provider + paid generation off by policy. **Do not enable** |
| 17 | FFmpeg (#338) | ⛔ | ffmpeg/ffprobe absent at runtime (Vercel functions). Needs a runtime decision (layer or external worker) |
| 18 | TTS Piper (#339) | ⛔ | Engine missing at runtime. Same decision as #17 |
| 19 | Media job diagnostics (#342) | 🔄 | #358 draft (Copilot, run 15:41Z) |
| 20 | Projects, workspaces, memory | ❌ verification | No acceptance evidence |
| 21 | Integrations / MCP / OAuth | 🔄 | `docs/INTEGRATIONS.md`; readiness computed from probes. No full token-expiry test |
| 22 | n8n automation | ⛔ partial | Production env has `N8N_*` secrets; no direct Claude channel to n8n (CLAUDE.md) |
| 23 | Subscriptions and billing | ⛔ | Real payment tests forbidden; acceptance only in test mode, needs owner approval |
| 24 | Admin and monitoring | ❌ | **No Sentry DSN in Vercel envs** even though `@sentry/nextjs` is installed |
| 25 | Daily operations report | ❌ | **No cron** in `vercel.json` or workflows; no code for a daily report |
| 26 | Dependabot (6 alerts: 4 medium, 2 low, no high/critical) | 🔄 | Taken over from #368 (Copilot draft, idle since 05:45Z, never ran the gate) and rebuilt on current main + esbuild (dev) + glob/minimatch through ultracite. Local: `pnpm audit` 0 (prod and dev), `tsc` ✅, unit 2023 passed / 169 skipped (need DB). Waiting for gate + CodeQL + preview |
| 27 | Security #378 / #380 | ✅ | Merged; CodeQL #9 #10 #11 closed. #3 open: **dismissal is the owner's decision** |
| 28 | #352 | ✅ | Merged `db5d519` |
| 29 | Quota race (#331) | ❌ verification | Atomic pattern in CLAUDE.md; issue still open |
| 30 | #375 scheduler records | ✅ gate | Gate green, branch behind main. Merge after the incident closes |
| 31 | Backup and restore | ⛔ | Not proven. **The Supabase connector in the Claude session sees 0 projects** → backups can't be checked from here. Needs: connect the Supabase org to the session, or the owner sends a screenshot of Database → Backups |
| 32 | Full test before delivery | ❌ | Waits for 1, 2, 7 |
| 33 | Release tag v1.0.0 | ❌ | Per CLAUDE.md: deferred until phases 1–3 pass live |

## Old PRs to close or decide (no deletion; owner decision)
#285, #283, #242, #232, #149, #145, #139, #123, #120, #103, #76, #72, #37, #25, #7, #9: open from earlier rounds. Under the freeze they are either **rebased and merged after the gate** or **closed with a note** (the branch stays). They are not counted as features in this release.

## Decisions that only the owner can make
1. Vercel "account deployment blocked": check the account/billing.
2. `TAVILY_API_KEY` (new cost?) → search on or off.
3. Runtime for FFmpeg/Piper (Vercel has no binaries): approve a solution or keep them off.
4. CodeQL #3: dismiss with the documented rationale, or ask for a change.
5. Sentry DSN and a daily-report cron (free on the current plan?).
6. Approve #360's UI.
7. Close or revive the 16 old PRs.

## Owner-approved priorities (2026-11-30): move on when the gates pass, not by a fixed calendar
- **P0 (stable core):** #360 + sidebar + chat on top + unified identity + removing the workspace footer · security/auth/isolation · backup/restore/rollback · Dependabot · billing test (test mode only) · multi-model test + automatic selection.
- **P1:** Word/PDF/Excel engine · daily operations report · PowerPoint/CSV/HTML/ZIP · skills engine #371 · Tavily · project memory · agents and automation · integrations and MCP · Computer Use test · n8n test · unified admin panel.
- **Conditional on engines:** video (fix without enabling paid) · FFmpeg · TTS (only with an approved engine) · sites/apps (an isolated basic version) · integrations that need external approval (suspended).
- Any disabled feature is hidden or shown as NOT READY to the user, never as working.
- Target release name: **ZOOKA AI 2.0 Stable**.
