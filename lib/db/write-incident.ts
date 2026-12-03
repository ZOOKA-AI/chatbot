import { pgError } from "./errors";

let lastAlertAt = 0;

export async function reportReadOnlyWrite(
  error: unknown,
  surface: "chat" | "google_drive"
): Promise<boolean> {
  if (pgError(error).code !== "25006") return false;

  const event = { event: "database_write_read_only", code: "25006", surface };
  console.error(event.event, event);

  const url = process.env.ALERT_WEBHOOK_URL;
  const now = Date.now();
  if (url && now - lastAlertAt >= 60_000) {
    lastAlertAt = now;
    try {
      const result = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...event, text: "ZOOKA database rejected a write (25006)." }),
        redirect: "error",
        signal: AbortSignal.timeout(2_000),
      });
      if (!result.ok) console.error("Database incident alert rejected", { status: result.status });
    } catch {
      console.error("Database incident alert could not be delivered");
    }
  }

  return true;
}
