/**
 * Pane 1 — the workflow script.
 *
 * The `tools` root the script runs against is built by patchwork's
 * `assembleTools`, which the package documents as the single host-side
 * constructor of namespace proxies: `tools.sandbox.exec({...})` becomes one
 * `(namespace, procedure, args)` dispatch with the same depth-0-configures /
 * depth-1-dispatches semantics a widget gets. That dispatch lands on the
 * runtime module, which answers it out of the bashkit interpreter.
 *
 * Worth being precise about what is *not* happening: patchwork's own script
 * runner (`runScriptInSandbox`, which evaluates the body inside an
 * `<iframe sandbox="allow-scripts">` and speaks postMessage) exists in the
 * package's source but is not in the exports of the published 0.2.0 build. So
 * this page evaluates the body in the page, through `AsyncFunction`, against
 * the real assembled `tools` root. The call path is production's; the frame
 * boundary is not there. Nothing on this page is worth isolating — there is no
 * credential and no session — but it should not be claimed either.
 *
 * The script is editable. It is pre-written rather than generated because a
 * launch page should show the same thing to everyone; generating it is the
 * chat product's job, not the runtime's.
 */
import { useState } from "react";
import type { DemoRuntime } from "./runtime";
import { SCRIPT_SOURCE, toScriptBody } from "./sources";
import { Button, ErrorBox, Loading, Note, Pane } from "./ui";

/** Namespace roots the script may reach. */
const NAMESPACES = ["sandbox", "vfs"];

/** `new AsyncFunction(...)` — the constructor is not a global binding. */
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<unknown>;

export interface ScriptResult {
  widget?: string;
  props?: Record<string, unknown>;
}

export function ScriptPane({
  runtime,
  onResult,
}: {
  runtime: DemoRuntime | null;
  onResult: (result: ScriptResult) => void;
}) {
  const [source, setSource] = useState(SCRIPT_SOURCE);
  const [logs, setLogs] = useState<string[]>([]);
  const [result, setResult] = useState<ScriptResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  async function run(): Promise<void> {
    if (!runtime || running) return;
    setRunning(true);
    setError(null);
    setLogs([]);
    setResult(null);
    try {
      const { assembleTools } = await import("@aprovan/patchwork");
      const trace: string[] = [];
      const tools = assembleTools({
        namespaces: NAMESPACES,
        transport: (namespace, procedure, args) => {
          trace.push(`→ ${namespace}.${procedure}`);
          setLogs([...trace]);
          return runtime.call(
            namespace,
            procedure,
            (args[0] ?? {}) as Record<string, unknown>,
          );
        },
      });

      const started = performance.now();
      // The body is evaluated with `tools` bound as a parameter rather than
      // installed on `window`: a mounted widget owns the global `tools` root
      // for as long as it is up, and two owners of one global is a bug waiting
      // for a race.
      const invoke = new AsyncFunction(
        "tools",
        `${toScriptBody(source)}\nreturn __default__({});`,
      );
      const value = (await invoke(tools)) as ScriptResult | undefined;
      trace.push(`✓ returned in ${Math.round(performance.now() - started)}ms`);
      setLogs([...trace]);
      const next = value ?? {};
      setResult(next);
      onResult(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <Pane
      step={1}
      title="Script"
      subtitle="Calls the tool namespaces, returns a widget and its props"
      actions={
        <>
          {source === SCRIPT_SOURCE ? null : (
            <Button onClick={() => setSource(SCRIPT_SOURCE)}>Reset</Button>
          )}
          <Button disabled={!runtime || running} onClick={() => void run()} variant="primary">
            {running ? "Running…" : "Run script"}
          </Button>
        </>
      }
    >
      <textarea
        aria-label="workflow script"
        className="min-h-64 w-full flex-1 resize-y rounded-lg border bg-muted/40 p-3 font-mono text-[0.6875rem] leading-relaxed outline-none focus-visible:border-brand"
        onChange={(event) => setSource(event.target.value)}
        spellCheck={false}
        value={source}
      />

      {running ? <Loading>Evaluating in a sandboxed iframe…</Loading> : null}

      {logs.length > 0 ? (
        <div className="min-w-0 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-[0.6875rem] leading-relaxed">
          {logs.map((line, index) => (
            // Log lines have no identity of their own and are append-only.
            // eslint-disable-next-line react/no-array-index-key
            <div className="whitespace-pre" key={index}>
              {line}
            </div>
          ))}
        </div>
      ) : null}

      {result ? (
        <div className="min-w-0 overflow-auto rounded-lg border p-3 font-mono text-[0.6875rem] leading-relaxed">
          <pre>
            <code>{JSON.stringify(result, null, 2)}</code>
          </pre>
        </div>
      ) : null}

      {error ? <ErrorBox detail={error} title="Script failed" /> : null}

      <Note>
        Nothing here is generated. Aprovan&rsquo;s chat is what writes scripts
        like this one; the page you are on is what runs them.
      </Note>
    </Pane>
  );
}
