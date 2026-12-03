import { describe, expect, it } from "vitest";
import {
  COMPUTER_LIMITS,
  type ArtifactStore,
  type SandboxFactory,
  computerEnabled,
  runInComputer,
  validateRun,
} from "../../lib/computer/runtime";

const ORG = "11111111-1111-4111-8111-111111111111";

/** A fake VM: files written by "the program" are set per test; every call is recorded. */
function fakeSandbox(
  outFiles: Record<string, Buffer>,
  opts: { exitCode?: number; stdout?: string; throwOnRun?: Error } = {}
) {
  const calls: string[] = [];
  const created: Array<{ allowedDomains: string[]; timeoutMs: number }> = [];
  let stopped = 0;
  const factory: SandboxFactory = async (o) => {
    created.push({ allowedDomains: o.allowedDomains, timeoutMs: o.timeoutMs });
    return {
      writeFiles: async (files) => {
        calls.push(`write ${files.map((f) => f.path).join(",")}`);
      },
      run: async (cmd, args) => {
        calls.push(`run ${cmd} ${args.join(" ")}`);
        if (cmd === "find") {
          return {
            exitCode: 0,
            stdout: Object.entries(outFiles)
              .map(([name, body]) => `${body.byteLength}\t${name}`)
              .join("\n"),
            stderr: "",
          };
        }
        if ((cmd === "python3" || cmd === "node") && opts.throwOnRun)
          throw opts.throwOnRun;
        if (cmd === "python3" || cmd === "node")
          return {
            exitCode: opts.exitCode ?? 0,
            stdout: opts.stdout ?? "ok",
            stderr: "",
          };
        return { exitCode: 0, stdout: "", stderr: "" };
      },
      readFile: async (p) =>
        outFiles[p.replace("/vercel/sandbox/out/", "")] ?? null,
      stop: async () => {
        stopped++;
      },
    };
  };
  return { factory, calls, created, stopped: () => stopped };
}

const stored: string[] = [];
const store: ArtifactStore = async (pathname) => {
  stored.push(pathname);
  return { pathname };
};

describe("ZOOKA Computer runtime (C1)", () => {
  it("is off unless COMPUTER_ENABLED is exactly true, and costs nothing when off", async () => {
    expect(computerEnabled(undefined)).toBe(false);
    expect(computerEnabled("TRUE")).toBe(false);
    expect(computerEnabled("true")).toBe(true);
    const vm = fakeSandbox({});
    const result = await runInComputer(
      { organizationId: ORG, language: "python", code: "print(1)" },
      { createSandbox: vm.factory, store, enabled: false }
    );
    expect(result).toMatchObject({ ok: false, error: "computer_disabled" });
    expect(vm.created).toHaveLength(0);
  });

  it("runs Python, collects files from out/, stores them under the workspace and stops the VM", async () => {
    const csv = Buffer.from("a,b\n1,2\n");
    const vm = fakeSandbox({ "result.csv": csv }, { stdout: "done" });
    const result = await runInComputer(
      {
        organizationId: ORG,
        language: "python",
        code: "open('out/result.csv','w').write('a,b')",
        files: [{ name: "data.txt", content: "x" }],
      },
      { createSandbox: vm.factory, store, enabled: true }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stdout).toBe("done");
    expect(result.artifacts).toHaveLength(1);
    expect(result.artifacts[0]).toMatchObject({
      name: "result.csv",
      size: csv.byteLength,
      contentType: "text/csv",
    });
    expect(result.artifacts[0].pathname).toBe(
      `${ORG}/computer/${result.runId}/result.csv`
    );
    expect(result.artifacts[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(vm.calls.some((c) => c.startsWith("run python3 main.py"))).toBe(
      true
    );
    expect(vm.calls[0]).toContain("/vercel/sandbox/in/data.txt");
    expect(vm.created[0].allowedDomains).toEqual([]);
    expect(vm.stopped()).toBe(1);
  });

  it("runs Node with the .mjs entry", async () => {
    const vm = fakeSandbox({});
    const result = await runInComputer(
      { organizationId: ORG, language: "node", code: "console.log(1)" },
      { createSandbox: vm.factory, store, enabled: true }
    );
    expect(result.ok).toBe(true);
    expect(vm.calls.some((c) => c.startsWith("run node main.mjs"))).toBe(true);
  });

  it("caps the number of returned files and skips empty ones", async () => {
    const many: Record<string, Buffer> = { "empty.txt": Buffer.alloc(0) };
    for (let i = 0; i < 12; i++) many[`f${i}.txt`] = Buffer.from(`file ${i}`);
    const vm = fakeSandbox(many);
    const result = await runInComputer(
      { organizationId: ORG, language: "python", code: "x" },
      { createSandbox: vm.factory, store, enabled: true }
    );
    if (!result.ok) throw new Error("expected ok");
    expect(result.artifacts).toHaveLength(COMPUTER_LIMITS.maxOutputFiles);
    expect(result.skipped).toContain("empty.txt");
  });

  it("stops the VM and reports a timeout honestly when the program hangs", async () => {
    const vm = fakeSandbox({}, { throwOnRun: new Error("Command timed out") });
    const result = await runInComputer(
      { organizationId: ORG, language: "python", code: "while True: pass" },
      { createSandbox: vm.factory, store, enabled: true }
    );
    expect(result).toMatchObject({ ok: false, error: "timeout" });
    expect(vm.stopped()).toBe(1);
  });

  it("rejects bad input before creating any VM", () => {
    expect(
      validateRun({ organizationId: ORG, language: "python", code: "  " })
    ).toBe("empty_code");
    expect(
      validateRun({ organizationId: ORG, language: "ruby" as never, code: "x" })
    ).toBe("unsupported_language");
    expect(
      validateRun({
        organizationId: ORG,
        language: "python",
        code: "x",
        files: [{ name: "../etc/passwd", content: "" }],
      })
    ).toBe("invalid_file_name");
    expect(
      validateRun({
        organizationId: ORG,
        language: "python",
        code: "x",
        allowedDomains: ["http://evil"],
      })
    ).toBe("invalid_domain");
    expect(
      validateRun({
        organizationId: ORG,
        language: "python",
        code: "x".repeat(COMPUTER_LIMITS.maxCodeBytes + 1),
      })
    ).toBe("code_too_large");
  });

  it("allows only listed domains when the caller asks for network", async () => {
    const vm = fakeSandbox({});
    await runInComputer(
      {
        organizationId: ORG,
        language: "python",
        code: "x",
        allowedDomains: ["pypi.org", "*.pythonhosted.org"],
      },
      { createSandbox: vm.factory, store, enabled: true }
    );
    expect(vm.created[0].allowedDomains).toEqual([
      "pypi.org",
      "*.pythonhosted.org",
    ]);
  });

  it("keeps a file name with a path separator inside the run folder", async () => {
    const vm = fakeSandbox({ "charts/a.png": Buffer.from("png") });
    const result = await runInComputer(
      { organizationId: ORG, language: "python", code: "x" },
      { createSandbox: vm.factory, store, enabled: true }
    );
    if (!result.ok) throw new Error("expected ok");
    expect(result.artifacts[0].pathname).toBe(
      `${ORG}/computer/${result.runId}/charts-a.png`
    );
  });
});
