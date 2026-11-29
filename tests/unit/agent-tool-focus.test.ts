import { describe, expect, it } from "vitest";

import { detectFamilies, focusToolNames } from "@/lib/ai/tools/focus";

/**
 * Production 2026-11-29: a request naming Vercel + GitHub + n8n returned a fill-in-the-blank
 * template with zero tool calls, while single-connector requests on the same model worked.
 * These tests pin the narrowing rule that fixes it, and pin that nothing else is narrowed.
 */
const ALL = [
  "listGitHubRepos",
  "readGitHubFile",
  "createGitHubIssue",
  "listVercelProjects",
  "listN8nWorkflows",
  "runN8nWorkflow",
  "listGoogleDriveFiles",
  "searchGoogleDrive",
  "getGmailAccount",
  "searchGmail",
  "listCalendarEvents",
  "readInstagramMedia",
  "publishToInstagram",
  "testConnectorConnection",
  "showTaskProgress",
  "listConnectorMatrix",
  "describeConnector",
  "readPlatformSections",
  "load_skill",
  "browserNavigate",
  "webSearch",
];

describe("detectFamilies", () => {
  it("detects the three families in the request that failed in production", () => {
    const text =
      "راجع حالة مشاريعي (قراءة فقط): آخر نشر لكل مشروع في Vercel، وأول 5 مستودعات في GitHub، وworkflows المعطّلة في n8n";
    expect(detectFamilies(text)).toEqual(["github", "vercel", "n8n"]);
  });

  it("detects nothing in an ordinary question", () => {
    expect(detectFamilies("ما هي خدماتكم وأسعاركم؟")).toEqual([]);
  });
});

describe("focusToolNames", () => {
  it("narrows a multi-connector request to the named families plus the multi-step core", () => {
    const focused = focusToolNames(
      "آخر نشر في Vercel، وأول 5 مستودعات في GitHub، وworkflows المعطّلة في n8n",
      ALL,
    );
    expect(focused).not.toBeNull();
    expect(focused).toEqual([
      "listGitHubRepos",
      "readGitHubFile",
      "createGitHubIssue",
      "listVercelProjects",
      "listN8nWorkflows",
      "runN8nWorkflow",
      "testConnectorConnection",
      "showTaskProgress",
      "listConnectorMatrix",
      "describeConnector",
      "readPlatformSections",
      "load_skill",
    ]);
    expect(focused).not.toContain("browserNavigate");
    expect(focused).not.toContain("searchGmail");
  });

  it("does not narrow a single-connector request", () => {
    expect(focusToolNames("اعرض لي أول 5 مستودعات في GitHub", ALL)).toBeNull();
  });

  it("does not narrow a general request", () => {
    expect(focusToolNames("اكتب لي منشورًا عن التنظيف", ALL)).toBeNull();
  });

  it("does not narrow an empty message", () => {
    expect(focusToolNames("   ", ALL)).toBeNull();
  });

  it("falls back to the full set when the named families have almost no tools here", () => {
    const thin = ["publishToInstagram", "showTaskProgress", "testConnectorConnection"];
    expect(focusToolNames("انستجرام و تويتر", thin)).toBeNull();
  });
});
