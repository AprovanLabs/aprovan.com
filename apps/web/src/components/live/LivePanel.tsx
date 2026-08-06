/**
 * The Live panel — the homepage hero, running for real.
 *
 * One panel. One sandbox. Four scenarios that each act on the state the
 * previous one left behind. Clicking through them is not a slideshow of
 * unrelated demos: step 1 fetches from GitHub and declares a file, step 2 ranks
 * that file with `awk` inside a WebAssembly shell, step 3's mounted component
 * writes notes of its own, and step 4 composes the lot. Nothing is staged and
 * nothing is a fixture.
 *
 * Six things are load-bearing and easy to break:
 *
 *   1. **The sandbox is shared and long-lived.** Created lazily, reused for the
 *      life of the tab, destroyed only by Reset. If each scenario got its own,
 *      the entire argument collapses.
 *   2. **The rail is cumulative.** Spans are never cleared between scenarios,
 *      only on Reset, so by step 4 the visitor is looking at the whole history
 *      — anonymous GitHub fetches, interpreter execs, and the calls the mounted
 *      widget made on its own, marked and tinted apart from the rest.
 *   3. **Step 1's file is declared, not written.** Its script returns
 *      `files: { … }` because a write needs the 6.1 MB interpreter and step 1
 *      is the step that must answer with neither wasm loaded. The panel
 *      materialises those files the first time the interpreter is up — see
 *      {@link flushDeclaredFiles}.
 *   4. **A script that throws is not a dead end.** Its message is handed to the
 *      widget as `props.error`, which every scenario source renders as content.
 *      A rate-limited visitor gets told, and steps 2–4 still run against
 *      whatever the sandbox already holds.
 *   5. **The loop has two gears, and the expensive one is opt-in.** See
 *      {@link Loop} — this is the single most important thing in the file, and
 *      the one a well-meaning edit is most likely to undo.
 *   6. **New data every pass.** The loop hands step 1 a different account from
 *      `LOOP_HANDLES` on every cycle, so the sandbox accumulates
 *      `repos/<handle>.json`, `notes/<handle>.md` and a growing `runs.csv`
 *      rather than redrawing the same four screens. GitHub is called at most
 *      once per handle — `tools.ts` caches the responses and the rail marks the
 *      repeats `cached`, because sixty anonymous requests an hour does not
 *      survive a carousel that refetches.
 *
 * The lazy-loading rules live in `sandbox.ts` and `compiler.ts`; what this file
 * decides is *when* to trigger them. `needsInterpreter` and `needsCompiler` on
 * each manifest entry are the levers.
 */
import {
  AlertTriangle,
  Code2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SquarePlay,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MountedWidget } from "@aprovan/patchwork";
import {
  LIVE_SCENARIOS,
  LOOP_HANDLES,
  type LiveScenario,
} from "@/live-scenarios/manifest";
import { RegistryError } from "../../lib/registry";
import { CodeBlock, toolCallLines } from "./CodeBlock";
import {
  isCompilerLoaded,
  liveManifest,
  loadCompiler,
  setWidgetDispatch,
} from "./compiler";
import { FileView, type FileViewState } from "./FileView";
import { ResultView } from "./ResultView";
import {
  isInterpreterLoaded,
  loadSandbox,
  onSandboxReady,
  resetSandbox,
  type FileEntry,
} from "./sandbox";
import { runScript } from "./script";
import { SpanRail } from "./SpanRail";
import type { Span } from "./spans";
import {
  appendSpan,
  createDispatch,
  createToolsRoot,
  resetResponseCache,
  type Dispatch,
  type RateLimit,
} from "./tools";

/** How long a finished scenario stays on screen before the loop advances. */
const DWELL_MS = 4_500;
/**
 * Step 1 gets longer. It is the one a visitor actually reads, and in the free
 * gear it is the *only* step, so its dwell is also the loop's period.
 */
const FIRST_DWELL_MS = 8_000;

type Phase = "idle" | "running" | "ready";
type ResultView_ = "result" | "source";

/**
 * The loop's two gears.
 *
 * This is the resolution of a real regression: autoplay used to advance through
 * every step on its own, which meant a visitor who left the tab open silently
 * downloaded the 6 MB interpreter at about t+12s and 13.5 MB of esbuild
 * shortly after. Measured 6.36 MB transferred with **zero interaction** on a
 * page whose first paint is ~150 kB. Turning autoplay off fixed the bytes and
 * lost the motion.
 *
 *   - `"free"` — the gear an idle visitor gets. It cycles step 1 alone, handing
 *     it a new account each pass. Step 1 is `needsInterpreter: false` and
 *     `needsCompiler: false`, so this gear cannot load WebAssembly even if it
 *     runs all afternoon; its whole network cost is two anonymous GETs per
 *     handle, once, and the response cache serves every pass after that. It
 *     starts only when an IntersectionObserver says the panel is actually on
 *     screen, and never under `prefers-reduced-motion`.
 *   - `"full"` — all four steps on a loop, entered only by an explicit click.
 *     That click is the gate: nothing in this panel fetches WebAssembly until a
 *     visitor asks for it, and the control says in words what pressing it
 *     downloads before they do.
 *   - `"off"` — any pointer interaction anywhere in the panel, per the original
 *     rule that the panel must never move out from under someone using it.
 *
 * A notice was the alternative to the click, and it loses: a notice explains
 * the 6.36 MB, it does not prevent it. So the panel does both — it gates on the
 * click *and* says what the click costs.
 */
type Loop = "off" | "free" | "full";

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
 * The argument object a scenario's script is called with.
 *
 * Every step gets the pass's handle, not just step 1: step 2 stamps it into
 * `runs.csv` and step 3 names its note after it, which is what turns four
 * overwritten files into four growing ones. A step that does not destructure
 * `username` is unaffected.
 */
function inputFor(
  scenario: LiveScenario,
  handle: string,
): Record<string, unknown> {
  return { ...scenario.scriptInput, username: handle };
}

/**
 * The bookkeeping key for "this script has already run".
 *
 * Only staging steps consult it — the target always runs. Keyed on the *input*
 * as well as the id, because the loop's whole point is that step 1 runs again
 * with a different account: without the input in the key, advancing to step 2
 * on a new pass would skip the fetch that step 2 is about to rank, and rank the
 * previous account's data under this one's name.
 */
function runKey(scenario: LiveScenario, input: Record<string, unknown>): string {
  return `${scenario.id}::${JSON.stringify(input)}`;
}

/** Paths whose bytes differ from what they were when this step started. */
function diffAgainst(
  entries: readonly FileEntry[],
  baseline: ReadonlyMap<string, string>,
): Set<string> {
  const changed = new Set<string>();
  for (const entry of entries) {
    if (baseline.get(entry.path) !== entry.hash) changed.add(entry.path);
  }
  return changed;
}

/** `prefers-reduced-motion: reduce`, live. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = (): void => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return reduced;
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
  const [view, setView] = useState<ResultView_>("result");

  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [filesState, setFilesState] = useState<FileViewState>("cold");
  const [filesError, setFilesError] = useState<string | null>(null);
  const [sandboxId, setSandboxId] = useState<string | null>(null);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const [queued, setQueued] = useState<string[]>([]);
  const [generation, setGeneration] = useState(0);
  const [warm, setWarm] = useState(false);

  const [loop, setLoop] = useState<Loop>("off");
  /** The account this pass is running against — the reactive twin of `handleRef`. */
  const [handle, setHandle] = useState<string>(LOOP_HANDLES[0] ?? "octocat");
  const [cycle, setCycle] = useState(0);
  const [floor, setFloor] = useState(0);
  const reduced = useReducedMotion();

  const host = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedWidget | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** Scripts already run against the current sandbox, keyed by id + input. */
  const ran = useRef(new Set<string>());
  /** The props each scenario's widget was last given. */
  const propsById = useRef(new Map<string, Record<string, unknown>>());
  const logsById = useRef(new Map<string, string[]>());
  const noteById = useRef(new Map<string, string>());
  /** Files a script declared but that no interpreter existed to write yet. */
  const declared = useRef(new Map<string, string>());
  /** Scenarios the visitor explicitly asked to compile for real. */
  const forced = useRef(new Set<string>());
  /** The handle the current pass is running against. */
  const handleRef = useRef<string>(LOOP_HANDLES[0] ?? "octocat");
  /** Highest span id seen, so a run can mark where its own spans begin. */
  const lastSpanId = useRef(0);
  /** The filesystem as it stood when the current step started. */
  const baseline = useRef(new Map<string, string>());
  const filesRef = useRef<FileEntry[] | null>(null);
  const started = useRef(false);

  const emit = useCallback((span: Span) => {
    if (span.id > lastSpanId.current) lastSpanId.current = span.id;
    setSpans(appendSpan(span));
  }, []);

  /**
   * Write out every file a script declared rather than wrote.
   *
   * Called only when the interpreter is about to be up anyway, which is the
   * whole trick: step 1 can name `/work/repos.json` without paying 6.1 MB to
   * create it, and a visitor who never leaves step 1 never pays either. A write
   * that fails goes back on the queue — the next step that needs the file will
   * try again and then fail loudly with its own message.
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
    setQueued([...declared.current.keys()]);
  }, []);

  const go = useCallback(
    async (target: number, next?: string): Promise<void> => {
      const scenario = LIVE_SCENARIOS[target];
      if (!scenario) return;
      if (next) handleRef.current = next;
      const account = handleRef.current;
      setHandle(account);

      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;

      setIndex(target);
      setPhase("running");
      setMountFailure(null);
      setView("result");
      // The log box sits directly under the script it belongs to; leaving the
      // previous step's output there while a new one runs reads as this step's
      // output.
      setLogs([]);
      // Only spans this run emits should light up a line in the listing on
      // screen, and only this run's writes should mark a file row as changed.
      setFloor(lastSpanId.current);
      baseline.current = new Map(
        (filesRef.current ?? []).map((file) => [file.path, file.hash]),
      );
      setChanged(new Set());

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
        const input = inputFor(current, account);
        const key = runKey(current, input);
        // The step the visitor is actually looking at always runs again; the
        // ones before it are staging and their effects are already on disk.
        // Re-running the target is what makes step 4 report the note step 3
        // wrote two clicks ago rather than the filesystem as it stood on the
        // first pass — and it is safe for step 1 too, because every `github.*`
        // response is cached for the life of the tab (`tools.ts`), so a repeat
        // costs nothing and the rail says `cached` rather than pretending to
        // have made a round trip.
        if (step !== target && ran.current.has(key)) continue;

        // Everything step 1 declared has to be on disk before a step that reads
        // it runs. This is also the point where the interpreter loads.
        if (current.needsInterpreter) await flushDeclaredFiles(scriptDispatch);
        if (controller.signal.aborted) return;

        try {
          const run = await runScript(current.scriptSource, input, scriptDispatch);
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
        // every subsequent visit with the same arguments, and retrying on each
        // click would burn the visitor's rate limit to reprint one sentence.
        ran.current.add(key);
      }

      setQueued([...declared.current.keys()]);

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
      // the source view says so.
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
        const begun = performance.now();
        const built = await compiler.compile(
          scenario.widgetSource,
          liveManifest(scenario.id),
        );
        const ms = Math.round(performance.now() - begun);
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

  // First run when the panel is on screen, and the free gear with it. Step 1 is
  // a pair of anonymous GETs and nothing else — no interpreter, no compiler —
  // so it is cheap enough to start without being asked, and a still hero is a
  // worse one. `started` makes this once-per-mount regardless of how often the
  // effect is re-created.
  useEffect(() => {
    const node = root.current;
    if (!node || started.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        if (started.current) return;
        started.current = true;
        void go(0);
        if (!reduced) setLoop("free");
      },
      { rootMargin: "0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [go, reduced]);

  // The loop's clock. `free` re-runs step 1 with the next account; `full` walks
  // 1→4 and takes the next account when it wraps.
  useEffect(() => {
    if (loop === "off" || reduced || phase !== "ready") return;
    const dwell = index === 0 ? FIRST_DWELL_MS : DWELL_MS;
    const timer = window.setTimeout(() => {
      if (loop === "free") {
        setCycle((value) => value + 1);
        return;
      }
      const next = (index + 1) % LIVE_SCENARIOS.length;
      if (next === 0) setCycle((value) => value + 1);
      else void go(next);
    }, dwell);
    return () => window.clearTimeout(timer);
  }, [loop, reduced, phase, index, cycle, go]);

  // A new cycle means a new account. Cycle 0 is the one the observer ran.
  useEffect(() => {
    if (cycle === 0) return;
    void go(0, LOOP_HANDLES[cycle % LOOP_HANDLES.length]);
  }, [cycle, go]);

  /**
   * The file view, wired without ever being the thing that pays for the
   * interpreter.
   *
   * It attaches when the sandbox already exists, and otherwise waits for
   * `onSandboxReady` — so it is live from the first `sandbox.exec` a scenario
   * makes, and completely inert until then.
   */
  useEffect(() => {
    let live = true;
    let unsubscribe = (): void => {};
    let attached = false;

    const attach = (): void => {
      if (attached || !live || !isInterpreterLoaded()) return;
      attached = true;
      setWarm(true);
      setFilesState("booting");
      loadSandbox().then(
        (box) => {
          if (!live) return;
          setSandboxId(box.id);
          const refresh = (): void => {
            box.listFiles().then(
              (entries) => {
                if (!live) return;
                filesRef.current = entries;
                setFiles(entries);
                setChanged(diffAgainst(entries, baseline.current));
                setFilesState("ready");
              },
              (error: unknown) => {
                if (!live) return;
                setFilesError(describe(error));
                setFilesState("error");
              },
            );
          };
          unsubscribe = box.subscribe(refresh);
          refresh();
        },
        (error: unknown) => {
          if (!live) return;
          setFilesError(describe(error));
          setFilesState("error");
        },
      );
    };

    attach();
    const off = onSandboxReady(attach);
    return () => {
      live = false;
      off();
      unsubscribe();
    };
  }, [generation]);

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
    baseline.current.clear();
    filesRef.current = null;
    handleRef.current = LOOP_HANDLES[0] ?? "octocat";
    setHandle(handleRef.current);
    resetResponseCache();
    setSpans([]);
    setFiles(null);
    setFilesError(null);
    setFilesState(isInterpreterLoaded() ? "booting" : "cold");
    setSandboxId(null);
    setChanged(new Set());
    setQueued([]);
    setCompiled(null);
    setMountFailure(null);
    setNote(null);
    setProblems([]);
    setInputs({});
    setLogs([]);
    setCycle(0);
    setPhase("idle");
    await resetSandbox();
    setGeneration((value) => value + 1);
    void go(0);
  }, [go]);

  const scenario = LIVE_SCENARIOS[index] as LiveScenario | undefined;
  const running = phase === "running";
  const looping = loop !== "off" && !reduced;

  /** `namespace.procedure` → the line of the script that calls it. */
  const callLines = useMemo(
    () => (scenario ? toolCallLines(scenario.scriptSource) : new Map<string, number>()),
    [scenario],
  );

  /**
   * The line to light up: the call site of the newest script span this run
   * emitted. Derived from real telemetry, so a line only glows while (or just
   * after) its call was genuinely in flight — there is no timer walking down
   * the source pretending to execute it.
   */
  const activeLine = useMemo(() => {
    for (let i = spans.length - 1; i >= 0; i -= 1) {
      const span = spans[i];
      if (span.origin !== "script" || span.id <= floor) continue;
      const line = callLines.get(span.operation);
      if (line !== undefined) return line;
    }
    return null;
  }, [spans, floor, callLines]);

  const dwell = index === 0 ? FIRST_DWELL_MS : DWELL_MS;

  return (
    <div
      className={`min-w-0 rounded-xl border bg-card ${className}`}
      // Any deliberate touch stops the loop for good — including a click inside
      // the mounted widget, which is exactly when a visitor least wants the
      // panel to move out from under them. The play button re-arms it, because
      // its click lands after this capture.
      onPointerDownCapture={() => setLoop("off")}
      ref={root}
    >
      {/* Scenario selector */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b px-3 py-2.5">
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {LIVE_SCENARIOS.map((entry, position) => {
            const current = position === index;
            return (
              <button
                aria-current={current}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${
                  current
                    ? "border-brand bg-brand/10 font-medium"
                    : "text-muted-foreground hover:border-brand"
                }`}
                key={entry.id}
                onClick={() => void go(position)}
                type="button"
              >
                {current && running ? (
                  <Loader2
                    aria-hidden
                    className="size-3 shrink-0 text-brand motion-safe:animate-spin"
                  />
                ) : (
                  <span className="font-mono text-[0.625rem] text-muted-foreground">
                    {position + 1}
                  </span>
                )}
                {entry.title}
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            aria-label={
              loop === "full"
                ? "Pause the loop"
                : "Loop through all four steps — downloads WebAssembly"
            }
            aria-pressed={loop === "full"}
            className={`inline-flex size-7 items-center justify-center rounded-md border transition-colors hover:border-brand hover:text-foreground ${
              loop === "full" ? "border-brand text-brand" : "text-muted-foreground"
            }`}
            onClick={() => setLoop((value) => (value === "full" ? "off" : "full"))}
            type="button"
          >
            {loop === "full" ? (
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

      {/* Countdown to the next step. A bar rather than a number: it is
          peripheral information, and a ticking digit next to running code reads
          as part of the output. */}
      <div className="h-0.5 w-full overflow-hidden bg-muted">
        {looping && phase === "ready" ? (
          <div
            className="live-countdown h-full w-full bg-brand/70"
            key={`${index}-${cycle}-${loop}`}
            style={{ animationDuration: `${dwell}ms` }}
          />
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-3 p-3 sm:p-4">
        {/* The script. Permanently on screen, at the top, because "how does a
            tool call actually work" is the question this panel exists to
            answer and it cannot be answered from behind a disclosure. */}
        {scenario ? (
          <CodeBlock
            activeLine={activeLine}
            collapsedClass="max-h-56"
            expandable
            label={
              <span className="flex min-w-0 items-center gap-1.5">
                <Code2 aria-hidden className="size-3 shrink-0" />
                <span className="truncate">
                  Step {index + 1} — the script that is running
                </span>
              </span>
            }
            source={scenario.scriptSource}
            trailing={
              <span className="hidden shrink-0 items-center gap-1 sm:inline-flex">
                <span className="rounded-[2px] bg-brand/15 px-1 font-mono font-semibold text-sky-700 dark:text-sky-300">
                  tools.*
                </span>
                <span>= a real call</span>
              </span>
            }
          />
        ) : null}

        {logs.length > 0 ? (
          <div className="min-w-0 overflow-auto rounded-lg border bg-muted/40 p-2.5 font-mono text-[0.6875rem] leading-6">
            {logs.map((line, position) => (
              <div className="whitespace-pre-wrap break-words" key={`${line}-${position}`}>
                <span className="select-none text-muted-foreground/60">{"> "}</span>
                {line}
              </div>
            ))}
          </div>
        ) : null}

        {/* What this step is. The paths get their own row rather than sharing
            one with the sentence: two `/work/…` chips are wide enough to squeeze
            the prose down to one word per line at 375px. */}
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs text-muted-foreground">{scenario?.oneLiner ?? ""}</p>
          {scenario && scenario.produces.length > 0 ? (
            <div className="flex min-w-0 flex-wrap gap-1">
              {scenario.produces.map((path) => (
                <span
                  className="rounded-sm bg-muted px-1.5 py-px font-mono text-[0.625rem] text-muted-foreground"
                  key={path}
                >
                  {path}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {/* Result — the hero of the panel, with its source one click away */}
        <div className="min-w-0 overflow-hidden rounded-lg border bg-muted/30">
          <div className="flex min-w-0 items-center gap-2 border-b bg-muted/60 px-2.5 py-1 text-[0.6875rem] text-muted-foreground">
            <SquarePlay aria-hidden className="size-3 shrink-0" />
            <span className="min-w-0 truncate">
              {compiled
                ? `Compiled in this tab — ${compiled.bytes.toLocaleString()} bytes of ESM in ${compiled.ms} ms`
                : "Rendered by the page — this step's component makes no calls"}
            </span>
            <span className="ml-auto flex shrink-0 rounded-md border p-px">
              {(["result", "source"] as const).map((name) => (
                <button
                  aria-pressed={view === name}
                  className={`rounded-[3px] px-1.5 py-0.5 capitalize transition-colors ${
                    view === name
                      ? "bg-brand/15 font-medium text-brand"
                      : "hover:text-foreground"
                  }`}
                  key={name}
                  onClick={() => setView(name)}
                  type="button"
                >
                  {name}
                </button>
              ))}
            </span>
          </div>

          <div className="min-w-0 p-3">
            {/* Never unmounted: patchwork owns the host subtree, and toggling
                the view must not destroy a mounted widget's state. */}
            <div className={view === "source" ? "hidden" : "min-h-40 min-w-0"}>
              <div className="min-w-0" ref={host} />
              {compiled ? null : <ResultView pending={running} props={inputs} />}
            </div>

            {view === "source" && scenario ? (
              <div className="min-w-0">
                <CodeBlock expandable source={scenario.widgetSource} />
                {compiled ? null : (
                  <div className="mt-2 flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:items-center">
                    <p className="min-w-0 text-[0.6875rem] text-muted-foreground sm:flex-1">
                      Not compiled. This step's component is a pure function of its
                      props, so the page draws the result — compiling it for real
                      means fetching 13.5 MB of WebAssembly.
                    </p>
                    <button
                      className="shrink-0 rounded-md border px-2.5 py-1 text-[0.6875rem] font-medium transition-colors hover:border-brand disabled:opacity-50"
                      disabled={running}
                      onClick={() => {
                        forced.current.add(scenario.id);
                        void go(index);
                      }}
                      type="button"
                    >
                      Compile and mount it for real
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {mountFailure ? (
          <p className="flex min-w-0 items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs">
            <AlertTriangle aria-hidden className="mt-px size-3.5 shrink-0 text-destructive" />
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

        {/* The sandbox, always on screen — watching files appear is the whole
            claim that these four steps share one dataset. */}
        <FileView
          changed={changed}
          error={filesError}
          files={files}
          queued={queued}
          sandboxId={sandboxId}
          state={filesState}
        />

        <p className="text-[0.6875rem] text-muted-foreground">
          {loop === "full"
            ? `Looping all four steps, one account per pass (${handle} now) — press pause, or touch anything, to stop.`
            : loop === "free"
              ? `Looping step 1 with a new account each pass (${handle} now). Press play to run all four — the bash step fetches a 6 MB WebAssembly interpreter and the first compiled component 13.5 MB more. Nothing is downloaded until you ask.`
              : warm
                ? "Press play to loop all four steps again."
                : "Press play to run all four steps on a loop — the bash step fetches a 6 MB WebAssembly interpreter and the first compiled component 13.5 MB more. Nothing is downloaded until you ask."}
        </p>

        <p className="text-[0.6875rem] text-muted-foreground">
          Real anonymous calls to api.github.com and a real bash interpreter, both in
          this tab — no sign-in, no token, nothing through our servers.
          {rateLimit
            ? ` ${rateLimit.remaining} of ${rateLimit.limit} anonymous GitHub requests left on your IP this hour; repeats within this tab are answered from cache and marked on the rail.`
            : ""}
        </p>
      </div>
    </div>
  );
}
