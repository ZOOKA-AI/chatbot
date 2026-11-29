import { describe, expect, it } from "vitest";

import { detectFamilies, focusToolNames } from "@/lib/ai/tools/focus";

/**
 * Production 2026-11-29: a request naming Vercel + GitHub + n8n returned a fill-in-the-blank
 * template with zero tool calls, while single-connector requests on the same model worked.
 * These tests pin the narrowing rule that fixes it, and pin that only connector tools are ever
 * narrowed away: a request that also asks for a document, a web search or the browser must keep
 * those tools.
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
  "sendGmailMessage",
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
  "createDocument",
  "saveMemory",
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
  it("narrows a multi-connector request to the named connector families", () => {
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
      "browserNavigate",
      "webSearch",
      "createDocument",
      "saveMemory",
    ]);
    // Connector tools of families the message did not name are the only thing removed.
    expect(focused).not.toContain("searchGmail");
    expect(focused).not.toContain("readInstagramMedia");
    expect(focused).not.toContain("listGoogleDriveFiles");
  });

  it("keeps non-connector tools a multi-connector request may also need", () => {
    const focused = focusToolNames("راجع Gmail و Drive وأنشئ مستندًا بالملخص وابحث في الويب", ALL);
    expect(focused).not.toBeNull();
    // The document and the web search are part of the ask, so they must survive narrowing.
    expect(focused).toContain("createDocument");
    expect(focused).toContain("webSearch");
    expect(focused).toContain("saveMemory");
    // Both named families keep every one of their tools.
    expect(focused).toContain("getGmailAccount");
    expect(focused).toContain("searchGmail");
    expect(focused).toContain("sendGmailMessage");
    expect(focused).toContain("listGoogleDriveFiles");
    expect(focused).toContain("searchGoogleDrive");
    // Unnamed connector families are gone.
    expect(focused).not.toContain("listVercelProjects");
    expect(focused).not.toContain("listN8nWorkflows");
  });

  it("keeps every tool of each named family, including the write tools", () => {
    const focused = focusToolNames("GitHub و Instagram", ALL);
    expect(focused).toEqual(
      expect.arrayContaining([
        "listGitHubRepos",
        "readGitHubFile",
        "createGitHubIssue",
        "readInstagramMedia",
        "publishToInstagram",
      ]),
    );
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

  it("is deterministic and never invents a tool name", () => {
    const text = "Vercel و GitHub و n8n";
    const first = focusToolNames(text, ALL);
    const second = focusToolNames(text, ALL);
    expect(first).toEqual(second);
    expect((first ?? []).every((name) => ALL.includes(name))).toBe(true);
  });
});
