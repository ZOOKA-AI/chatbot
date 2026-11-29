import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/functions", () => ({ waitUntil: () => {} }));

import { attachPostgresPool } from "@/lib/db/pool-lifecycle";

/**
 * Production: random parameterized reads sat in Postgres as `active`/`ClientRead` forever (the
 * pooler never delivered the Describe answer), holding their request until the 300s limit.
 */

type FakeQuery = PromiseLike<unknown> & { isRaw?: boolean | "values"; values: () => FakeQuery; raw: () => FakeQuery };

function fakeQuery(result: unknown, stuck: boolean): FakeQuery {
  const q: FakeQuery = {
    isRaw: false,
    values() {
      q.isRaw = "values";
      return q;
    },
    raw() {
      q.isRaw = true;
      return q;
    },
    then(onF, onR) {
      const p = stuck ? new Promise(() => {}) : Promise.resolve(q.isRaw === "values" ? [[result]] : [{ v: result }]);
      return p.then(onF, onR);
    },
  };
  return q;
}

function fakePool(name: string, stuckReads: boolean) {
  const pool = Object.assign(() => `${name} tagged`, {
    tag: name,
    unsafe: vi.fn((sql: string, _params?: unknown) => fakeQuery(name, stuckReads && /select/i.test(sql))),
    begin: vi.fn(async () => `${name} tx`),
    end: vi.fn(async () => {}),
    options: { parsers: {} as Record<string, unknown>, serializers: {} as Record<string, unknown> },
  });
  return pool;
}

afterEach(() => vi.useRealTimers());

describe("a stuck read is retried on a fresh pool", () => {
  it("abandons the stuck read, swaps the pool, and answers from the fresh one", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pools = [fakePool("first", true), fakePool("second", false)];
    let n = 0;
    const handle = attachPostgresPool(() => pools[n++], "main", 100) as unknown as ReturnType<typeof fakePool>;
    pools[0].options.parsers["1184"] = "drizzle-parser";
    pools[0].options.serializers["1114"] = "date-safe-serializer";

    const result = Promise.resolve(handle.unsafe("select v from t where id = $1", [1] as never).values());
    await vi.advanceTimersByTimeAsync(100);
    await expect(result).resolves.toEqual([["second"]]);
    expect(pools[0].end).toHaveBeenCalledWith({ timeout: 5 });
    expect(pools[1].options.parsers["1184"]).toBe("drizzle-parser");
    expect(pools[1].options.serializers["1114"]).toBe("date-safe-serializer");
    // Later work goes to the fresh pool, through the same handle.
    await expect(handle.begin()).resolves.toBe("second tx");
    expect(handle()).toBe("second tagged");
  });

  it("many reads stuck on the same pool cause one swap, all answered by the fresh pool", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pools = [fakePool("first", true), fakePool("second", false), fakePool("third", false)];
    let n = 0;
    const handle = attachPostgresPool(() => pools[n++], "main", 100) as unknown as ReturnType<typeof fakePool>;
    const reads = Array.from({ length: 10 }, () => Promise.resolve(handle.unsafe("select v from t")));
    await vi.advanceTimersByTimeAsync(100);
    await expect(Promise.all(reads)).resolves.toEqual(Array.from({ length: 10 }, () => [{ v: "second" }]));
    expect(n).toBe(2);
    expect(pools[0].end).toHaveBeenCalledTimes(1);
  });

  it("gives up with an error when the retry is stuck too", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    let n = 0;
    const handle = attachPostgresPool(() => fakePool(`p${n++}`, true), "main", 100) as unknown as ReturnType<typeof fakePool>;
    const result = Promise.resolve(handle.unsafe("select 1"));
    const assertion = expect(result).rejects.toThrow(/did not answer within 100ms \(after a retry\)/);
    await vi.advanceTimersByTimeAsync(200);
    await assertion;
  });

  it("never times or re-runs a write", async () => {
    vi.useFakeTimers();
    const pool = fakePool("only", true);
    const handle = attachPostgresPool(() => pool, "main", 100) as unknown as ReturnType<typeof fakePool>;
    const q = handle.unsafe("insert into t values ($1)", [1] as never);
    expect(Object.hasOwn(q, "then")).toBe(true); // the fake's own then, not a watchdog wrapper
    expect((q as FakeQuery).then.toString()).not.toMatch(/settled/);
    await vi.advanceTimersByTimeAsync(500);
    expect(pool.unsafe).toHaveBeenCalledTimes(1);
    expect(pool.end).not.toHaveBeenCalled();
  });

  it("a healthy read answers normally with no swap", async () => {
    const pool = fakePool("only", false);
    const handle = attachPostgresPool(() => pool, "main", 100) as unknown as ReturnType<typeof fakePool>;
    await expect(Promise.resolve(handle.unsafe("select v from t"))).resolves.toEqual([{ v: "only" }]);
    expect(pool.end).not.toHaveBeenCalled();
  });
});

const admin = process.env.ZOOKA_TEST_PG_ADMIN;
describe.skipIf(!admin)("drizzle on the watched pool, against real Postgres", () => {
  it("keeps working, with its date handling, across a pool swap", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const postgres = (await import("postgres")).default;
    const { drizzleDateSafe } = await import("@/lib/db/date-params");
    const { sql } = await import("drizzle-orm");
    const created: Array<{ end: (o?: { timeout?: number }) => Promise<void> }> = [];
    const client = attachPostgresPool(
      () => {
        const c = postgres(admin as string, { prepare: false, max: 2 });
        created.push(c);
        return c;
      },
      "test",
      300
    );
    const db = drizzleDateSafe(client);
    try {
      const at = new Date("2026-01-02T03:04:05.000Z");
      const before = (await db.execute(sql`select ${at}::timestamptz as at, ${7}::int as n`)) as unknown as { at: unknown; n: number }[];
      expect(before[0].n).toBe(7);

      // A read slower than the stuck limit: swapped and retried, then reported.
      const slow = await db.execute(sql`select pg_sleep(${1}) as s`).catch((e: Error & { cause?: Error }) => e);
      expect(String((slow as Error & { cause?: Error }).cause?.message ?? slow)).toMatch(/did not answer within 300ms \(after a retry\)/);
      expect(created.length).toBeGreaterThanOrEqual(2);

      const after = (await db.execute(sql`select ${at}::timestamptz as at, ${8}::int as n`)) as unknown as { at: unknown; n: number }[];
      expect(after[0].n).toBe(8);
      expect(String(after[0].at)).toBe(String(before[0].at));
      const tx = await db.transaction(async (t) => (await t.execute(sql`select ${9}::int as n`)) as unknown as { n: number }[]);
      expect(tx[0].n).toBe(9);
    } finally {
      await Promise.all(created.map((c) => c.end({ timeout: 1 }).catch(() => {})));
    }
  });
});
