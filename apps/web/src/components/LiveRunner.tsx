/**
 * The hero, running for real.
 *
 * Everything below the code block is a live execution of the snippet the code
 * block shows: a Proxy resolves `tools.github.users.getByUsername` through the
 * registry dispatch table into an anonymous fetch against api.github.com, the
 * per-call spans and console output are what actually happened, and the chart
 * is drawn from the star counts that came back. There is no recorded fixture
 * and no sign-in — GitHub's public REST API is CORS-enabled and bills its
 * 60/hr anonymous budget to the visitor's own IP.
 *
 * Failures are shown, never smoothed over. A rate-limited or offline visitor
 * gets told which of those it was; nothing renders a plausible-looking chart
 * out of data we did not receive.
 *
 * Degradation: <CodeSample> is inert markup rendered on the first paint, and
 * the interactive half is wrapped in an error boundary that falls back to it.
 * (The page is a client-rendered SPA, so a total JS failure yields an empty
 * document regardless — the boundary covers the failure mode that is actually
 * reachable, a throw inside the runner.)
 */
import { AlertTriangle, Loader2, Play, Terminal } from "lucide-react";
import { Component, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import report, { type ChartSpec } from "../lib/report";
import {
  createTools,
  RegistryError,
  type CallEvent,
  type RateLimit,
} from "../lib/registry";
import { CodeSample } from "./CodeSample";

const DEFAULT_USERNAME = "octocat";

// ---------------------------------------------------------------------------
// Failure copy — one honest sentence per way this can go wrong
// ---------------------------------------------------------------------------

function describeFailure(error: unknown, username: string): string {
  if (error instanceof RegistryError) {
    switch (error.kind) {
      case "rate_limit":
        return "GitHub's anonymous rate limit (60/hr) is exhausted — try again later.";
      case "not_found":
        return `GitHub has no user named "${username}" — check the handle and run again.`;
      case "network":
        return "Couldn't reach api.github.com — you may be offline, or a network filter is blocking it.";
      case "unknown_operation":
        return error.message;
      default:
        return error.message;
    }
  }
  if (error instanceof Error) return error.message;
  return "The run failed for an unknown reason.";
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

const DOT: Record<CallEvent["status"], string> = {
  pending: "bg-muted-foreground/60 animate-pulse",
  ok: "bg-emerald-500",
  error: "bg-destructive",
};

function CallRow({ call }: { call: CallEvent }) {
  const [namespace, ...rest] = call.operation.split(".");
  return (
    <div className="flex items-center gap-2 font-mono text-[0.6875rem] leading-6">
      <span
        aria-hidden
        className={`size-1.5 shrink-0 rounded-full ${DOT[call.status]}`}
      />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-sky-700 dark:text-sky-300">{namespace}</span>
        <span className="text-foreground/45">.</span>
        {rest.join(".")}
      </span>
      {call.httpStatus ? (
        <span
          className={`shrink-0 tabular-nums ${
            call.status === "error" ? "text-destructive" : "text-muted-foreground"
          }`}
        >
          {call.httpStatus}
        </span>
      ) : null}
      <span className="w-14 shrink-0 text-right tabular-nums text-muted-foreground">
        {call.ms === undefined ? "…" : `${call.ms} ms`}
      </span>
    </div>
  );
}

function BarChart({ chart }: { chart: ChartSpec }) {
  const values = chart.series[0]?.values ?? [];
  const max = Math.max(1, ...values);
  return (
    <figure className="min-w-0">
      <figcaption className="truncate text-[0.6875rem] text-muted-foreground">
        {chart.title}
      </figcaption>
      <div className="mt-2 flex flex-col gap-1.5">
        {chart.labels.map((label, index) => {
          const value = values[index] ?? 0;
          return (
            <div className="flex items-center gap-2" key={`${label}-${index}`}>
              <span
                className="w-24 shrink-0 truncate font-mono text-[0.6875rem] text-muted-foreground sm:w-32"
                title={label}
              >
                {label}
              </span>
              <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className="block h-full rounded-full bg-brand"
                  style={{ width: `${value === 0 ? 0 : (value / max) * 100}%` }}
                />
              </span>
              <span className="w-10 shrink-0 text-right font-mono text-[0.6875rem] tabular-nums">
                {value}
              </span>
            </div>
          );
        })}
      </div>
    </figure>
  );
}

// ---------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------

type Status = "idle" | "running" | "done" | "failed";

function Runner() {
  const [username, setUsername] = useState(DEFAULT_USERNAME);
  const [status, setStatus] = useState<Status>("idle");
  const [calls, setCalls] = useState<CallEvent[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [chart, setChart] = useState<ChartSpec | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [rateLimit, setRateLimit] = useState<RateLimit | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // A run in flight when the component goes away would settle into a dead tree.
  useEffect(() => () => abortRef.current?.abort(), []);

  const run = useCallback(async () => {
    const handle = username.trim() || DEFAULT_USERNAME;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStatus("running");
    setCalls([]);
    setLogs([]);
    setChart(null);
    setFailure(null);

    const onEvent = (event: CallEvent) => {
      if (controller.signal.aborted) return;
      if (event.rateLimit) setRateLimit(event.rateLimit);
      setCalls((previous) => {
        const index = previous.findIndex((call) => call.id === event.id);
        if (index === -1) return [...previous, event];
        const next = [...previous];
        next[index] = event;
        return next;
      });
    };

    const tools = createTools({ onEvent, signal: controller.signal });
    const captured: string[] = [];

    try {
      const result = await report({ username: handle }, tools, {
        log: (message) => {
          captured.push(message);
          if (!controller.signal.aborted) setLogs([...captured]);
        },
      });
      if (controller.signal.aborted) return;
      setChart(result.chart);
      setStatus("done");
    } catch (error) {
      if (controller.signal.aborted) return;
      setFailure(describeFailure(error, handle));
      setStatus("failed");
    }
  }, [username]);

  const running = status === "running";

  return (
    <div className="mt-3 min-w-0 rounded-xl border bg-muted/40 p-3 sm:p-4">
      <form
        className="flex min-w-0 flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <label
          className="font-mono text-[0.6875rem] text-muted-foreground"
          htmlFor="live-runner-username"
        >
          username
        </label>
        <input
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="h-9 min-w-0 flex-1 rounded-lg border bg-card px-2.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          id="live-runner-username"
          onChange={(event) => setUsername(event.target.value)}
          placeholder={DEFAULT_USERNAME}
          spellCheck={false}
          value={username}
        />
        <button
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-70"
          disabled={running}
          type="submit"
        >
          {running ? (
            <Loader2 aria-hidden className="size-3.5 animate-spin" />
          ) : (
            <Play aria-hidden className="size-3.5" />
          )}
          {running ? "Running" : "Run"}
        </button>
      </form>

      <div aria-live="polite" className="min-w-0">
        {status === "idle" ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Press Run. The calls are made from this page, anonymously, against
            the real GitHub API — no sign-in, no token.
          </p>
        ) : null}

        {calls.length > 0 ? (
          <div className="mt-3 min-w-0 border-t pt-3">
            {calls.map((call) => (
              <CallRow call={call} key={call.id} />
            ))}
          </div>
        ) : null}

        {failure ? (
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-foreground">
            <AlertTriangle
              aria-hidden
              className="mt-px size-3.5 shrink-0 text-destructive"
            />
            <span className="min-w-0">{failure}</span>
          </p>
        ) : null}

        {logs.length > 0 ? (
          <div className="mt-3 min-w-0 border-t pt-3">
            {logs.map((line, index) => (
              <p
                className="flex min-w-0 gap-2 font-mono text-[0.6875rem] leading-6"
                key={`${line}-${index}`}
              >
                <Terminal
                  aria-hidden
                  className="mt-1.5 size-3 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 break-words">{line}</span>
              </p>
            ))}
          </div>
        ) : null}

        {chart ? (
          <div className="mt-3 min-w-0 border-t pt-3">
            <BarChart chart={chart} />
          </div>
        ) : null}

        {rateLimit ? (
          <p className="mt-3 text-[0.6875rem] text-muted-foreground">
            {rateLimit.remaining} of {rateLimit.limit} anonymous GitHub requests
            left on your IP this hour.
          </p>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Boundary
// ---------------------------------------------------------------------------

class RunnerBoundary extends Component<
  { children: ReactNode },
  { crashed: boolean }
> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    // The code block above the boundary is untouched; a crash here just means
    // the hero is the static snippet it used to be.
    return this.state.crashed ? null : this.props.children;
  }
}

export function LiveRunner({ className = "" }: { className?: string }) {
  return (
    <figure className={`min-w-0 ${className}`}>
      <CodeSample />
      <RunnerBoundary>
        <Runner />
      </RunnerBoundary>
      {/* This caption must describe what THIS page does, not the product. The
          calls above are plain fetches from your browser to api.github.com —
          they do not go through a sandbox or our gateway, so the old
          "runs in a sandbox that never holds a token" line was false here. */}
      <figcaption className="mt-2 text-xs text-muted-foreground">
        Real calls to api.github.com, made from this page — anonymously, with no
        token and nothing through our servers. In the product, the model writes
        this and the gateway injects your credentials server-side.
      </figcaption>
    </figure>
  );
}
