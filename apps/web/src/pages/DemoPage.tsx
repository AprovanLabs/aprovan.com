/**
 * /demo — the Aprovan runtime, running in the visitor's browser.
 *
 * A script calls tool namespaces, a React component is compiled from source and
 * mounted, and both are talking to a real bash interpreter over a real
 * filesystem. There is no server behind any of it: no sign-in, no API key, no
 * request that leaves the page. What is being shown is the *runtime* — the
 * chat product is the part that writes scripts and widgets like these, and it
 * is deliberately not on this page.
 *
 * The two WebAssembly payloads are large (a 6 MB interpreter, a 13.5 MB
 * compiler), so neither is in the initial bundle. The interpreter loads when
 * this section scrolls into view; the compiler waits for a click, because a
 * visitor who only wants to type `ls -la` should never pay for esbuild.
 */
import { useEffect, useRef, useState } from "react";
import { SiteLayout } from "../components/SiteLayout";
import { FilesystemPane } from "./demo/FilesystemPane";
import { ScriptPane, type ScriptResult } from "./demo/ScriptPane";
import { WidgetPane, type WidgetRequest } from "./demo/WidgetPane";
import { loadRuntime, type DemoRuntime } from "./demo/runtime";
import { Button, ErrorBox, Loading } from "./demo/ui";

type BootState =
  | { status: "idle" }
  | { status: "booting" }
  | { status: "ready"; runtime: DemoRuntime }
  | { status: "error"; message: string };

export default function DemoPage() {
  const [boot, setBoot] = useState<BootState>({ status: "idle" });
  const [request, setRequest] = useState<WidgetRequest | null>(null);
  const nonce = useRef(0);
  const trigger = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.title = "Demo — Aprovan";
  }, []);

  function start(): void {
    setBoot((prior) =>
      prior.status === "booting" || prior.status === "ready" ? prior : { status: "booting" },
    );
    loadRuntime().then(
      (runtime) => setBoot({ status: "ready", runtime }),
      (error: unknown) =>
        setBoot({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        }),
    );
  }

  // Boot when the panes come into view rather than on load: /demo should cost
  // a normal page until someone actually looks at the thing.
  useEffect(() => {
    const node = trigger.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          start();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  function onScriptResult(result: ScriptResult): void {
    if (!result.widget) return;
    nonce.current += 1;
    setRequest({ id: result.widget, props: result.props ?? {}, nonce: nonce.current });
  }

  const runtime = boot.status === "ready" ? boot.runtime : null;

  return (
    <SiteLayout current="demo">
      <section className="mx-auto w-full max-w-6xl px-4 pb-20 pt-16 sm:pt-20">
        <p className="text-xs font-medium uppercase tracking-widest text-brand">
          Live runtime
        </p>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold tracking-tight sm:text-5xl">
          A component compiled in your browser, driving a real filesystem.
        </h1>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          A script calls real tool namespaces. A React component is compiled from
          source by <Code>esbuild-wasm</Code> and mounted live. Both are talking
          to a real bash interpreter — <Code>@everruns/bashkit-wasm</Code>, a
          WebAssembly build of bash with its own filesystem — running in this
          tab. No server, no sign-in, no credentials.
        </p>
        <p className="mt-4 max-w-2xl text-sm text-muted-foreground">
          This is the runtime, not the product. Aprovan&rsquo;s chat is what{" "}
          <em>generates</em> scripts and widgets like these; everything on this
          page was written by hand and is the same every time. No model runs
          here.
        </p>

        <div className="mt-8 min-h-6" ref={trigger}>
          {boot.status === "booting" ? (
            <Loading>
              Fetching and instantiating the bash interpreter (~6 MB of
              WebAssembly)…
            </Loading>
          ) : null}
          {boot.status === "ready" ? (
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="size-1.5 shrink-0 rounded-full bg-brand" />
              Interpreter ready · sandbox{" "}
              <Code>{boot.runtime.sandboxId}</Code> · {boot.runtime.provider}
            </p>
          ) : null}
          {boot.status === "error" ? (
            <div className="max-w-2xl">
              <ErrorBox
                detail={boot.message}
                title="The interpreter did not start"
              />
              <div className="mt-2">
                <Button onClick={start} variant="primary">
                  Try again
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-6 grid min-w-0 gap-4 lg:grid-cols-3">
          <ScriptPane onResult={onScriptResult} runtime={runtime} />
          <WidgetPane request={request} runtime={runtime} />
          <FilesystemPane runtime={runtime} />
        </div>

        <div className="mt-12 grid gap-6 border-t pt-8 sm:grid-cols-3">
          <Fact title="@everruns/bashkit-wasm">
            Bash compiled to single-threaded WebAssembly — no SharedArrayBuffer,
            so no cross-origin isolation headers. The filesystem is a data
            structure owned by the tab, which is why the sandbox needs no
            credentials to be safe.
          </Fact>
          <Fact title="@aprovan/native">
            The sandbox driver the gateway runs. Its only <Code>node:</Code>{" "}
            imports sit behind a <Code>process.versions.node</Code> check, so the
            same driver that answers a production <Code>sandbox.exec</Code> runs
            here unchanged.
          </Fact>
          <Fact title="@aprovan/patchwork">
            The JSX&rarr;ESM compiler the chat product uses, on esbuild-wasm.
            Service calls normally POST to a gateway; here the same proxy is
            pointed at a local handler, so the namespace proxy and call shape are
            unchanged and the network hop is simply gone.
          </Fact>
        </div>
      </section>
    </SiteLayout>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.8em]">
      {children}
    </code>
  );
}

function Fact({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="font-mono text-xs font-medium">{title}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
