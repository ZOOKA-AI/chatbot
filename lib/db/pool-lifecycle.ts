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

/**
 * A read that has not answered after this long is treated as stuck, not slow. In production the
 * stuck ones sit in Postgres as `active` / `ClientRead` on a parameterized statement: postgres.js
 * with prepare:false sends Parse+Describe+Flush and waits for the parameter description before
 * Bind/Execute, and through the pooler that answer sometimes never arrives (porsager/postgres#970).
 * Nothing has executed at that point, so a read is safe to run again.
 */
export const QUERY_STUCK_AFTER_MS = 6000;

/** The pieces of a postgres.js client this module touches. */
type PoolLike = {
  (...args: never[]): unknown;
  unsafe: (...args: never[]) => unknown;
  begin: (...args: never[]) => unknown;
  end: (options?: { timeout?: number }) => Promise<void>;
  options: { parsers: Record<string, unknown>; serializers: Record<string, unknown> };
};

type QueryLike = PromiseLike<unknown> & { isRaw?: boolean | "values"; values?: () => unknown; raw?: () => unknown };

const READ = /^\s*\(?\s*select\b/i;

export type PoolEvents = {
  onStuck?: (info: { label: string; retried: boolean }) => void;
};

/**
 * A postgres.js pool that replaces itself when a query gets stuck.
 *
 * - Every query keeps the instance awake until idle connections close (holdUntilIdle).
 * - A SELECT that does not settle within `stuckAfterMs` is abandoned: the pool is swapped for a
 *   fresh one (the old one gets 5s to finish other work, then its sockets are destroyed, which also
 *   frees the stuck backend), and the read runs once more on the fresh pool.
 * - Writes and transactions are not timed: re-running them is not safe in general.
 *
 * Callers keep one object for the life of the process: drizzle holds it, so the swap is invisible
 * to them. Type parsers and serializers set on the first pool (by drizzle and drizzleDateSafe) are
 * carried over to each replacement.
 */
export function attachPostgresPool<T>(
  create: () => T,
  label = "db",
  stuckAfterMs: number = QUERY_STUCK_AFTER_MS,
  events: PoolEvents = {}
): T {
  let current = create() as unknown as PoolLike;
  let generation = 0;

  /** Swaps the pool once per generation: many reads stuck on the same pool cause one swap, not many. */
  const recycle = (stuckOn: number) => {
    if (stuckOn !== generation) return;
    generation++;
    const old = current;
    const fresh = create() as unknown as PoolLike;
    Object.assign(fresh.options.parsers, old.options.parsers);
    Object.assign(fresh.options.serializers, old.options.serializers);
    current = fresh;
    old.end({ timeout: 5 }).catch(() => {});
  };

  const replay = (args: unknown[], mode: QueryLike["isRaw"]) => {
    const again = (current.unsafe as (...a: unknown[]) => QueryLike)(...args);
    if (mode === "values") again.values?.();
    else if (mode === true) again.raw?.();
    return again;
  };

  /** Settles like `query`, or retries once on a fresh pool when it is stuck. */
  const watch = (
    query: QueryLike,
    args: unknown[],
    originalThen: QueryLike["then"],
    retried: boolean,
    issuedOn: number
  ): Promise<unknown> =>
    new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        events.onStuck?.({ label, retried });
        console.error("db query stuck", label, retried ? "after retry" : "retrying", issuedOn === generation ? "recycling pool" : "pool already recycled");
        recycle(issuedOn);
        if (retried) {
          reject(new Error(`${label}: query did not answer within ${stuckAfterMs}ms (after a retry)`));
          return;
        }
        const again = replay(args, query.isRaw);
        watch(again, args, again.then, true, generation).then(resolve, reject);
      }, stuckAfterMs);
      originalThen.call(
        query,
        (value: unknown) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(error);
        }
      );
    });

  const unsafe = (...args: unknown[]) => {
    holdUntilIdle();
    const issuedOn = generation;
    const query = (current.unsafe as (...a: unknown[]) => QueryLike)(...args);
    if (typeof args[0] !== "string" || !READ.test(args[0])) return query;
    const originalThen = query.then;
    let settled: Promise<unknown> | null = null;
    // postgres.js queries run when first awaited; .values()/.raw() are set before that, so the
    // replay can repeat them. catch/finally go through then.
    Object.defineProperty(query, "then", {
      configurable: true,
      value(onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        settled ??= watch(query, args, originalThen, false, issuedOn);
        return settled.then(onFulfilled, onRejected);
      },
    });
    return query;
  };

  const begin = (...args: unknown[]) => {
    holdUntilIdle();
    return (current.begin as (...a: unknown[]) => unknown)(...args);
  };

  const handle = new Proxy(function pool() {} as unknown as PoolLike, {
    apply(_target, _this, args: unknown[]) {
      holdUntilIdle();
      return (current as unknown as (...a: unknown[]) => unknown)(...args);
    },
    get(_target, prop) {
      if (prop === "unsafe") return unsafe;
      if (prop === "begin") return begin;
      const value = Reflect.get(current as object, prop);
      return typeof value === "function" ? value.bind(current) : value;
    },
    set(_target, prop, value) {
      return Reflect.set(current as object, prop, value);
    },
    has(_target, prop) {
      return Reflect.has(current as object, prop);
    },
  });
  return handle as unknown as T;
}
