import { tool } from "ai";
import { z } from "zod";
import { getIntegrationTokens } from "@/lib/integrations/catalog";
import { getFreshGitHubOAuthToken } from "@/lib/integrations/github/token-refresh";
import { getOAuthAccessToken, getStoredOAuthTokenBundle } from "@/lib/integrations/oauth/store";
import { type ConnectorState, reauthorizationUrl } from "@/lib/agent/connector-status";

/**
 * GitHub tools for the workspace agent. They reuse the workspace's stored
 * GitHub OAuth connection (scope: repo, read:user).
 *
 * Safety rules:
 *  - Read tools run without approval.
 *  - Every write tool sets `needsApproval: true`, so the user confirms each
 *    write in the chat before it executes.
 *  - Commits are never made to a repository's default branch. The agent works
 *    on a separate branch and opens a pull request; merging stays manual.
 */

const API = "https://api.github.com";
const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,200}$/;
const MAX_TEXT = 8000;

const repoSchema = {
  owner: z.string().regex(NAME).describe("Repository owner (user or org)."),
  repo: z.string().regex(NAME).describe("Repository name."),
};

const NOT_CONNECTED =
  "GitHub is not connected for this workspace. Connect it from Settings → Integrations first.";

/**
 * Every failure carries the real HTTP status (null when no request was sent), a stable code and
 * the connector state, so "GitHub failed" is never reported without the reason GitHub gave.
 */
type GhFailure = {
  ok: false;
  error: string;
  status: number | null;
  code: "not_connected" | "auth_expired" | "permission_denied" | "not_found" | "network_error" | "provider_error";
  state: ConnectorState;
  /** Scopes GitHub says the token has, and the scopes the endpoint wanted (headers, not secrets). */
  scopes?: string;
  acceptedScopes?: string;
};

type GhResult = { ok: true; data: unknown; status: number; hasNextPage: boolean } | GhFailure;

/**
 * The credential the GitHub card shows: the OAuth App connection first, then a token pasted on
 * the workspace connection. The tools read only the OAuth store before, so a workspace that
 * pasted a token saw "connected" on the card and "not connected" here.
 */
async function githubToken(organizationId: string) {
  // An expired OAuth token was preferred over a working one: production 2026-11-29, the OAuth row
  // expired on 2026-11-19 and every GitHub read answered "GitHub rejected the stored token" while
  // a valid token sat in integration_connection. The OAuth token is used only while it is current.
  // The OAuth token expires every 8 hours; it is refreshed with its stored refresh token first.
  const fresh = await getFreshGitHubOAuthToken(organizationId).catch(() => null);
  if (fresh) return fresh;
  const bundle = await getStoredOAuthTokenBundle(organizationId, "github").catch(() => null);
  const stored = await getIntegrationTokens(organizationId, "github").catch(() => null);
  if (typeof stored?.accessToken === "string" && stored.accessToken) return stored.accessToken;
  // Nothing else stored: the expired token still yields an honest AUTH_EXPIRED from GitHub.
  return (bundle?.tokens.accessToken as string | undefined) ?? (await getOAuthAccessToken(organizationId, "github"));
}

async function gh(
  organizationId: string,
  path: string,
  init?: { method: string; body?: unknown }
): Promise<GhResult> {
  const token = await githubToken(organizationId);
  if (!token) {
    return { ok: false, error: NOT_CONNECTED, status: null, code: "not_connected", state: "NOT_CONNECTED" };
  }
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "zooka-ai-agent",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      error: timedOut ? "GitHub did not answer within 15 seconds." : "GitHub could not be reached.",
      status: null,
      code: "network_error",
      state: "PROVIDER_UNAVAILABLE",
    };
  }
  const scopes = response.headers.get("x-oauth-scopes") ?? undefined;
  const acceptedScopes = response.headers.get("x-accepted-oauth-scopes") ?? undefined;
  if (response.status === 401) {
    return {
      ok: false,
      error: "GitHub returned 401: the stored token was rejected (expired or revoked). Reauthorize GitHub.",
      status: 401,
      code: "auth_expired",
      state: "AUTH_EXPIRED",
    };
  }
  if (response.status === 403) {
    const sso = response.headers.get("x-github-sso");
    const rateLimited = response.headers.get("x-ratelimit-remaining") === "0";
    return {
      ok: false,
      error: rateLimited
        ? "GitHub returned 403: API rate limit reached for this token."
        : sso
          ? "GitHub returned 403: the organization requires SSO authorization for this token."
          : "GitHub returned 403: the token lacks permission for this repository or action.",
      status: 403,
      code: rateLimited ? "provider_error" : "permission_denied",
      state: rateLimited ? "PROVIDER_UNAVAILABLE" : "PERMISSION_DENIED",
      scopes,
      acceptedScopes,
    };
  }
  if (response.status === 404) {
    return {
      ok: false,
      // GitHub answers 404, not 403, for a private repository the token cannot see.
      error: "GitHub returned 404: not found, or a private repository this token cannot access.",
      status: 404,
      code: "not_found",
      state: "TOOL_EXECUTION_FAILED",
      scopes,
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      error: `GitHub returned ${response.status}.`,
      status: response.status,
      code: "provider_error",
      state: response.status >= 500 ? "PROVIDER_UNAVAILABLE" : "TOOL_EXECUTION_FAILED",
    };
  }
  if (response.status === 204) {
    return { ok: true, data: null, status: 204, hasNextPage: false };
  }
  return { ok: true, data: await response.json(), status: response.status, hasNextPage: /rel="next"/.test(response.headers.get("link") ?? "") };
}

/** The shape every GitHub tool returns on failure: status, code, state and a reconnect link. */
function failed(result: GhFailure, returnTo: string | null) {
  const reconnect =
    result.state === "NOT_CONNECTED" || result.state === "AUTH_EXPIRED" || result.state === "PERMISSION_DENIED";
  return {
    ok: false as const,
    error: result.error,
    status: result.status,
    code: result.code,
    state: result.state,
    ...(result.scopes !== undefined ? { scopes: result.scopes } : {}),
    ...(result.acceptedScopes !== undefined ? { acceptedScopes: result.acceptedScopes } : {}),
    ...(reconnect ? { reauthorizeUrl: reauthorizationUrl("github", returnTo) } : {}),
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function clip(text: string) {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…[truncated]` : text;
}

function encodePath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function defaultBranch(
  organizationId: string,
  owner: string,
  repo: string
): Promise<{ ok: true; name: string } | GhFailure> {
  const result = await gh(organizationId, `/repos/${owner}/${repo}`);
  if (!result.ok) {
    return result;
  }
  const name = str(asRecord(result.data).default_branch);
  return name
    ? { ok: true, name }
    : {
        ok: false,
        error: "Could not determine the default branch.",
        status: result.status,
        code: "provider_error",
        state: "TOOL_EXECUTION_FAILED",
      };
}

/**
 * ZOOKA Proof: does this commit exist in this repository, seen with the workspace's own GitHub
 * connection? true / false / null (cannot tell: not connected, rate limited, network).
 */
export async function githubCommitExists(
  organizationId: string,
  owner: string,
  repo: string,
  sha: string
): Promise<{ exists: true; date?: string } | { exists: false } | null> {
  const result = await gh(organizationId, `/repos/${owner}/${repo}/commits/${encodeURIComponent(sha)}`);
  if (result.ok) {
    const date = str(asRecord(asRecord(asRecord(result.data).commit).committer).date);
    return { exists: true, ...(date ? { date } : {}) };
  }
  return result.status === 404 || result.status === 422 ? { exists: false } : null;
}

export function createGitHubTools(organizationId: string, options: { chatId?: string } = {}) {
  const returnTo = options.chatId ? `/chat/${options.chatId}` : null;
  return {
    listGitHubRepos: tool({
      description:
        "List repositories the connected GitHub account can access, most recently updated first.",
      inputSchema: z.object({
        maxResults: z.number().int().min(1).max(30).optional(),
      }),
      execute: async ({ maxResults }) => {
        const result = await gh(
          organizationId,
          `/user/repos?sort=updated&per_page=${maxResults ?? 15}`
        );
        if (!result.ok) {
          return failed(result, returnTo);
        }
        const items = Array.isArray(result.data) ? result.data : [];
        return {
          repos: items.map((item) => {
            const r = asRecord(item);
            return {
              fullName: str(r.full_name),
              private: r.private === true,
              defaultBranch: str(r.default_branch),
              updatedAt: str(r.updated_at),
            };
          }),
        };
      },
    }),

    readGitHubFile: tool({
      description:
        "Read a text file, or list a directory, from a GitHub repository. Optionally pass a branch, tag or commit in `ref`.",
      inputSchema: z.object({
        ...repoSchema,
        path: z.string().max(500).describe("File or directory path; empty for the repo root."),
        ref: z.string().regex(BRANCH).optional(),
      }),
      execute: async ({ owner, repo, path, ref }) => {
        const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
        const result = await gh(
          organizationId,
          `/repos/${owner}/${repo}/contents/${encodePath(path)}${query}`
        );
        if (!result.ok) {
          return failed(result, returnTo);
        }
        if (Array.isArray(result.data)) {
          return {
            type: "directory",
            entries: result.data.slice(0, 100).map((item) => {
              const r = asRecord(item);
              return { name: str(r.name), type: str(r.type), size: r.size };
            }),
          };
        }
        const file = asRecord(result.data);
        if (str(file.encoding) !== "base64" || !str(file.content)) {
          return { error: "This path is not a readable text file." };
        }
        const text = Buffer.from(str(file.content), "base64").toString("utf8");
        return { type: "file", path: str(file.path), sha: str(file.sha), content: clip(text) };
      },
    }),

    listGitHubIssues: tool({
      description:
        "Read one bounded page of repository issue/PR metadata, not file contents, CI checks or logs. Continue with nextPage while hasMore; never infer a full repository audit from a page.",
      inputSchema: z.object({
        ...repoSchema,
        state: z.enum(["open", "closed", "all"]).optional(),
        kind: z.enum(["issue", "pull_request", "all"]).optional(),
        page: z.number().int().min(1).max(1000).optional(),
        maxResults: z.number().int().min(1).max(100).optional(),
      }),
      execute: async ({ owner, repo, state, kind, page, maxResults }) => {
        const currentPage = page ?? 1;
        const pageSize = maxResults ?? 30;
        const result = await gh(
          organizationId,
          `/repos/${owner}/${repo}/issues?state=${state ?? "open"}&per_page=${pageSize}&page=${currentPage}`
        );
        if (!result.ok) return failed(result, returnTo);
        if (!Array.isArray(result.data)) return { error: "github_invalid_page", state: "NOT_VERIFIED", items: [] };
        const fetched = result.data;
        const rows = fetched.map((item) => {
          const r = asRecord(item);
          const isPullRequest = r.pull_request !== undefined;
          return {
            number: r.number,
            title: str(r.title).slice(0, 200),
            state: str(r.state),
            kind: isPullRequest ? "pull_request" : "issue",
            isPullRequest,
            url: str(r.html_url),
            author: str(asRecord(r.user).login),
            updatedAt: str(r.updated_at),
          };
        }).filter((item) => !kind || kind === "all" || item.kind === kind);
        return {
          items: rows,
          page: currentPage,
          pageSize,
          returnedCount: rows.length,
          fetchedCount: fetched.length,
          hasMore: result.hasNextPage,
          nextPage: result.hasNextPage ? currentPage + 1 : null,
          completeRepository: currentPage === 1 && !result.hasNextPage,
          evidenceScope: "issue_and_pull_request_metadata_only",
          inspectedFiles: false,
          inspectedChecks: false,
          inspectedLogs: false,
        };
      },
    }),

    createGitHubIssue: tool({
      description:
        "Open a new issue in a repository. Requires the user's approval before it runs.",
      inputSchema: z.object({
        ...repoSchema,
        title: z.string().trim().min(3).max(200),
        body: z.string().trim().max(5000).optional(),
      }),
      needsApproval: true,
      execute: async ({ owner, repo, title, body }) => {
        const result = await gh(organizationId, `/repos/${owner}/${repo}/issues`, {
          method: "POST",
          body: { title, body },
        });
        if (!result.ok) {
          return failed(result, returnTo);
        }
        const r = asRecord(result.data);
        return { created: true, number: r.number, url: str(r.html_url) };
      },
    }),

    commentOnGitHubIssue: tool({
      description:
        "Add a comment to an issue or pull request. Requires the user's approval before it runs.",
      inputSchema: z.object({
        ...repoSchema,
        number: z.number().int().positive(),
        body: z.string().trim().min(1).max(5000),
      }),
      needsApproval: true,
      execute: async ({ owner, repo, number, body }) => {
        const result = await gh(
          organizationId,
          `/repos/${owner}/${repo}/issues/${number}/comments`,
          { method: "POST", body: { body } }
        );
        if (!result.ok) {
          return failed(result, returnTo);
        }
        return { created: true, url: str(asRecord(result.data).html_url) };
      },
    }),

    commitGitHubFile: tool({
      description:
        "Create or update one file by committing it to a NON-default branch (the branch is created from the default branch if missing). Committing to the default branch is refused; open a pull request afterwards. Requires the user's approval before it runs.",
      inputSchema: z.object({
        ...repoSchema,
        branch: z.string().regex(BRANCH),
        path: z.string().min(1).max(500),
        content: z.string().max(100_000),
        message: z.string().trim().min(3).max(200),
      }),
      needsApproval: true,
      execute: async ({ owner, repo, branch, path, content, message }) => {
        const base = await defaultBranch(organizationId, owner, repo);
        if (!base.ok) {
          return failed(base, returnTo);
        }
        if (branch === base.name) {
          return {
            error: `Refusing to commit to the default branch "${base.name}". Use a separate branch and open a pull request.`,
          };
        }
        const ref = await gh(
          organizationId,
          `/repos/${owner}/${repo}/git/ref/heads/${encodePath(branch)}`
        );
        if (!ref.ok && ref.status !== 404) {
          return failed(ref, returnTo);
        }
        if (!ref.ok) {
          const baseRef = await gh(
            organizationId,
            `/repos/${owner}/${repo}/git/ref/heads/${encodePath(base.name)}`
          );
          if (!baseRef.ok) {
            return failed(baseRef, returnTo);
          }
          const sha = str(asRecord(asRecord(baseRef.data).object).sha);
          const created = await gh(organizationId, `/repos/${owner}/${repo}/git/refs`, {
            method: "POST",
            body: { ref: `refs/heads/${branch}`, sha },
          });
          if (!created.ok) {
            return failed(created, returnTo);
          }
        }
        const existing = await gh(
          organizationId,
          `/repos/${owner}/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`
        );
        if (!existing.ok && existing.status !== 404) {
          return failed(existing, returnTo);
        }
        const existingSha = existing.ok ? str(asRecord(existing.data).sha) : "";
        const put = await gh(
          organizationId,
          `/repos/${owner}/${repo}/contents/${encodePath(path)}`,
          {
            method: "PUT",
            body: {
              message,
              branch,
              content: Buffer.from(content, "utf8").toString("base64"),
              ...(existingSha ? { sha: existingSha } : {}),
            },
          }
        );
        if (!put.ok) {
          return failed(put, returnTo);
        }
        const commit = asRecord(asRecord(put.data).commit);
        const sha = str(commit.sha);
        return {
          committed: true,
          branch,
          commitUrl: str(commit.html_url),
          // ZOOKA Proof: "owner/repo:sha", checked against GitHub after the call.
          ...(sha ? { commitRef: `${owner}/${repo}:${sha}` } : {}),
        };
      },
    }),

    createGitHubPullRequest: tool({
      description:
        "Open a pull request from a branch into the repository's default branch. It never merges. Requires the user's approval before it runs.",
      inputSchema: z.object({
        ...repoSchema,
        head: z.string().regex(BRANCH).describe("Branch that contains the changes."),
        title: z.string().trim().min(3).max(200),
        body: z.string().trim().max(5000).optional(),
      }),
      needsApproval: true,
      execute: async ({ owner, repo, head, title, body }) => {
        const base = await defaultBranch(organizationId, owner, repo);
        if (!base.ok) {
          return failed(base, returnTo);
        }
        if (head === base.name) {
          return { error: "The head branch must differ from the default branch." };
        }
        const result = await gh(organizationId, `/repos/${owner}/${repo}/pulls`, {
          method: "POST",
          body: { title, body, head, base: base.name },
        });
        if (!result.ok) {
          return failed(result, returnTo);
        }
        const r = asRecord(result.data);
        return { created: true, number: r.number, url: str(r.html_url) };
      },
    }),
  };
}
