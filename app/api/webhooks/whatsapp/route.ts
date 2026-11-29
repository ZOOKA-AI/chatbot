import { captureException } from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { claimWebhookEvent, releaseWebhookEvent } from "@/lib/webhooks/events";
import { verifyWhatsAppChallenge } from "@/lib/webhooks/whatsapp";
import {
  type GatewayOutcome,
  processDelivery,
} from "@/lib/webhooks/whatsapp-gateway";

/**
 * Meta webhook ingress (secure gateway).
 *
 * Meta must never reach n8n directly: n8n cannot verify `X-Hub-Signature-256`
 * because this n8n build does not preserve the raw JSON body. This route is the
 * only component that sees an unverified delivery. It verifies the signature
 * against the app secret, claims each Meta message id exactly once, and only then
 * forwards the untouched raw body to the authenticated n8n ingress.
 *
 * The route is inert until Meta's callback URL is pointed at it; nothing here
 * changes the current production path until the owner approves the cutover.
 */
export const maxDuration = 60;

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;
const hits = new Map<string, number[]>();

/**
 * Best-effort per-instance limiter. Serverless instances each keep their own
 * window, so this blunts floods and abusive retries rather than enforcing a
 * global quota. Unauthorised attempts are also logged for alerting.
 */
function isRateLimited(clientKey: string): boolean {
  const now = Date.now();
  const recent = (hits.get(clientKey) ?? []).filter(
    (at) => now - at < RATE_LIMIT_WINDOW_MS
  );
  recent.push(now);
  hits.set(clientKey, recent);
  if (hits.size > 5000) {
    for (const [key, times] of hits) {
      if (times.every((at) => now - at >= RATE_LIMIT_WINDOW_MS)) {
        hits.delete(key);
      }
    }
  }
  return recent.length > RATE_LIMIT_MAX;
}

function clientKeyOf(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip") || "unknown";
}

async function forwardToN8n(
  rawBody: string,
  messageIds: string[]
): Promise<boolean> {
  const forwardUrl = process.env.N8N_WHATSAPP_FORWARD_URL;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  // Fail closed: an unauthenticated hop is not an acceptable fallback.
  if (!(forwardUrl && secret)) {
    return false;
  }
  try {
    const response = await fetch(forwardUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-n8n-secret": secret,
        "x-wa-message-ids": messageIds.join(","),
      },
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
    return response.ok;
  } catch (error) {
    captureException(error, { tags: { area: "whatsapp-gateway-forward" } });
    return false;
  }
}

function toResponse(outcome: GatewayOutcome) {
  const headers = { "cache-control": "no-store" };
  switch (outcome.action) {
    case "forward":
      return NextResponse.json(
        { received: true, forwarded: outcome.messageIds.length },
        { status: 200, headers }
      );
    case "duplicate":
      return NextResponse.json(
        { received: true, duplicate: true },
        { status: 200, headers }
      );
    default:
      return NextResponse.json(
        { error: outcome.reason },
        { status: outcome.status, headers }
      );
  }
}

export function GET(request: Request) {
  return verifyWhatsAppChallenge(request);
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const clientKey = clientKeyOf(request);

  const outcome = await processDelivery(
    {
      rawBody,
      signature: request.headers.get("x-hub-signature-256"),
      clientKey,
    },
    {
      appSecret: process.env.WHATSAPP_APP_SECRET,
      expectedPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
      isRateLimited,
      claim: (externalId) =>
        claimWebhookEvent({
          provider: "whatsapp-gateway",
          externalId,
          payload: { externalId },
          failClosed: true,
        }),
      release: (externalId) =>
        releaseWebhookEvent({ provider: "whatsapp-gateway", externalId }),
      forward: forwardToN8n,
      onRejected: ({ reason, clientKey: key, detail }) => {
        // Never log the body, a signature or a secret: only the verdict.
        console.warn(
          JSON.stringify({
            area: "whatsapp-gateway",
            verdict: "rejected",
            reason,
            clientKey: key,
            senderDetail: detail ?? null,
            at: new Date().toISOString(),
          })
        );
        if (reason === "signature_invalid" || reason === "signature_missing") {
          captureException(new Error(`WhatsApp gateway rejected: ${reason}`), {
            tags: { area: "whatsapp-gateway", reason },
            level: "warning",
          });
        }
      },
    }
  );

  return toResponse(outcome);
}
