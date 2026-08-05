/**
 * The /demo compiler: `@aprovan/patchwork` — the same JSX→ESM compiler the chat
 * product uses — wired so that nothing on this page needs a server.
 *
 * Three substitutions make that true, and each one is a documented seam in the
 * package rather than a fork of it:
 *
 *   - **The esbuild binary is ours.** Patchwork defaults to
 *     `unpkg.com/esbuild-wasm@<version>/esbuild.wasm`; `urlOverrides` points it
 *     at the copy Vite emits from our own `node_modules`. The compiler checks
 *     its JS host version against the binary, so the root `pnpm.overrides` entry
 *     pinning one `esbuild-wasm` is load-bearing — a mismatch does not error, it
 *     hangs.
 *   - **The image is ours.** An image is just a package.json with a `patchwork`
 *     block, fetched from `cdnBaseUrl`. Pointing that at `/demo/image` makes
 *     `public/demo/image/` the registry, so the compile has no third-party
 *     dependency at all.
 *   - **The proxy is ours.** Service calls normally POST to a gateway;
 *     `proxyFetch` replaces the network hop with {@link localProxyFetch}, which
 *     answers out of the bashkit runtime in the same tab. The namespace proxy,
 *     the call shape, and the response envelope are all still patchwork's.
 *
 * Note that `cdnBaseUrl` and `widgetCdnBaseUrl` write the same module-global in
 * patchwork 0.2.0, so setting both would send the image fetch to esm.sh. Only
 * `cdnBaseUrl` is set here, which means a widget may import nothing but `react`.
 */
import type { Compiler, Manifest } from "@aprovan/patchwork";
import esbuildWasmUrl from "esbuild-wasm/esbuild.wasm?url";
import type { ToolDispatch } from "./runtime";

/** The image served from `apps/web/public/demo/image/`. */
export const DEMO_IMAGE = "aprovan-demo-image";

/**
 * Prefix for the intercepted service calls. It never reaches the network, but
 * it has to be a parseable URL prefix because the proxy builds
 * `${proxyUrl}/${namespace}/${procedure}` and this code parses it back out.
 */
const PROXY_URL = "/__demo-tools";

/** Manifest shared by every demo widget — same shape a generated widget ships. */
export function demoManifest(name: string): Manifest {
  return {
    name,
    version: "0.1.0",
    platform: "browser",
    image: DEMO_IMAGE,
    services: ["sandbox", "vfs"],
  };
}

/**
 * A `fetch` that answers the service-proxy protocol from local state.
 *
 * Returning a real `Response` rather than short-circuiting higher up keeps the
 * whole proxy layer — the envelope unwrapping, the error-body handling, the
 * telemetry hook — on the code path it takes in production.
 */
function localProxyFetch(dispatch: ToolDispatch): typeof fetch {
  return async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const [namespace = "", procedure = ""] = url
      .slice(url.indexOf(PROXY_URL) + PROXY_URL.length + 1)
      .split("/");

    let args: Record<string, unknown> = {};
    try {
      const body = JSON.parse(String(init?.body ?? "{}")) as { args?: unknown };
      if (body.args && typeof body.args === "object") {
        args = body.args as Record<string, unknown>;
      }
    } catch {
      // An unparseable body is a caller bug; an empty args object surfaces it
      // as the operation's own validation error, which names the field.
    }

    const headers = { "Content-Type": "application/json" };
    try {
      const data = await dispatch(namespace, procedure, args);
      // The gateway's `{ data, meta }` envelope: the proxy unwraps it, so the
      // widget sees the operation's own result.
      return new Response(JSON.stringify({ data, meta: { local: true } }), {
        status: 200,
        headers,
      });
    } catch (error) {
      return new Response(
        JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
        }),
        { status: 500, headers },
      );
    }
  };
}

let compiler: Promise<Compiler> | undefined;

/**
 * Load esbuild-wasm and the demo image. Lazy for the same reason the
 * interpreter is: this pulls ~10 MB of WebAssembly that no other route wants.
 */
export function loadCompiler(dispatch: ToolDispatch): Promise<Compiler> {
  if (!compiler) {
    compiler = build(dispatch).catch((error: unknown) => {
      compiler = undefined;
      throw error;
    });
  }
  return compiler;
}

async function build(dispatch: ToolDispatch): Promise<Compiler> {
  const [{ createCompiler }, React, ReactDOM] = await Promise.all([
    import("@aprovan/patchwork"),
    import("react"),
    import("react-dom/client"),
  ]);

  // The image declares react/react-dom as window globals with an empty
  // `preload` list, so the widget links against this page's own React instead
  // of a second copy from a CDN. Two Reacts in one document is the classic way
  // to get "objects are not valid as a React child" out of a mounted widget.
  const win = window as unknown as Record<string, unknown>;
  win["React"] = React;
  win["ReactDOM"] = ReactDOM;

  return createCompiler({
    image: DEMO_IMAGE,
    proxyUrl: PROXY_URL,
    proxyFetch: localProxyFetch(dispatch),
    cdnBaseUrl: new URL("/demo/image", window.location.origin).toString(),
    urlOverrides: { "esbuild-wasm/esbuild.wasm": esbuildWasmUrl },
  });
}
