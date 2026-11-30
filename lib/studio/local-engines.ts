import { spawnSync } from "node:child_process";

/**
 * Real readiness for the local media engines (#340).
 *
 * The Studio panel used to report the local engines as ready unconditionally,
 * while the same deployment answered render with `spawn ffmpeg ENOENT`. READY
 * must mean "can run a real operation now", so this asks the binaries
 * themselves: `ffmpeg -version` and `ffprobe -version`, the same names the
 * render and media code spawn. A missing binary fails instantly (ENOENT);
 * a present one answers in milliseconds. The answer is cached per process.
 */
export const LOCAL_ENGINE_BINARIES = ["ffmpeg", "ffprobe"] as const;
export type LocalEngineBinary = (typeof LOCAL_ENGINE_BINARIES)[number];

export type LocalEngineReadiness =
  | { ready: true; missing: []; detail: string }
  | { ready: false; missing: LocalEngineBinary[]; detail: string };

type Probe = (binary: LocalEngineBinary) => boolean;

const CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; value: LocalEngineReadiness } | null = null;

export const defaultProbe: Probe = (binary) => {
  try {
    const result = spawnSync(binary, ["-version"], {
      stdio: "ignore",
      timeout: 3000,
      windowsHide: true,
    });
    return result.error === undefined && result.status === 0;
  } catch {
    return false;
  }
};

export function localEngineReadiness(
  probe: Probe = defaultProbe,
  now: number = Date.now()
): LocalEngineReadiness {
  if (probe === defaultProbe && cache && now - cache.at < CACHE_MS) {
    return cache.value;
  }
  const missing = LOCAL_ENGINE_BINARIES.filter((binary) => !probe(binary));
  const value: LocalEngineReadiness =
    missing.length === 0
      ? { ready: true, missing: [], detail: "ffmpeg and ffprobe answered on this server" }
      : {
          ready: false,
          missing,
          detail: `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not installed on this server, so render and edit cannot run`,
        };
  if (probe === defaultProbe) {
    cache = { at: now, value };
  }
  return value;
}

/** Test seam: forget the cached probe. */
export function resetLocalEngineCache() {
  cache = null;
}
