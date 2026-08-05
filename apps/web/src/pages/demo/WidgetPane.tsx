/**
 * Pane 2 — the widget, compiled here and mounted here.
 *
 * The JSX below the fold is a string until you press a button. Then
 * esbuild-wasm parses and bundles it in this tab, patchwork rewrites its
 * `react` import to the page's own React global, and the resulting ESM is
 * handed to the browser as a blob URL. What mounts is a live React tree whose
 * `tools.*` calls reach the interpreter in pane 3.
 *
 * The mounted subtree is deliberately outside React's control — patchwork owns
 * that DOM, so the host keeps a bare div and never renders children into it.
 */
import { useEffect, useRef, useState } from "react";
import type { MountedWidget } from "@aprovan/patchwork";
import { demoManifest, loadCompiler } from "./compiler";
import type { DemoRuntime } from "./runtime";
import { findWidget, WIDGETS, type DemoWidget } from "./sources";
import { Button, ErrorBox, Loading, Note, Pane, Source } from "./ui";

/** What the script asked for, if it has run. */
export interface WidgetRequest {
  id: string;
  props: Record<string, unknown>;
  /** Bumped per request so the same widget can be re-mounted with new props. */
  nonce: number;
}

interface Stats {
  compileMs: number;
  bytes: number;
  hash: string;
}

type Phase = "idle" | "compiling" | "mounted" | "error";

export function WidgetPane({
  runtime,
  request,
}: {
  runtime: DemoRuntime | null;
  request: WidgetRequest | null;
}) {
  const [selected, setSelected] = useState<DemoWidget>(WIDGETS[0]!);
  const [phase, setPhase] = useState<Phase>("idle");
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedWidget | null>(null);
  // Read inside an effect that must not re-run when the callback identity
  // changes; a ref keeps the effect keyed on the request alone.
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;

  async function run(widget: DemoWidget, props: Record<string, unknown>): Promise<void> {
    const live = runtimeRef.current;
    if (!live) return;
    setSelected(widget);
    setPhase("compiling");
    setError(null);
    try {
      const compiler = await loadCompiler(live.call);
      const startedAt = performance.now();
      const built = await compiler.compile(widget.source, demoManifest(widget.id));
      const compileMs = Math.round(performance.now() - startedAt);

      mounted.current?.unmount();
      mounted.current = null;
      const target = host.current;
      if (!target) return;
      target.replaceChildren();

      mounted.current = await compiler.mount(built, {
        target,
        mode: "embedded",
        inputs: props,
      });
      setStats({ compileMs, bytes: built.code.length, hash: built.hash });
      setPhase("mounted");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  }

  // The script's return value drives this pane: `{ widget, props }` in, a
  // mounted component out. That hand-off is the whole shape of the product.
  useEffect(() => {
    if (!request) return;
    const widget = findWidget(request.id);
    if (!widget) {
      setError(`The script asked for an unknown widget: ${request.id}`);
      setPhase("error");
      return;
    }
    void run(widget, request.props);
    // `run` is stable enough for this: it only closes over setState setters
    // and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  useEffect(() => {
    return () => {
      mounted.current?.unmount();
      mounted.current = null;
    };
  }, []);

  return (
    <Pane
      step={2}
      title="Widget"
      subtitle="JSX compiled by esbuild-wasm in this tab, then mounted"
      actions={
        <Button
          disabled={!runtime || phase === "compiling"}
          onClick={() => void run(selected, selected.defaultProps)}
          variant="primary"
        >
          {phase === "compiling" ? "Compiling…" : "Compile & mount"}
        </Button>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        {WIDGETS.map((widget) => (
          <button
            aria-pressed={widget.id === selected.id}
            className={`rounded-md border px-2 py-1 text-xs transition-colors ${
              widget.id === selected.id
                ? "border-brand bg-brand/10 font-medium"
                : "text-muted-foreground hover:border-brand"
            }`}
            key={widget.id}
            onClick={() => setSelected(widget)}
            type="button"
          >
            {widget.label}
          </button>
        ))}
      </div>
      <Note>{selected.blurb}</Note>

      <div className="min-w-0 rounded-lg border p-4">
        {phase === "compiling" ? (
          <Loading>
            Loading esbuild-wasm and compiling {selected.id}…
          </Loading>
        ) : null}
        {phase === "idle" ? (
          <p className="text-xs text-muted-foreground">
            Nothing is mounted yet. Run the script, or compile a widget directly.
          </p>
        ) : null}
        {/* patchwork owns this subtree; React must never render into it. */}
        <div className="min-w-0" ref={host} />
      </div>

      {stats ? (
        <Note>
          Compiled {stats.bytes.toLocaleString()} bytes of ESM in {stats.compileMs}ms
          · build {stats.hash}
        </Note>
      ) : null}

      {error ? <ErrorBox detail={error} title="Compile or mount failed" /> : null}

      <details className="min-w-0">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
          Source for {selected.label}
        </summary>
        <Source className="mt-2">{selected.source}</Source>
      </details>
    </Pane>
  );
}
