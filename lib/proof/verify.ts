import { blobUrlToPath, isWorkspaceBlobPath } from "@/lib/blob-path";
import type { Proof } from "@/lib/proof/evidence";

/**
 * ZOOKA Proof, step 2: check the evidence instead of trusting it.
 *
 * A tool returning "/api/files/..." only claims a file. Here the server asks the store itself:
 * is the path inside the caller's workspace, does the object exist, is it non-empty. The facts
 * recorded (size, type, etag fingerprint, stored time) come from the store's metadata, never
 * from the tool's output, so an agent cannot write its own evidence.
 */

export type BlobHead = (pathname: string) => Promise<{
  size: number;
  contentType?: string;
  etag?: string;
  uploadedAt?: Date | string;
} | null>;

export type VerifyOptions = {
  organizationId: string;
  head: BlobHead;
  timeoutMs?: number;
  now?: () => Date;
};

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("verification_timeout")),
      ms
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export async function verifyProof(
  proof: Proof,
  options: VerifyOptions
): Promise<Proof> {
  if (proof.status !== "PROVEN" || !proof.ref) return proof;
  const checkedAt = (options.now ?? (() => new Date()))().toISOString();

  if (proof.kind !== "file") {
    return {
      ...proof,
      verification: "CLAIMED",
      reason: "not_checkable_yet",
      checkedAt,
    };
  }

  let pathname: string | null;
  try {
    pathname = blobUrlToPath(proof.ref);
  } catch {
    return {
      ...proof,
      verification: "REJECTED",
      reason: "invalid_file_path",
      checkedAt,
    };
  }
  if (pathname === null) {
    // A link to somewhere else (a provider's page, a public site): real perhaps, not ours to check.
    return {
      ...proof,
      verification: "CLAIMED",
      reason: "external_link",
      checkedAt,
    };
  }
  if (!isWorkspaceBlobPath(pathname, options.organizationId)) {
    return {
      ...proof,
      verification: "REJECTED",
      reason: "outside_workspace",
      checkedAt,
    };
  }

  let meta: Awaited<ReturnType<BlobHead>>;
  try {
    meta = await withTimeout(options.head(pathname), options.timeoutMs ?? 2500);
  } catch (error) {
    const missing =
      error instanceof Error &&
      /not.?found|does not exist|404/i.test(`${error.name} ${error.message}`);
    return missing
      ? {
          ...proof,
          verification: "REJECTED",
          reason: "file_not_found",
          checkedAt,
        }
      : {
          ...proof,
          verification: "CLAIMED",
          reason: "check_unavailable",
          checkedAt,
        };
  }
  if (!meta)
    return {
      ...proof,
      verification: "REJECTED",
      reason: "file_not_found",
      checkedAt,
    };
  if (!(meta.size > 0)) {
    return {
      ...proof,
      verification: "REJECTED",
      reason: "empty_file",
      checkedAt,
      facts: { size: meta.size },
    };
  }
  const storedAt =
    meta.uploadedAt instanceof Date
      ? meta.uploadedAt.toISOString()
      : meta.uploadedAt;
  return {
    ...proof,
    verification: "VERIFIED",
    checkedAt,
    facts: {
      size: meta.size,
      contentType: meta.contentType,
      etag: meta.etag,
      storedAt,
    },
  };
}

/** The production store: Vercel Blob metadata, no download. */
export function vercelBlobHead(): BlobHead {
  return async (pathname) => {
    const { head } = await import("@vercel/blob");
    const meta = await head(pathname);
    return {
      size: meta.size,
      contentType: meta.contentType,
      etag: meta.etag,
      uploadedAt: meta.uploadedAt,
    };
  };
}
