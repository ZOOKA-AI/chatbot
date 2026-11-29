import { captureException } from "@sentry/nextjs";
import { after, NextResponse } from "next/server";
import { handleSupportMessage, recordSupportSendResult } from "@/lib/support/inbox";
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
 * against the app secret, claims each Meta message id exactly once, answers Meta
 * immediately, and then does the work itself: the support centre decides the
 * reply and this route performs the single outbound send with the pinned
 * business number.
 *
 * The n8n hop is kept behind `N8N_WHATSAPP_FORWARD_ENABLED` and is off by
 * default, because two processors would answer the same message twice.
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

type InboundMessage = {
  id: string;
  from: string;
  text: string;
  profileName: string | null;
};

/** Reads only plain text messages; every other type is ignored, never guessed. */
function extractInboundMessages(rawBody: string): InboundMessage[] {
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return [];
  }
  const out: InboundMessage[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) {
    return out;
  }
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) {
      continue;
    }
    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> })?.value;
      if (!value) {
        continue;
      }
      const contacts = value.contacts as
        | { wa_id?: string; profile?: { name?: string } }[]
        | undefined;
      const messages = value.messages as
        | { id?: string; from?: string; type?: string; text?: { body?: string } }[]
        | undefined;
      if (!Array.isArray(messages)) {
        continue;
      }
      for (const message of messages) {
        if (message?.type !== "text") {
          continue;
        }
        const body = message.text?.body?.trim() ?? "";
        if (!message.id || !message.from || !body) {
          continue;
        }
        const profile = Array.isArray(contacts)
          ? contacts.find((c) => c?.wa_id === message.from)?.profile?.name
          : undefined;
        out.push({
          id: message.id,
          from: message.from,
          text: body,
          profileName: profile ?? null,
        });
      }
    }
  }
  return out;
}

async function sendWhatsAppText(to: string, body: string): Promise<boolean> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  // Fail closed: the business number is always the configured one, never the
  // one a payload claims.
  if (!(token && phoneNumberId)) {
    return false;
  }
  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "text",
          text: { body },
        }),
        signal: AbortSignal.timeout(12_000),
      }
    );
    return response.ok;
  } catch (error) {
    captureException(error, { tags: { area: "whatsapp-gateway-send" } });
    return false;
  }
}

/** The whole inbound path: decide, send, record. Never throws to the caller. */
async function processInbound(rawBody: string): Promise<void> {
  const messages = extractInboundMessages(rawBody);
  for (const message of messages) {
    try {
      const decision = await handleSupportMessage({
        waId: message.from,
        text: message.text,
        messageId: message.id,
        profileName: message.profileName,
      });
      if (!decision.send || !decision.reply) {
        continue;
      }
      const ok = await sendWhatsAppText(message.from, decision.reply);
      await recordSupportSendResult({
        waId: message.from,
        messageId: message.id,
        ok,
      });
    } catch (error) {
      captureException(error, { tags: { area: "whatsapp-gateway-inline" } });
    }
  }
}

async function forwardToN8n(
  rawBody: string,
  messageIds: string[]
): Promise<boolean> {
  if (process.env.N8N_WHATSAPP_FORWARD_ENABLED !== "1") {
    // Inline processing owns this delivery; there is nothing to forward.
    return true;
  }
  const forwardUrl = process.env.N8N_WHATSAPP_FORWARD_URL;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!(forwardUrl && secret)) {
    return true;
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
    return true;
  }
}

function toResponse(outcome: GatewayOutcome) {
  const headers = { "cache-control": "no-store" };
  switch (outcome.action) {
    case "forward":
      return NextResponse.json(
        { received: true, queued: outcome.messageIds.length },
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

  if (outcome.action === "forward" && outcome.messageIds.length > 0) {
    // Meta needs its answer in seconds; the support work happens after it.
    after(() => processInbound(rawBody));
  }

  return toResponse(outcome);
}
