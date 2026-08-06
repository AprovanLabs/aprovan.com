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
  type CallEvent,
  type RateLimit,
} from "../../lib/registry";
import { loadSandbox } from "./sandbox";
import { mergeSpan, nextSpanId, type Span, type SpanOrigin } from "./spans";

export type { RateLimit } from "../../lib/registry";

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
      const path = [namespace, ...procedure.split(".")];
      let node: unknown = github;
      for (const key of path) {
        node = (node as Record<string, unknown>)[key];
      }
      return (node as (input: Record<string, unknown>) => Promise<unknown>)(args);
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
