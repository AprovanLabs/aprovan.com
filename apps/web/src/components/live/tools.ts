/**
 * The `tools` root every scenario runs against, and the span bookkeeping around
 * it.
 *
 * Three namespaces, two very different transports, one rail:
 *
 *   - `github.*` is a plain `fetch` from this page against GitHub's public REST
 *     API, dispatched through {@link createTools} in `lib/registry` — the same
 *     Proxy-over-a-dispatch-table the hero has always used. No sandbox, no
 *     interpreter, no WebAssembly. This is what makes scenario 1 free.
 *   - `sandbox.*` and `vfs.*` land in the shared bashkit sandbox. The
 *     interpreter is imported on the first such call and not before.
 *
 * The proxy tree here is hand-rolled rather than patchwork's `assembleTools`
 * for one reason, and it is a load-bearing one: importing `@aprovan/patchwork`
 * statically pulls in the esbuild-wasm JS host, and scenario 1 must be able to
 * run without any of the compiler in memory. A widget's calls still go through
 * patchwork's own proxy — that half is untouched — so the contrast the rail is
 * drawing is a real one.
 *
 * Interpreter boot time is deliberately outside the span. A first
 * `sandbox.exec` that reported "3,400 ms" because it happened to be the call
 * that paid for a 6 MB download would be a true number and a dishonest one.
 */
import {
  createTools,
  RegistryError,
  type CallEvent,
  type RateLimit,
} from "../../lib/registry";
import { loadSandbox } from "./sandbox";
import { mergeSpan, nextSpanId, type Span, type SpanOrigin } from "./spans";

export type { RateLimit } from "../../lib/registry";

// ---------------------------------------------------------------------------
// The GitHub response cache
// ---------------------------------------------------------------------------

/**
 * Every `github.*` response this tab has already received, keyed by operation
 * and arguments.
 *
 * This exists because the panel loops. GitHub charges an anonymous visitor's IP
 * sixty requests an hour, and a carousel that re-fetched on every pass would
 * spend that in about four minutes and then show nothing but 403s. With the
 * cache the network cost of leaving the tab open is bounded by the size of
 * `LOOP_HANDLES` — two requests per account, once, and never again.
 *
 * A cached answer is still dispatched through the same proxy and still opens
 * and settles a real span; it is marked `cached` so the rail does not imply a
 * round trip that did not happen.
 *
 * Failures are cached only when repeating them would tell the visitor nothing
 * new: a rate limit and a 404 are properties of the request, and re-issuing
 * them every eight seconds would burn the very budget this cache protects. A
 * network error is not cached, because the network may come back.
 */
const responses = new Map<string, Promise<unknown>>();

/** Cleared by the panel's Reset, so a visitor can genuinely start over. */
export function resetResponseCache(): void {
  responses.clear();
}

/** How many distinct GitHub responses this tab is holding. */
export function cachedResponseCount(): number {
  return responses.size;
}

/** Key-order-independent, so `{a,b}` and `{b,a}` are one entry. */
function cacheKey(operation: string, args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort();
  return `${operation}|${keys.map((key) => `${key}=${String(args[key])}`).join("&")}`;
}

function isWorthCaching(error: unknown): boolean {
  return (
    error instanceof RegistryError &&
    (error.kind === "rate_limit" || error.kind === "not_found")
  );
}

/** The flattened call shape every proxy layer on this page agrees on. */
export type Dispatch = (
  namespace: string,
  procedure: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

export interface DispatchOptions {
  origin: SpanOrigin;
  /** Called with every open and every settle; ids repeat, rows do not. */
  onSpan: (span: Span) => void;
  onRateLimit?: (limit: RateLimit) => void;
  signal?: AbortSignal;
}

/** Namespaces the panel knows how to route. Anything else is a scenario bug. */
const SANDBOX_NAMESPACES = new Set(["sandbox", "vfs"]);

/**
 * Build a dispatcher bound to one origin. The script and the mounted widget get
 * separate dispatchers over the same sandbox, which is exactly how their calls
 * end up on the same rail with different marks.
 */
export function createDispatch(options: DispatchOptions): Dispatch {
  const { origin, onSpan, onRateLimit, signal } = options;

  // `lib/registry` numbers its events per tools-root; the rail numbers spans
  // per page. One map per dispatcher translates between them.
  const spanIds = new Map<number, number>();
  const onEvent = (event: CallEvent): void => {
    if (event.rateLimit) onRateLimit?.(event.rateLimit);
    let id = spanIds.get(event.id);
    if (id === undefined) {
      id = nextSpanId();
      spanIds.set(event.id, id);
    }
    onSpan({
      id,
      operation: event.operation,
      origin,
      status: event.status,
      ...(event.ms === undefined ? {} : { ms: event.ms }),
      ...(event.httpStatus === undefined ? {} : { httpStatus: event.httpStatus }),
    });
  };

  const github = createTools({ onEvent, ...(signal ? { signal } : {}) }) as unknown as Record<
    string,
    unknown
  >;

  return async function dispatch(namespace, procedure, args) {
    if (namespace === "github") {
      const operation = `${namespace}.${procedure}`;
      const key = cacheKey(operation, args);
      const hit = responses.get(key);

      if (hit) {
        // Opened and settled like any other span, with the duration this
        // lookup actually took, and marked so the rail can say where the
        // bytes came from.
        const id = nextSpanId();
        onSpan({ id, operation, origin, status: "pending", cached: true });
        const started = performance.now();
        try {
          const value = await hit;
          onSpan({
            id,
            operation,
            origin,
            status: "ok",
            ms: Math.round(performance.now() - started),
            cached: true,
          });
          return value;
        } catch (error) {
          onSpan({
            id,
            operation,
            origin,
            status: "error",
            ms: Math.round(performance.now() - started),
            cached: true,
          });
          throw error;
        }
      }

      const path = [operation.split(".")[0], ...procedure.split(".")];
      let node: unknown = github;
      for (const segment of path) {
        node = (node as Record<string, unknown>)[segment];
      }
      const call = (node as (input: Record<string, unknown>) => Promise<unknown>)(
        args,
      );
      responses.set(key, call);
      // A failure only stays cached when repeating it would spend budget to
      // reprint the same sentence — see the header note.
      void call.catch((error: unknown) => {
        if (!isWorthCaching(error)) responses.delete(key);
      });
      return call;
    }

    if (!SANDBOX_NAMESPACES.has(namespace)) {
      throw new Error(
        `No such namespace: ${namespace}. This page routes github.*, sandbox.* and vfs.*.`,
      );
    }

    // Boot before the clock starts — see the header note. A boot that fails is
    // reported as what it is: the 6 MB interpreter never arrived, so this call
    // has nowhere to go. Scenario 1 does not come through here at all, which is
    // what keeps it working when this fails.
    let live;
    try {
      live = await loadSandbox();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `The bash interpreter (6 MB of WebAssembly) did not start, so ${namespace}.${procedure} cannot run — ${detail}`,
      );
    }
    const id = nextSpanId();
    const operation = `${namespace}.${procedure}`;
    onSpan({ id, operation, origin, status: "pending" });
    const started = performance.now();
    try {
      const value = await live.call(namespace, procedure, args);
      onSpan({
        id,
        operation,
        origin,
        status: "ok",
        ms: Math.round(performance.now() - started),
      });
      return value;
    } catch (error) {
      onSpan({
        id,
        operation,
        origin,
        status: "error",
        ms: Math.round(performance.now() - started),
      });
      throw error;
    }
  };
}

/**
 * `tools.github.users.getByUsername({...})` over a {@link Dispatch}.
 *
 * The target is a function so every node is callable; which node is a *valid*
 * call is decided by the dispatcher at apply time, not by the depth of the
 * chain. `then` returns undefined, or `await tools.sandbox` would treat the
 * node as a thenable and hang.
 */
function node(path: readonly string[], dispatch: Dispatch): unknown {
  const target = function toolsNode() {} as unknown as object;
  return new Proxy(target, {
    get(_target, key) {
      if (typeof key !== "string" || key === "then") return undefined;
      return node([...path, key], dispatch);
    },
    apply(_target, _thisArg, argumentsList: unknown[]) {
      const [namespace = "", ...rest] = path;
      const args = (argumentsList[0] ?? {}) as Record<string, unknown>;
      return dispatch(namespace, rest.join("."), args);
    },
  });
}

/** The root a scenario script is evaluated against. */
export function createToolsRoot(dispatch: Dispatch): Record<string, unknown> {
  return node([], dispatch) as Record<string, unknown>;
}

/** A reducer-shaped span sink, so callers can `setSpans(appendSpan(span))`. */
export function appendSpan(span: Span) {
  return (spans: readonly Span[]): Span[] => mergeSpan(spans, span);
}
