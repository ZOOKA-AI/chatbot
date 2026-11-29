import { waitUntil } from "@vercel/functions";

/**
 * Keeps a Vercel function awake until its postgres.js pools have closed their idle connections.
 *
 * Why: on Fluid compute an instance is frozen between requests. A pooled connection that is idle (or
 * mid-write) when the instance freezes can be dead when it thaws, and postgres.js reuses it anyway.
 * The next query is written into a dead socket: Postgres shows the session `active` in `ClientRead`
 * (waiting for the rest of the message), the app's promise never settles, and every later query
 * queued on that connection hangs with it. In production this blanked /admin and /workspace/home
 * until the 300-second function timeout. The repeated `TimeoutNegativeWarning` is the same freeze
 * seen from the other side: timers scheduled before the freeze are already overdue when it thaws.
 *
 * `attachDatabasePool` from @vercel/functions does exactly this for pg, mysql and mongodb pools, but
 * not for postgres.js, which has no pool events. `attachPostgresPool` wraps the two entry points
 * drizzle uses (`unsafe` and `begin`) so every query calls `holdUntilIdle`, and the instance stays up
 * until `idle_timeout` has closed the connections: nothing stale survives a freeze.
 *
 * Not the `debug` option: with a debug function set, postgres.js makes query text and parameters
 * enumerable on errors, so any logged error would print parameter values.
 */

/** Seconds an idle pooled connection lives. Short, because the instance is held awake meanwhile. */
export const POOL_IDLE_TIMEOUT_SECONDS = 5;

let timer: ReturnType<typeof setTimeout> | null = null;
let release: (() => void) | null = null;

export function holdUntilIdle(idleSeconds: number = POOL_IDLE_TIMEOUT_SECONDS): void {
  if (!process.env.VERCEL) {
    return;
  }
  if (timer) {
    clearTimeout(timer);
    release?.();
  }
  const settled = new Promise<void>((resolve) => {
    release = resolve;
  });
  // A little longer than the idle timeout, so postgres.js has closed the sockets first.
  timer = setTimeout(() => {
    timer = null;
    release?.();
  }, idleSeconds * 1000 + 500);
  try {
    waitUntil(settled);
  } catch {
    // Outside a request (build, scripts) there is nothing to keep alive.
  }
}

/** Connection options every module-level postgres.js pool in the app should share. */
export function poolLifecycleOptions(idleSeconds: number = POOL_IDLE_TIMEOUT_SECONDS) {
  return {
    idle_timeout: idleSeconds,
    // Never reuse a connection for long: a stale one is replaced instead of trusted.
    max_lifetime: 60,
  };
}

type QueryEntryPoints = {
  unsafe: (...args: never[]) => unknown;
  begin: (...args: never[]) => unknown;
};

/** Wraps a postgres.js client so every query and transaction keeps the instance awake until idle. */
export function attachPostgresPool<T extends QueryEntryPoints>(
  client: T,
  idleSeconds: number = POOL_IDLE_TIMEOUT_SECONDS
): T {
  const target = client as unknown as Record<"unsafe" | "begin", (...args: unknown[]) => unknown>;
  for (const name of ["unsafe", "begin"] as const) {
    const original = target[name];
    if (typeof original !== "function") continue;
    target[name] = (...args: unknown[]) => {
      holdUntilIdle(idleSeconds);
      return original.apply(client, args);
    };
  }
  return client;
}
