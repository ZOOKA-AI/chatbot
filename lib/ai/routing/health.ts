/**
 * Per-instance circuit breaker for models. Two failures within five minutes open the circuit
 * for five minutes, and the router skips that model meanwhile. It lives in memory, so each
 * serverless instance learns on its own; that is enough to stop one instance from sending
 * every request to a model that keeps failing, without a shared store.
 */
const WINDOW_MS = 5 * 60_000;
const OPEN_MS = 5 * 60_000;
const THRESHOLD = 2;

type State = { failures: number[]; openUntil: number };
const states = new Map<string, State>();

export function recordModelFailure(modelId: string, now = Date.now()) {
  const state = states.get(modelId) ?? { failures: [], openUntil: 0 };
  state.failures = state.failures.filter((at) => now - at < WINDOW_MS).concat(now);
  if (state.failures.length >= THRESHOLD) {
    state.openUntil = now + OPEN_MS;
    state.failures = [];
  }
  states.set(modelId, state);
}

export function recordModelSuccess(modelId: string) {
  states.delete(modelId);
}

export function isCircuitOpen(modelId: string, now = Date.now()): boolean {
  const state = states.get(modelId);
  return Boolean(state && state.openUntil > now);
}

export function resetModelHealth() {
  states.clear();
}
