import { NextResponse } from "next/server";
import { getWorkspaceContext } from "@/lib/auth/workspace";
import { PANEL_PROVIDERS, safeReturnPath } from "@/lib/agent/connector-status";
import { isGoogleDriveConfigured } from "@/lib/integrations/google-drive/server";
import { getLiveIntegrationStatus } from "@/lib/integrations/live-status";
import { executableProviders } from "@/lib/integrations/executable";
import { connectPlanFor, mcpClientTemplate, N8N_WEBHOOK_TEMPLATE } from "@/lib/integrations/smart-connect";
import { withRequestTenantHandler } from "@/lib/db/request-tenant";

/** Providers Smart Connect lists: the eight the agent relies on, plus the MCP connector. */
const PROVIDERS = [...PANEL_PROVIDERS, "ryze"] as const;

/**
 * Everything the Smart Connect UI needs, computed on the server: how each provider connects, the
 * scopes its consent screen asks for, whether a read-only grant exists, and the stored status.
 * No credential, token or secret is read into the response; templates hold placeholders only.
 */
async function GETImpl(request: Request) {
  const context = await getWorkspaceContext();
  if (!context) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  const url = new URL(request.url);
  const returnTo = safeReturnPath(url.searchParams.get("returnTo"));
  const [status, executable] = await Promise.all([
    getLiveIntegrationStatus(context.organizationId, { googleConfigured: isGoogleDriveConfigured() }),
    executableProviders(context.organizationId),
  ]);
  return NextResponse.json(
    {
      canTest: context.role === "owner" || context.role === "admin",
      stored: { connected: [...status.connected], needsReconnect: [...status.needsReconnect] },
      // provider → last successful agent tool run (7 days). Dates only; no tool input or output.
      executable,
      plans: PROVIDERS.map((providerId) => connectPlanFor(providerId, returnTo)),
      templates: { n8n: N8N_WEBHOOK_TEMPLATE, mcp: mcpClientTemplate(url.origin) },
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export const GET = withRequestTenantHandler(GETImpl);
