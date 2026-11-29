import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { panelState, PANEL_PROVIDERS, PANEL_STATES } from "@/lib/agent/connector-status";
import { enforceApprovals, requiresHumanApproval } from "@/lib/agent/permissions";
import { gatewayDeniedModelIds, registryModel } from "@/lib/ai/routing/registry";

const ROUTE = readFileSync(join(process.cwd(), "app/(chat)/api/chat/route.ts"), "utf8");
const AVAILABILITY = readFileSync(join(process.cwd(), "app/api/models/availability/route.ts"), "utf8");

/**
 * Production 2026-11-29: Agent mode was off on every reply (it reset on each page load and on the
 * way back from /settings/integrations), so no connector tool reached the model and it answered
 * that connectors were unavailable; and a manual pick the gateway refuses failed on every step.
 */

describe("connector health reaches plain chat, content and writes do not", () => {
  it("offers only the three status tools outside Agent mode", () => {
    expect(ROUTE).toMatch(
      /CONNECTOR_STATUS_TOOL_NAMES = \["listConnectorMatrix", "testConnectorConnection", "describeConnector"\] as const/,
    );
    expect(ROUTE).not.toMatch(/CONNECTOR_STATUS_TOOL_NAMES = \[[^\]]*runConnectorRead/);
    expect(ROUTE).toMatch(/\.\.\.connectorStatusTools,/);
  });

  it("only for owners and admins of an entitled workspace, and only when Agent mode is not already active", () => {
    const gate = ROUTE.slice(ROUTE.indexOf("const connectorStatusEnabled ="), ROUTE.indexOf("const connectorStatusTools ="));
    expect(gate).toMatch(/!agentAccessAuthorized/);
    expect(gate).toMatch(/platformToolsEnabled/);
    expect(gate).toMatch(/entitlements\.canConnectIntegrations/);
    expect(gate).toMatch(/workspaceContext\.role === "owner" \|\| workspaceContext\.role === "admin"/);
  });

  it("content readers stay behind Agent mode", () => {
    for (const family of ["gmailTools", "googleDriveTools", "githubTools", "n8nTools", "calendarTools", "googleAdsTools"]) {
      expect(ROUTE).toMatch(new RegExp(`const ${family} = agentAccessAuthorized`));
    }
  });

  it("tells the model Agent mode is off instead of 'unavailable'", () => {
    expect(ROUTE).toMatch(/do not say it is unavailable or impossible: say "Agent mode is off"/);
  });

  it("the status tools are reads, never an approval card; writes still need approval on the server", () => {
    for (const name of ["listConnectorMatrix", "testConnectorConnection", "describeConnector"]) {
      expect(requiresHumanApproval(name)).toBe(false);
    }
    for (const name of ["sendGmailMessage", "runN8nWorkflow", "createCalendarEvent"]) {
      expect(requiresHumanApproval(name)).toBe(true);
    }
    const execute = async () => "ran";
    const { tools, tightened } = enforceApprovals({
      testConnectorConnection: { execute },
      sendGmailMessage: { execute },
    });
    expect(tightened).toEqual(["sendGmailMessage"]);
    expect((tools.sendGmailMessage as { needsApproval?: boolean }).needsApproval).toBe(true);
    expect((tools.testConnectorConnection as { needsApproval?: boolean }).needsApproval).toBeUndefined();
  });
});

describe("a model the gateway refuses is substituted once, up front", () => {
  it("claude-haiku-4.5 is known denied, and the picker lists it as unavailable", () => {
    expect(registryModel("anthropic/claude-haiku-4.5")?.gatewayAccess).toBe("denied");
    expect(gatewayDeniedModelIds()).toContain("anthropic/claude-haiku-4.5");
    expect(gatewayDeniedModelIds()).not.toContain("openai/gpt-4.1-mini");
    expect(AVAILABILITY).toMatch(/\.\.\.gatewayDeniedModelIds\(\)/);
  });

  it("the route swaps before the call and still reports what was asked for", () => {
    expect(ROUTE).toMatch(/routingMode === "manual" &&\s+selectedChatModel !== GATEWAY_FALLBACK_MODEL &&\s+gatewayDeniedModelIds\(\)\.includes\(selectedChatModel\)/);
    expect(ROUTE).toMatch(/let modelFallback: ModelFallbackEvent \| undefined = knownDeniedFallback;/);
    expect(ROUTE).toMatch(/requested: requestedModel,/);
  });
});

describe("panel states come from the server, never from the model", () => {
  it("lists the eight connectors the platform relies on", () => {
    expect([...PANEL_PROVIDERS]).toEqual([
      "github", "gmail", "google_drive", "google_calendar", "google_ads", "n8n", "vercel", "supabase",
    ]);
    expect([...PANEL_STATES]).toEqual([
      "CONNECTED", "VERIFIED", "AUTH_EXPIRED", "PERMISSION_DENIED", "UNSUPPORTED", "NOT_CONFIGURED",
    ]);
  });

  it("a stored credential alone is CONNECTED, only a live read is VERIFIED", () => {
    expect(panelState({ stored: "connected" })).toBe("CONNECTED");
    expect(panelState({ stored: "connected", probe: { state: "VERIFIED", code: "ok" } })).toBe("VERIFIED");
  });

  it("maps refusals, missing setup and providers without a read path", () => {
    expect(panelState({ stored: "needs_reconnect" })).toBe("AUTH_EXPIRED");
    expect(panelState({ stored: "connected", probe: { state: "AUTH_EXPIRED", code: "unauthorized" } })).toBe("AUTH_EXPIRED");
    expect(panelState({ stored: "connected", probe: { state: "PERMISSION_DENIED" } })).toBe("PERMISSION_DENIED");
    expect(panelState({ stored: "none" })).toBe("NOT_CONFIGURED");
    expect(panelState({ stored: "none", probe: { state: "NOT_CONNECTED", code: "not_connected" } })).toBe("NOT_CONFIGURED");
    expect(panelState({ stored: "connected", probe: { state: "PROVIDER_UNAVAILABLE", code: "no_probe" } })).toBe("UNSUPPORTED");
  });

  it("an unreachable provider keeps CONNECTED, so the user retries instead of reconnecting for nothing", () => {
    expect(panelState({ stored: "connected", probe: { state: "PROVIDER_UNAVAILABLE", code: "timeout" } })).toBe("CONNECTED");
  });
});

describe("Agent mode is remembered", () => {
  afterEach(() => vi.unstubAllGlobals());

  function fakeWindow() {
    const map = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
      },
    });
    return map;
  }

  it("per chat, with the last choice as the default for another chat", async () => {
    const { readAgentModePreference, writeAgentModePreference } = await import("@/lib/agent/agent-mode-preference");
    fakeWindow();
    expect(readAgentModePreference("chat-a")).toBeNull();
    writeAgentModePreference("chat-a", true);
    expect(readAgentModePreference("chat-a")).toBe(true);
    expect(readAgentModePreference("chat-b")).toBe(true);
    writeAgentModePreference("chat-b", false);
    expect(readAgentModePreference("chat-a")).toBe(true);
    expect(readAgentModePreference("chat-b")).toBe(false);
  });

  it("storage failures mean 'not remembered', never a crash", async () => {
    const { readAgentModePreference, writeAgentModePreference } = await import("@/lib/agent/agent-mode-preference");
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("quota");
        },
      },
    });
    expect(readAgentModePreference("x")).toBeNull();
    expect(() => writeAgentModePreference("x", true)).not.toThrow();
  });

  it("the chat restores it after mount and saves only the user's own toggle", () => {
    const chat = readFileSync(join(process.cwd(), "components/chat.tsx"), "utf8");
    expect(chat).toMatch(/readAgentModePreference\(id\)/);
    expect(chat).toMatch(/writeAgentModePreference\(id, next\)/);
    expect(chat.match(/onAgentModeChange=\{changeAgentMode\}/g)).toHaveLength(2);
  });
});

describe("a connector that is not connected is BLOCKED for every provider", () => {
  it("is classified by its structured state, not by the wording of its error", async () => {
    const { classifyToolOutput } = await import("@/lib/ai/execution-status");
    const github = { ok: false, providerId: "github", state: "NOT_CONNECTED", code: "not_connected", error: "No GitHub credential is stored for this workspace." };
    const gmail = { ok: false, providerId: "gmail", state: "NOT_CONNECTED", code: "not_connected", error: "Gmail is not connected." };
    expect(classifyToolOutput(github).status).toBe("BLOCKED");
    expect(classifyToolOutput(gmail).status).toBe("BLOCKED");
    expect(classifyToolOutput({ ok: false, state: "PERMISSION_DENIED", code: "permission_denied", httpStatus: 403 }).status).toBe("BLOCKED");
    expect(classifyToolOutput({ ok: false, state: "PROVIDER_UNAVAILABLE", code: "timeout", error: "timed out" }).status).toBe("FAILED");
    expect(classifyToolOutput({ ok: true, state: "VERIFIED", code: "ok", httpStatus: 200 }).status).toBe("SUCCESS");
  });
});
