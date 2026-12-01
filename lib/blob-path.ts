const FILES_PREFIX = "/api/files/";

/**
 * One path segment, as Next hands it to the route.
 *
 * `@vercel/blob` returns a URL-encoded pathname, so a real Arabic export arrives here as
 * `%D8%AE%D8%B7%D8%A9` and not as `خطة`. The segment is therefore checked twice: as it arrives, and
 * again after decoding, because `%2E%2E` is `..` and `%2F` is a separator. Accepting the encoded
 * form is what makes an Arabic download work; decoding it before the check is what keeps another
 * workspace out of reach.
 */
function isSafeSegment(segment: string): boolean {
  if (segment === "" || segment === "." || segment === "..") return false;
  if (/[\\/%]/.test(segment.replace(/%[0-9A-Fa-f]{2}/g, ""))) return false;

  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // A stray `%` is not an encoding, it is a malformed segment.
    return false;
  }
  return (
    decoded !== "" &&
    decoded !== "." &&
    decoded !== ".." &&
    !/[\\/\0]/.test(decoded)
  );
}

export function isWorkspaceBlobPath(pathname: string, organizationId: string) {
  const segments = pathname.split("/");
  return (
    segments.length >= 2 &&
    segments[0] === organizationId &&
    segments.every(isSafeSegment)
  );
}

export function blobPathToUrl(pathname: string) {
  return FILES_PREFIX + pathname.split("/").map(encodeURIComponent).join("/");
}

export function blobUrlToPath(url: string) {
  if (!url.startsWith(FILES_PREFIX)) {
    return null;
  }
  try {
    const segments = url
      .slice(FILES_PREFIX.length)
      .split("/")
      .map(decodeURIComponent);
    if (segments.some((segment) => segment.includes("/"))) {
      throw new Error("Invalid blob path");
    }
    return segments.join("/");
  } catch {
    throw new Error("Invalid blob path");
  }
}
