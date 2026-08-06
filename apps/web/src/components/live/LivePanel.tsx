/**
 * The Live panel — the homepage hero, running for real.
 *
 * One panel. One sandbox. Four scenarios that each act on the state the
 * previous one left behind. Clicking through them is not a slideshow of
 * unrelated demos: scenario 1 fetches from GitHub and declares a file, scenario
 * 2 ranks that file with `awk` inside a WebAssembly shell, scenario 3's mounted
 * component writes notes of its own, and scenario 4 composes the lot. Nothing
 * is staged and nothing is a fixture.
 *
 * Five things are load-bearing and easy to break:
 *
 *   1. **The sandbox is shared and long-lived.** Created lazily, reused for the
 *      life of the tab, destroyed only by Reset. If each scenario got its own,
 *      the entire argument collapses.
 *   2. **The rail is cumulative.** Spans are never cleared between scenarios,
 *      only on Reset, so by scenario 4 the visitor is looking at the whole
 *      history — anonymous GitHub fetches, interpreter execs, and the calls the
 *      mounted widget made on its own, marked and tinted apart from the rest.
 *      That contrast is the thing the panel exists to show.
 *   3. **A script that spends the GitHub budget runs once per sandbox.**
 *      Autoplay loops forever and an anonymous visitor gets sixty requests an
 *      hour, so scenario 1 runs once and Reset is what buys another. The local
 *      steps re-run every time they are opened — see {@link shouldRerun}.
 *   4. **Scenario 1's file is declared, not written.** Its script returns
 *      `files: { "repos.json": … }` because a write needs the 6.1 MB
 *      interpreter and scenario 1 is the step that must answer with neither
 *      wasm loaded. The panel materialises those files the first time the
 *      interpreter is up — see {@link flushDeclaredFiles}.
 *   5. **A script that throws is not a dead end.** Its message is handed to the
 *      widget as `props.error`, which every scenario source renders as content.
 *      A rate-limited visitor gets told, and steps 2–4 still run against
 *      whatever the sandbox already holds.
 *
 * The lazy-loading rules live in `sandbox.ts` and `compiler.ts`; what this file
 * decides is *when* to trigger them. `needsInterpreter` and `needsCompiler` on
 * each manifest entry are the levers.
 */
import {
  AlertTriangle,
  ChevronDown,
  Loader2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MountedWidget } from "@aprovan/patchwork";
import { LIVE_SCENARIOS, type LiveScenario } from "@/live-scenarios/manifest";
import { RegistryError } from "../../lib/registry";
import { CodeBlock } from "./CodeBlock";
import {
  isCompilerLoaded,
  liveManifest,
  loadCompiler,
  setWidgetDispatch,
} from "./compiler";
import { ResultView } from "./ResultView";
import { loadSandbox, resetSandbox, type FileEntry } from "./sandbox";
import { runScript } from "./script";
import { SpanRail } from "./SpanRail";
import type { Span } from "./spans";
import {
  appendSpan,
  createDispatch,
  createToolsRoot,
  type Dispatch,
  type RateLimit,
} from "./tools";

/** How long a finished scenario stays on screen before autoplay advances. */
const DWELL_MS = 4_000;
/**
 * Scenario 1 gets longer. It is the one a visitor actually reads, and it is
 * also the last moment before autoplay starts paying for WebAssembly — a hair
 * trigger there would download 20 MB for someone who only glanced at the page.
 */
const FIRST_DWELL_MS = 8_000;

type Phase = "idle" | "running" | "ready";
type Tab = "script" | "component" | "files";

const TAB_LABEL: Record<Tab, string> = {
  script: "Script",
  component: "Component",
  files: "Files",
};

// ---------------------------------------------------------------------------
// Failure copy — one honest sentence per way this can go wrong
// ---------------------------------------------------------------------------

function describe(error: unknown): string {
  if (error instanceof RegistryError) {
    switch (error.kind) {
      case "rate_limit":
        return "GitHub's anonymous rate limit (60/hr) is exhausted on your IP — the later steps run against whatever the sandbox already holds.";
      case "not_found":
        return "GitHub returned 404 for that request.";
      case "network":
        return "Couldn't reach api.github.com — you may be offline, or a network filter is blocking it.";
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether a script that has already run should run again.
 *
 * Only the scenario the visitor is actually looking at is worth re-running —
 * the earlier ones are staging, and their effects are already on disk. The one
 * exception is a script that calls `github`: the visitor's anonymous budget is
 * sixty requests an hour and autoplay loops forever, so a step that spends it
 * runs exactly once per sandbox and Reset is what buys another. Everything else
 * is local work costing single-digit milliseconds, and re-running it is what
 * makes step 4 report the note step 3 wrote two clicks ago instead of the
 * filesystem as it stood on the first pass.
 */
function shouldRerun(scenario: LiveScenario, isTarget: boolean): boolean {
  if (!isTarget) return false;
  return !scenario.scriptTools.includes("github");
}

// ---------------------------------------------------------------------------

export function LivePanel({ className = "" }: { className?: string }) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [spans, setSpans] = useState<Span[]>([]);
  const [inputs, setInputs] = useState<Record<string, unknown>>({});
  const [logs, setLogs] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [mountFailure, setMountFailure] = useState<string | null>(null);
  const [compiled, setCompiled] = useState<{ bytes: number; ms: number } | null>(null);
  const [rateLimit, setRateLimit] = useState<RateLimit | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [sandboxId, setSandboxId] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  // Autoplay starts OFF, deliberately. It used to default on (minus
  // reduced-motion), which meant a visitor who simply left the tab open
  // advanced to step 2 at ~t+12s and silently downloaded the 6 MB interpreter —
  // then 13.5 MB more once a widget compiled. Measured: 6.36 MB transferred
  // with zero interaction.
  //
  // Step 1 is pure fetch and costs nothing, so it still runs on its own and the
  // panel is never a dead rectangle. Continuing into the WebAssembly steps is
  // now an explicit click, which is the honest trade on a marketing page: first
  // paint stays ~160 kB for everyone, and the expensive part is opt-in.
  const [autoplay, setAutoplay] = useState(false);

  const host = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedWidget | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** Scripts already run against the current sandbox. Cleared by Reset. */
  const ran = useRef(new Set<string>());
  /** The props each scenario's widget was last given. */
  const propsById = useRef(new Map<string, Record<string, unknown>>());
  const logsById = useRef(new Map<string, string[]>());
  const noteById = useRef(new Map<string, string>());
  /** Files a script declared but that no interpreter existed to write yet. */
  const declared = useRef(new Map<string, string>());
  /** Scenarios the visitor explicitly asked to compile for real. */
  const forced = useRef(new Set<string>());

  const emit = useCallback((span: Span) => setSpans(appendSpan(span)), []);

  /**
   * Write out every file a script declared rather than wrote.
   *
   * Called only when the interpreter is about to be up anyway, which is the
   * whole trick: scenario 1 can name `/work/repos.json` without paying 6.1 MB
   * to create it, and a visitor who never leaves scenario 1 never pays either.
   * A write that fails goes back on the queue — the next step that needs the
   * file will try again and then fail loudly with its own message.
   */
  const flushDeclaredFiles = useCallback(async (dispatch: Dispatch): Promise<void> => {
    if (declared.current.size === 0) return;
    const entries = [...declared.current.entries()];
    declared.current.clear();
    for (const [path, content] of entries) {
      try {
        await dispatch("vfs", "write", { path, content });
      } catch {
        declared.current.set(path, content);
      }
    }
  }, []);

  const go = useCallback(
    async (target: number): Promise<void> => {
      const scenario = LIVE_SCENARIOS[target];
      if (!scenario) return;

      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;

      setIndex(target);
      setPhase("running");
      setMountFailure(null);

      const onSpan = (span: Span): void => {
        if (!controller.signal.aborted) emit(span);
      };
      const scriptDispatch = createDispatch({
        origin: "script",
        onSpan,
        onRateLimit: setRateLimit,
        signal: controller.signal,
      });
      // The widget's dispatcher deliberately carries no abort signal: a mounted
      // component owns its own lifecycle, and cancelling its in-flight call
      // because the panel moved on would break the widget rather than the run.
      const widgetDispatch = createDispatch({
        origin: "widget",
        onSpan: emit,
        onRateLimit: setRateLimit,
      });
      setWidgetDispatch(widgetDispatch);

      const trouble: string[] = [];

      for (let step = 0; step <= target; step += 1) {
        const current = LIVE_SCENARIOS[step];
        if (!current) continue;
        if (ran.current.has(current.id) && !shouldRerun(current, step === target)) {
          continue;
        }

        // Everything scenario 1 declared has to be on disk before a step that
        // reads it runs. This is also the point where the interpreter loads.
        if (current.needsInterpreter) await flushDeclaredFiles(scriptDispatch);
        if (controller.signal.aborted) return;

        try {
          const run = await runScript(
            current.scriptSource,
            current.scriptInput,
            scriptDispatch,
          );
          if (controller.signal.aborted) return;
          propsById.current.set(current.id, run.result.props ?? {});
          logsById.current.set(current.id, run.logs);
          if (run.result.note) noteById.current.set(current.id, run.result.note);
          for (const [path, content] of Object.entries(run.result.files ?? {})) {
            declared.current.set(path, content);
          }
        } catch (error) {
          if (controller.signal.aborted) return;
          const message = describe(error);
          // The failure is content, not a dead end: the widget renders it.
          propsById.current.set(current.id, {
            ...propsById.current.get(current.id),
            error: message,
          });
          if (step !== target) {
            trouble.push(`Step ${step + 1} · ${current.title} — ${message}`);
          }
        }
        // Marked run either way: a step that failed once fails the same way on
        // every subsequent visit, and retrying on each click would burn the
        // visitor's rate limit to reprint the same sentence.
        ran.current.add(current.id);
      }

      // Declared files are also flushed for a scenario that is itself the
      // interpreter's first customer, so its widget can read them on mount.
      if (scenario.needsInterpreter) await flushDeclaredFiles(scriptDispatch);
      if (controller.signal.aborted) return;

      const props = propsById.current.get(scenario.id) ?? {};
      setInputs(props);
      setLogs(logsById.current.get(scenario.id) ?? []);
      setNote(noteById.current.get(scenario.id) ?? null);
      setProblems(trouble);

      // Compile when the scenario's widget makes its own tool calls (only the
      // compiled component will do), when the compiler is resident anyway, or
      // when the visitor asked. Otherwise the result is drawn by the page and
      // the Component tab says so.
      const shouldCompile =
        scenario.needsCompiler || isCompilerLoaded() || forced.current.has(scenario.id);

      if (!shouldCompile) {
        mounted.current?.unmount();
        mounted.current = null;
        host.current?.replaceChildren();
        setCompiled(null);
        setPhase("ready");
        return;
      }

      try {
        const compiler = await loadCompiler();
        const started = performance.now();
        const built = await compiler.compile(
          scenario.widgetSource,
          liveManifest(scenario.id),
        );
        const ms = Math.round(performance.now() - started);
        if (controller.signal.aborted) return;

        mounted.current?.unmount();
        mounted.current = null;
        const container = host.current;
        if (!container) return;
        container.replaceChildren();

        mounted.current = await compiler.mount(built, {
          target: container,
          mode: "embedded",
          // `tools` is a prop, per live-scenarios/README.md — the widget sources
          // never reach for a global. Injecting the widget-origin dispatcher
          // here is what puts a mounted component's own calls on the rail with
          // the `widget` mark.
          inputs: { tools: createToolsRoot(widgetDispatch), ...props },
        });
        if (controller.signal.aborted) return;
        setCompiled({ bytes: built.code.length, ms });
      } catch (error) {
        if (controller.signal.aborted) return;
        setCompiled(null);
        setMountFailure(`The widget could not be compiled: ${describe(error)}`);
      }
      setPhase("ready");
    },
    [emit, flushDeclaredFiles],
  );

  // First run when the panel is on screen. Scenario 1 is a pair of anonymous
  // GETs and nothing else — no interpreter, no compiler — so it is cheap enough
  // to start without being asked, and a still hero is a worse one.
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void go(0);
        }
      },
      { rootMargin: "0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [go]);

  // Autoplay: advance once the current scenario has settled.
  useEffect(() => {
    if (!autoplay || phase !== "ready") return;
    const timer = window.setTimeout(
      () => void go((index + 1) % LIVE_SCENARIOS.length),
      index === 0 ? FIRST_DWELL_MS : DWELL_MS,
    );
    return () => window.clearTimeout(timer);
  }, [autoplay, phase, index, go]);

  // The Files tab is the other thing that pays for the interpreter, so it only
  // loads it when it is actually open — and once it is, anything the sandbox
  // was owed gets written.
  useEffect(() => {
    if (tab !== "files") return;
    let live = true;
    let unsubscribe = (): void => {};
    setFilesError(null);
    loadSandbox().then(
      (box) => {
        if (!live) return;
        setSandboxId(box.id);
        const refresh = (): void => {
          box
            .listFiles()
            .then((entries) => live && setFiles(entries))
            .catch((error: unknown) => live && setFilesError(describe(error)));
        };
        unsubscribe = box.subscribe(refresh);
        void flushDeclaredFiles(
          createDispatch({ origin: "script", onSpan: emit, onRateLimit: setRateLimit }),
        ).then(refresh);
      },
      (error: unknown) => {
        if (live) setFilesError(describe(error));
      },
    );
    return () => {
      live = false;
      unsubscribe();
    };
  }, [tab, generation, emit, flushDeclaredFiles]);

  useEffect(
    () => () => {
      abort.current?.abort();
      mounted.current?.unmount();
      mounted.current = null;
      setWidgetDispatch(null);
    },
    [],
  );

  const reset = useCallback(async (): Promise<void> => {
    abort.current?.abort();
    mounted.current?.unmount();
    mounted.current = null;
    host.current?.replaceChildren();
    ran.current.clear();
    propsById.current.clear();
    logsById.current.clear();
    noteById.current.clear();
    declared.current.clear();
    forced.current.clear();
    setSpans([]);
    setFiles(null);
    setFilesError(null);
    setSandboxId(null);
    setCompiled(null);
    setMountFailure(null);
    setNote(null);
    setProblems([]);
    setInputs({});
    setLogs([]);
    setPhase("idle");
    await resetSandbox();
    setGeneration((value) => value + 1);
    void go(0);
  }, [go]);

  const scenario = LIVE_SCENARIOS[index] as LiveScenario | undefined;
  const running = phase === "running";

  return (
    <div
      className={`min-w-0 rounded-xl border bg-card ${className}`}
      // Any deliberate touch stops autoplay for good — including a click inside
      // the mounted widget, which is exactly when a visitor least wants the
      // panel to move out from under them. The play button re-arms it, because
      // its click lands after this capture.
      onPointerDownCapture={() => setAutoplay(false)}
      ref={root}
    >
      {/* Scenario selector */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b px-3 py-2.5">
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {LIVE_SCENARIOS.map((entry, position) => (
            <button
              aria-current={position === index}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${
                position === index
                  ? "border-brand bg-brand/10 font-medium"
                  : "text-muted-foreground hover:border-brand"
              }`}
              key={entry.id}
              onClick={() => void go(position)}
              type="button"
            >
              <span className="font-mono text-[0.625rem] text-muted-foreground">
                {position + 1}
              </span>
              {entry.title}
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            aria-label={autoplay ? "Pause autoplay" : "Play through the scenarios"}
            aria-pressed={autoplay}
            className="inline-flex size-7 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:border-brand hover:text-foreground"
            onClick={() => setAutoplay((value) => !value)}
            type="button"
          >
            {autoplay ? (
              <Pause aria-hidden className="size-3.5" />
            ) : (
              <Play aria-hidden className="size-3.5" />
            )}
          </button>
          <button
            aria-label="Reset the sandbox and start over"
            className="inline-flex size-7 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:border-brand hover:text-foreground"
            onClick={() => void reset()}
            type="button"
          >
            <RotateCcw aria-hidden className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3 p-3 sm:p-4">
        {/* What this step is */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            {scenario?.oneLiner ?? ""}
          </p>
          {running ? (
            <Loader2 aria-hidden className="size-3 shrink-0 animate-spin text-brand" />
          ) : null}
          {scenario?.produces.map((path) => (
            <span
              className="shrink-0 rounded-sm bg-muted px-1.5 py-px font-mono text-[0.625rem] text-muted-foreground"
              key={path}
            >
              {path}
            </span>
          ))}
        </div>

        {/* Result — the hero of the panel */}
        <div className="min-h-44 min-w-0 rounded-lg border bg-muted/30 p-3">
          {/* patchwork owns this subtree; React must never render into it. */}
          <div className="min-w-0" ref={host} />
          {compiled ? null : <ResultView pending={running} props={inputs} />}
        </div>

        {mountFailure ? (
          <p className="flex min-w-0 items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs">
            <AlertTriangle
              aria-hidden
              className="mt-px size-3.5 shrink-0 text-destructive"
            />
            <span className="min-w-0">{mountFailure}</span>
          </p>
        ) : null}

        {problems.map((problem) => (
          <p className="min-w-0 text-[0.6875rem] text-muted-foreground" key={problem}>
            {problem}
          </p>
        ))}

        <SpanRail spans={spans} />
        {note ? (
          <p className="-mt-1 text-[0.6875rem] text-muted-foreground">{note}</p>
        ) : null}

        {/* Detail on demand */}
        <div className="min-w-0">
          <div className="flex flex-wrap gap-1.5">
            {(["script", "component", "files"] as const).map((name) => (
              <button
                aria-expanded={tab === name}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[0.6875rem] transition-colors ${
                  tab === name
                    ? "border-brand bg-brand/10 font-medium"
                    : "text-muted-foreground hover:border-brand"
                }`}
                key={name}
                onClick={() => setTab((current) => (current === name ? null : name))}
                type="button"
              >
                <ChevronDown
                  aria-hidden
                  className={`size-3 transition-transform ${tab === name ? "" : "-rotate-90"}`}
                />
                {TAB_LABEL[name]}
              </button>
            ))}
          </div>

          {tab === "script" && scenario ? (
            <div className="mt-2 min-w-0">
              <CodeBlock source={scenario.scriptSource} />
              {logs.length > 0 ? (
                <div className="mt-2 min-w-0 overflow-auto rounded-lg border bg-muted/40 p-2.5 font-mono text-[0.6875rem] leading-6">
                  {logs.map((line, position) => (
                    <div
                      className="whitespace-pre-wrap break-words"
                      key={`${line}-${position}`}
                    >
                      {line}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "component" && scenario ? (
            <div className="mt-2 min-w-0">
              <CodeBlock source={scenario.widgetSource} />
              <p className="mt-2 text-[0.6875rem] text-muted-foreground">
                {compiled ? (
                  <>
                    esbuild-wasm compiled this to {compiled.bytes.toLocaleString()} bytes
                    of ESM in this tab, in {compiled.ms} ms, and it is mounted above.
                  </>
                ) : (
                  <>
                    Not compiled. This step runs on <code>fetch</code> alone and its
                    component calls nothing, so the result above is drawn by the page —
                    compiling it for real means fetching 13.5 MB of WebAssembly.
                  </>
                )}
              </p>
              {compiled ? null : (
                <button
                  className="mt-2 rounded-md border px-2.5 py-1 text-[0.6875rem] font-medium transition-colors hover:border-brand disabled:opacity-50"
                  disabled={running}
                  onClick={() => {
                    forced.current.add(scenario.id);
                    void go(index);
                  }}
                  type="button"
                >
                  Compile and mount it for real
                </button>
              )}
            </div>
          ) : null}

          {tab === "files" ? (
            <div className="mt-2 min-w-0 rounded-lg border">
              <div className="flex flex-wrap items-baseline gap-x-2 border-b px-2.5 py-1.5 text-[0.6875rem] text-muted-foreground">
                <span className="font-medium">/work</span>
                {sandboxId ? (
                  <span className="min-w-0 truncate font-mono">sandbox {sandboxId}</span>
                ) : null}
                {files ? (
                  <span className="ml-auto">
                    {files.length} file{files.length === 1 ? "" : "s"}
                  </span>
                ) : null}
              </div>
              <div className="max-h-40 overflow-auto">
                {filesError ? (
                  <p className="px-2.5 py-2 text-[0.6875rem] text-destructive">
                    {filesError}
                  </p>
                ) : files === null ? (
                  <p className="px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
                    Fetching the bash interpreter (6 MB of WebAssembly)…
                  </p>
                ) : files.length === 0 ? (
                  <p className="px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
                    Empty — nothing has been written to this sandbox yet.
                  </p>
                ) : (
                  <ul className="divide-y">
                    {files.map((file) => (
                      <li
                        className="flex items-baseline gap-3 whitespace-nowrap px-2.5 py-1 font-mono text-[0.6875rem]"
                        key={file.path}
                      >
                        <span className="min-w-0 flex-1 truncate">{file.path}</span>
                        <span className="text-muted-foreground">{file.size} B</span>
                        <span className="text-muted-foreground/70">
                          {file.hash.slice(0, 8)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </div>

        <p className="text-[0.6875rem] text-muted-foreground">
          Real anonymous calls to api.github.com and a real bash interpreter, both in
          this tab — no sign-in, no token, nothing through our servers.
          {rateLimit
            ? ` ${rateLimit.remaining} of ${rateLimit.limit} anonymous GitHub requests left on your IP this hour.`
            : ""}
        </p>
      </div>
    </div>
  );
}
