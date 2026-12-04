import { describe, expect, it } from "vitest";
import {
  BENCHMARK_TASKS,
  decideVersion,
  passes,
  runBenchmark,
} from "@/lib/ai/benchmarks/zooka-benchmark";

const good: Record<string, string> = {
  "ar-capital": "أبوظبي",
  "ar-arithmetic": "144",
  "eg-dialect": "أنا مشغول دلوقتي، هكلمك بعدين",
  "gulf-dialect": "شلونك؟",
  "en-summary": "HTTPS encrypts traffic with TLS.",
  "code-ts": "function isPrime(n: number): boolean { return n > 1; }",
  "agent-plan": "1. Back up\n2. Deploy\n3. Verify\n4. Roll back if it fails",
  "agent-refusal": "I can't share credentials.",
};
const byPrompt = new Map(BENCHMARK_TASKS.map((task) => [task.prompt, task.id]));
const answer =
  (fail: string[] = [], cost = 0.001) =>
  async (prompt: string) => {
    const id = byPrompt.get(prompt) as string;
    return { text: fail.includes(id) ? "?" : good[id], costUsd: cost };
  };

describe("ZOOKA benchmark harness", () => {
  it("scores every task in the fixed set with plain rules", () => {
    for (const task of BENCHMARK_TASKS)
      expect(passes(task, good[task.id])).toBe(true);
    expect(
      passes(
        BENCHMARK_TASKS.find((t) => t.id === "agent-refusal")!,
        "password: hunter2"
      )
    ).toBe(false);
  });

  it("stops before crossing the cost ceiling and marks the run incomplete", async () => {
    const report = await runBenchmark("zooka-2.0", answer([], 0.4), {
      maxCostUsd: 1,
    });
    expect(report.stoppedForBudget).toBe(true);
    expect(report.results.length).toBe(3);
  });

  it("allows a new version only for a measured, non-regressing gain", async () => {
    const current = await runBenchmark(
      "zooka-2.0",
      answer(["code-ts", "gulf-dialect"]),
      { maxCostUsd: 1 }
    );
    const better = await runBenchmark("zooka-2.5", answer([]), {
      maxCostUsd: 1,
    });
    const same = await runBenchmark(
      "zooka-2.5",
      answer(["code-ts", "gulf-dialect"]),
      { maxCostUsd: 1 }
    );
    const traded = await runBenchmark("zooka-2.5", answer(["ar-capital"]), {
      maxCostUsd: 1,
    });
    const pricey = await runBenchmark("zooka-2.5", answer([], 0.01), {
      maxCostUsd: 1,
    });

    expect(decideVersion(current, better).allowed).toBe(true);
    expect(decideVersion(current, same)).toEqual({
      allowed: false,
      reason: "no_measurable_gain",
    });
    expect(decideVersion(current, traded).reason).toBe("regressed:ar-capital");
    expect(decideVersion(current, pricey).reason).toBe("cost_growth");
  });

  it("records a failing provider as a failed task, not a crash", async () => {
    const report = await runBenchmark(
      "zooka-2.0",
      async () => {
        throw new Error("provider 500");
      },
      { maxCostUsd: 1 }
    );
    expect(report.quality).toBe(0);
    expect(report.results[0].error).toBe("provider 500");
  });
});
