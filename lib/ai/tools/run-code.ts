import { put } from "@vercel/blob";
import { tool } from "ai";
import { z } from "zod";
import { requestOrigin } from "@/lib/app-origin";
import { absoluteFileUrl, blobPathToUrl } from "@/lib/blob-path";
import {
  COMPUTER_LIMITS,
  runInComputer,
  vercelSandboxFactory,
} from "@/lib/computer/runtime";
import { runMetered } from "@/lib/computer/metering";
import { computerMeteringDeps } from "@/lib/computer/metering-store";
import { runAfterResponseInTenant } from "@/lib/db/tenant-client";

/**
 * ZOOKA Computer in the chat: run a short Python or Node program in an isolated sandbox and return
 * its output and the files it wrote. Offered only while COMPUTER_ENABLED is "true"; every run needs
 * the user's approval in the chat (it executes code and is usage-billed).
 */
export function createRunCode({
  organizationId,
  userId,
}: {
  organizationId: string;
  userId: string;
}) {
  return tool({
    description:
      "Run a short Python or Node.js program in an isolated sandbox (no network unless domains are listed, 1 vCPU, up to 2 minutes). Input files appear under ./in/; to deliver a file, write it under ./out/ and it is returned to the user as a private download link. Use it to calculate, transform data, or produce a file. Requires the user's approval before it runs. Each customer run holds workspace ZOOKA Credits before execution and settles them to the measured cost. Report the returned billingStatus and quote creditsCharged only when it is a number.",
    inputSchema: z.object({
      language: z.enum(["python", "node"]),
      code: z.string().min(1).max(COMPUTER_LIMITS.maxCodeBytes),
      files: z
        .array(
          z.object({ name: z.string().min(1).max(100), content: z.string() })
        )
        .max(COMPUTER_LIMITS.maxInputFiles)
        .optional(),
      allowedDomains: z.array(z.string().max(200)).max(10).optional(),
      timeoutSeconds: z.number().int().min(1).max(120).optional(),
    }),
    needsApproval: true,
    execute: async (
      { language, code, files, allowedDomains, timeoutSeconds },
      { toolCallId }
    ) => {
      const timeoutMs = Math.min(
        Math.max(
          timeoutSeconds ? timeoutSeconds * 1000 : COMPUTER_LIMITS.defaultTimeoutMs,
          1000
        ),
        COMPUTER_LIMITS.maxTimeoutMs
      );
      // Money is secured before any VM exists: credits held for a customer, or the owner's test
      // budget reserved for an internal workspace. Settled to the measured cost afterwards.
      const metered = await runMetered(
        { organizationId, userId, key: toolCallId, timeoutMs },
        () => runInComputer(
        {
          organizationId,
          language,
          code,
          files,
          allowedDomains,
          timeoutMs,
        },
        {
          createSandbox: vercelSandboxFactory(),
          store: (pathname, body, contentType) =>
            put(pathname, body, {
              access: "private",
              contentType,
              addRandomSuffix: false,
            }),
        }
      ),
        computerMeteringDeps((work) =>
          runAfterResponseInTenant({ organizationId, userId }, work)
        )
      );
      if (!metered.ok) {
        return {
          error: metered.error,
          ...(metered.neededCredits !== undefined
            ? { neededCredits: metered.neededCredits, balance: metered.balance }
            : {}),
          message:
            metered.error === "insufficient_credits"
              ? "The workspace does not have enough ZOOKA Credits for this run. Nothing ran and nothing was charged. Tell the user how many credits are needed and that they can top up from Billing."
              : metered.error === "duplicate_run"
                ? "This exact request was already submitted. Ask the user to check the earlier run for available execution and billing details."
                : "The program did not run and nothing was charged. Tell the user honestly and do not invent results.",
        };
      }
      const { result, billing } = metered;
      const billingEvidence = {
        billingStatus: billing.status,
        creditsCharged: billing.credits,
      };
      if (!result.ok) {
        return {
          error: result.error,
          runId: result.runId,
          ...billingEvidence,
          message:
            "The program did not run, so no output or file exists. Tell the user honestly and do not invent results.",
        };
      }
      const origin = await requestOrigin();
      const delivered = result.artifacts.map((artifact) => {
        const filePath = blobPathToUrl(artifact.pathname);
        return {
          name: artifact.name,
          path: filePath,
          url: absoluteFileUrl(filePath, origin),
          bytes: artifact.size,
          sha256: artifact.sha256,
        };
      });
      return {
        runId: result.runId,
        // Read by the execution classifier: a program that exited with an error is a failed call.
        success: result.exitCode === 0,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
        files: delivered,
        skippedFiles: result.skipped,
        durationMs: result.durationMs,
        ...billingEvidence,
        // ZOOKA Proof: a run that delivered a file must prove it; the first file is checked in the store.
        ...(delivered[0] ? { evidencePath: delivered[0].path } : {}),
        note:
          result.exitCode === 0
            ? "Report the output and give each file's exact link. Do not claim anything the output does not show."
            : "The program exited with an error. Show the error and do not claim success.",
      };
    },
  });
}
