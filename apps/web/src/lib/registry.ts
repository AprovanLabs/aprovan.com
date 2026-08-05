/**
 * A miniature of the Aprovan Registry SDK, small enough to run in the hero.
 *
 * The point of the product is that `tools.github.users.getByUsername(...)` is a
 * real typed call rather than a tool-call envelope, so the hero must not fake
 * it. Two pieces make that true here:
 *
 *   1. OPERATIONS — a dispatch table keyed by `namespace.group.operation`. The
 *      generated packages carry the same shape (method, templated path, param
 *      locations); adding an operation to the demo is one entry, not a code
 *      change.
 *   2. createTools() — a Proxy tree that turns *any* property path into a
 *      lookup in that table. Nothing is special-cased for the two operations
 *      the hero happens to call.
 *
 * Everything runs anonymously from the visitor's browser against GitHub's
 * public REST API, which is CORS-enabled and charges its 60/hr unauthenticated
 * budget to the caller's IP. No token is involved, so there is none to leak.
 */

// ---------------------------------------------------------------------------
// Dispatch table
// ---------------------------------------------------------------------------

/** Where a named argument goes once the request is built. */
export type ParamLocation = "path" | "query";

export interface OperationSpec {
  method: "GET";
  /** Templated path; `{name}` segments are filled from the `path` params. */
  path: string;
  params: Record<string, ParamLocation>;
  /** The vendor's own docs, as the generated packages link them from JSDoc. */
  docs: string;
}

export interface NamespaceSpec {
  baseUrl: string;
  headers: Record<string, string>;
}

export const NAMESPACES: Record<string, NamespaceSpec> = {
  github: {
    baseUrl: "https://api.github.com",
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  },
};

/**
 * `namespace.group.operation` → request shape. Only GET operations live here:
 * an anonymous browser demo has no business issuing writes.
 */
export const OPERATIONS: Record<string, OperationSpec> = {
  "github.users.getByUsername": {
    method: "GET",
    path: "/users/{username}",
    params: { username: "path" },
    docs: "https://docs.github.com/rest/users/users#get-a-user",
  },
  "github.repos.listForUser": {
    method: "GET",
    path: "/users/{username}/repos",
    params: {
      username: "path",
      type: "query",
      sort: "query",
      direction: "query",
      per_page: "query",
      page: "query",
    },
    docs: "https://docs.github.com/rest/repos/repos#list-repositories-for-a-user",
  },
  // Not called by the hero script — present so that "extend the table, get a
  // method" is demonstrably true rather than asserted.
  "github.repos.get": {
    method: "GET",
    path: "/repos/{owner}/{repo}",
    params: { owner: "path", repo: "path" },
    docs: "https://docs.github.com/rest/repos/repos#get-a-repository",
  },
};

// ---------------------------------------------------------------------------
// Failures
// ---------------------------------------------------------------------------

export type FailureKind =
  | "rate_limit"
  | "not_found"
  | "network"
  | "http"
  | "unknown_operation"
  | "aborted";

/**
 * A failed call. `kind` is what the UI switches on — the hero has to be able to
 * say "GitHub's anonymous rate limit is exhausted" rather than "403".
 */
export class RegistryError extends Error {
  readonly kind: FailureKind;
  readonly operation: string;
  readonly status?: number;

  constructor(
    kind: FailureKind,
    message: string,
    operation: string,
    status?: number,
  ) {
    super(message);
    this.name = "RegistryError";
    this.kind = kind;
    this.operation = operation;
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Call events (what the hero streams while the script runs)
// ---------------------------------------------------------------------------

export interface RateLimit {
  remaining: number;
  limit: number;
}

export interface CallEvent {
  /** Monotonic per-run id, so a settle event can find its pending row. */
  id: number;
  operation: string;
  status: "pending" | "ok" | "error";
  ms?: number;
  httpStatus?: number;
  rateLimit?: RateLimit;
}

// ---------------------------------------------------------------------------
// The typed surface
// ---------------------------------------------------------------------------

export interface GithubUser {
  login: string;
  name: string | null;
  public_repos: number;
  html_url: string;
}

export interface GithubRepo {
  name: string;
  stargazers_count?: number;
  html_url: string;
}

export interface ListForUserParams {
  username: string;
  per_page?: number;
  page?: number;
  sort?: "created" | "updated" | "pushed" | "full_name";
  direction?: "asc" | "desc";
  type?: "all" | "owner" | "member";
}

/**
 * The shape the script is written against. In the real product this is
 * generated from the provider's OpenAPI document; here it is hand-declared for
 * the three operations above and asserted over the Proxy, which is exactly what
 * the generated packages do at runtime.
 */
export interface Tools {
  github: {
    users: {
      getByUsername(args: { username: string }): Promise<GithubUser>;
    };
    repos: {
      listForUser(args: ListForUserParams): Promise<GithubRepo[]>;
      get(args: { owner: string; repo: string }): Promise<unknown>;
    };
  };
}

// ---------------------------------------------------------------------------
// Request building
// ---------------------------------------------------------------------------

interface RunContext {
  onEvent?: (event: CallEvent) => void;
  signal?: AbortSignal;
  seq: number;
}

function buildUrl(
  spec: OperationSpec,
  namespace: NamespaceSpec,
  args: Record<string, unknown>,
): string {
  const url = new URL(
    spec.path.replace(/\{(\w+)\}/g, (_match, key: string) => {
      const value = args[key];
      if (value === undefined || value === null || value === "") {
        throw new TypeError(`Missing required path parameter "${key}"`);
      }
      return encodeURIComponent(String(value));
    }),
    namespace.baseUrl,
  );

  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue;
    // Path params are already spent on the template; everything else the
    // operation declares (or that the caller passes through) becomes a query.
    if (spec.params[key] === "path") continue;
    url.searchParams.set(key, String(value));
  }

  return url.toString();
}

function readRateLimit(response: Response): RateLimit | undefined {
  const remaining = response.headers.get("x-ratelimit-remaining");
  const limit = response.headers.get("x-ratelimit-limit");
  if (remaining === null || limit === null) return undefined;
  return { remaining: Number(remaining), limit: Number(limit) };
}

/**
 * True when GitHub refused us because the anonymous budget is gone, as opposed
 * to the many other things a 403 can mean.
 */
function isRateLimited(
  response: Response,
  rateLimit: RateLimit | undefined,
  body: unknown,
): boolean {
  if (response.status !== 403 && response.status !== 429) return false;
  if (rateLimit && rateLimit.remaining === 0) return true;
  const message =
    typeof body === "object" && body !== null && "message" in body
      ? String((body as { message: unknown }).message)
      : "";
  return /rate limit/i.test(message);
}

async function invoke(
  operation: string,
  args: Record<string, unknown>,
  ctx: RunContext,
): Promise<unknown> {
  const spec = OPERATIONS[operation];
  if (!spec) {
    throw new RegistryError(
      "unknown_operation",
      `No operation "${operation}" in the registry.`,
      operation,
    );
  }
  const namespace = NAMESPACES[operation.split(".")[0]];
  if (!namespace) {
    throw new RegistryError(
      "unknown_operation",
      `No namespace for "${operation}".`,
      operation,
    );
  }

  const url = buildUrl(spec, namespace, args);
  const id = ++ctx.seq;
  const started =
    typeof performance === "undefined" ? Date.now() : performance.now();
  const elapsed = () =>
    Math.round(
      (typeof performance === "undefined" ? Date.now() : performance.now()) -
        started,
    );

  ctx.onEvent?.({ id, operation, status: "pending" });

  let response: Response;
  try {
    response = await fetch(url, {
      method: spec.method,
      headers: namespace.headers,
      // GitHub sends `max-age=60`, so a second Run inside a minute would be
      // answered from the browser's disk cache: a 2 ms "latency", a frozen
      // rate-limit header, and a demo that is no longer demonstrating a call.
      cache: "no-store",
      signal: ctx.signal,
    });
  } catch (cause) {
    const aborted =
      ctx.signal?.aborted ||
      (cause instanceof DOMException && cause.name === "AbortError");
    const error = aborted
      ? new RegistryError("aborted", "Run cancelled.", operation)
      : new RegistryError(
          "network",
          "Couldn't reach api.github.com — check your connection and try again.",
          operation,
        );
    ctx.onEvent?.({ id, operation, status: "error", ms: elapsed() });
    throw error;
  }

  const ms = elapsed();
  const rateLimit = readRateLimit(response);
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    ctx.onEvent?.({
      id,
      operation,
      status: "error",
      ms,
      httpStatus: response.status,
      rateLimit,
    });

    if (isRateLimited(response, rateLimit, body)) {
      throw new RegistryError(
        "rate_limit",
        "GitHub's anonymous rate limit (60/hr) is exhausted — try again later.",
        operation,
        response.status,
      );
    }
    if (response.status === 404) {
      throw new RegistryError(
        "not_found",
        `GitHub has no record matching that request (404 from ${operation}).`,
        operation,
        404,
      );
    }
    const message =
      typeof body === "object" && body !== null && "message" in body
        ? String((body as { message: unknown }).message)
        : response.statusText;
    throw new RegistryError(
      "http",
      `GitHub returned ${response.status}: ${message}`,
      operation,
      response.status,
    );
  }

  ctx.onEvent?.({
    id,
    operation,
    status: "ok",
    ms,
    httpStatus: response.status,
    rateLimit,
  });
  return body;
}

// ---------------------------------------------------------------------------
// The namespace proxy
// ---------------------------------------------------------------------------

/**
 * One node in the `tools.<namespace>.<group>.<operation>` chain.
 *
 * The target is a function so that any node is callable — which node is a
 * *valid* call is decided by the dispatch table at apply time, not by the depth
 * of the chain. Symbol keys and `then` return undefined: without the `then`
 * guard, `await tools.github` would treat the node as a thenable and hang.
 */
function node(path: readonly string[], ctx: RunContext): unknown {
  const target = function proxyNode() {} as unknown as object;
  return new Proxy(target, {
    get(_target, key) {
      if (typeof key !== "string" || key === "then") return undefined;
      return node([...path, key], ctx);
    },
    apply(_target, _thisArg, argumentsList: unknown[]) {
      const args = (argumentsList[0] ?? {}) as Record<string, unknown>;
      return invoke(path.join("."), args, ctx);
    },
  });
}

export interface CreateToolsOptions {
  onEvent?: (event: CallEvent) => void;
  signal?: AbortSignal;
}

/** Build a `tools` root bound to one run (its event stream and abort signal). */
export function createTools(options: CreateToolsOptions = {}): Tools {
  const ctx: RunContext = { ...options, seq: 0 };
  return node([], ctx) as Tools;
}
