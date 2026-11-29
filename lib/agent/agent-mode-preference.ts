/**
 * The Agent mode toggle used to live only in component state, so it reset to off on every page
 * load and every return to a chat (production 2026-11-29: switched on at 07:03, off again at 07:05
 * after a visit to /settings/integrations, and every connector tool vanished from the next reply).
 *
 * The user's own choice is remembered per chat, with their last choice as the default for a new
 * chat. Storage is per browser and best effort: any failure just means "not remembered". Whether
 * Agent mode may actually be used is still decided by the server on every request.
 */
const PREFIX = "zooka:agent-mode:";
const LAST = `${PREFIX}last`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readAgentModePreference(chatId: string): boolean | null {
  const store = storage();
  if (!store) return null;
  try {
    const value = store.getItem(PREFIX + chatId) ?? store.getItem(LAST);
    return value === "on" ? true : value === "off" ? false : null;
  } catch {
    return null;
  }
}

export function writeAgentModePreference(chatId: string, on: boolean): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(PREFIX + chatId, on ? "on" : "off");
    store.setItem(LAST, on ? "on" : "off");
  } catch {
    // Quota or privacy mode: the toggle still works for this page.
  }
}
