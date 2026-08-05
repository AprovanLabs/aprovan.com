/**
 * TraceViewer — renders a {@link RunTrace} so a non-expert can answer one
 * question: why did this run differ from the last one?
 *
 * Design commitments, in priority order:
 *
 *   1. THE DIFF IS THE HEADLINE. Non-determinism is only acceptable here
 *      because the cause is visible. Two runs of one prompt produce different
 *      code; the source panel diffs them by default whenever a previous run
 *      exists, rather than making the viewer hunt for it.
 *   2. FAILURES ARE CONTENT, NOT ERROR STATES. A compile failure renders the
 *      esbuild diagnostic with file, line, column, and the offending source
 *      line. A failed tool call renders its status and message. Nothing is
 *      swallowed into a generic "something went wrong".
 *   3. EVERYTHING IS COPYABLE. One button puts the whole trace on the
 *      clipboard as JSON, byte-identical to what the recorder produced.
 *
 * Safety: generated source is untrusted text. It is only ever placed inside
 * `<pre>`/`<code>` as a React child, which escapes it. There is no
 * `dangerouslySetInnerHTML` in this file and there must never be one — the
 * compiler/sandbox path is the only thing allowed to execute this source.
 *
 * Mobile: the page body must not scroll horizontally at 375px. Every wide
 * region (source, diff, prompt, JSON) scrolls inside its own
 * `overflow-x-auto` container, and every flex/grid child that contains one
 * carries `min-w-0` so it can actually shrink.
 */

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock,
  Copy,
  FileCode2,
  Hammer,
  MonitorPlay,
  Radio,
  Sparkles,
} from "lucide-react";
import { cn } from "@aprovan/ui";
import {
  isCallSpan,
  isCompileSpan,
  isGenerationSpan,
  traceSource,
  type CallSpan,
  type CompileDiagnostic,
  type CompileSpan,
  type GenerationSpan,
  type LogLevel,
  type RunTrace,
  type SpanKind,
  type TraceSpan,
} from "@/lib/trace/types";
import { diffLines } from "./diff";

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function formatMs(ms: number | undefined): string {
  if (ms === undefined) return "—";
  if (ms < 1) return "<1 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

function formatCount(value: number | undefined): string {
  return value === undefined ? "not reported" : value.toLocaleString();
}

const KIND_LABEL: Record<SpanKind, string> = {
  generation: "generate",
  compile: "compile",
  call: "tool call",
  render: "render",
};

const KIND_ICON: Record<SpanKind, typeof Sparkles> = {
  generation: Sparkles,
  compile: Hammer,
  call: Radio,
  render: MonitorPlay,
};

/** Neutral fills by phase; brand red is reserved for failure. */
const KIND_BAR: Record<SpanKind, string> = {
  generation: "bg-foreground/70",
  compile: "bg-foreground/45",
  call: "bg-foreground/30",
  render: "bg-foreground/55",
};

const LOG_TONE: Record<LogLevel, string> = {
  error: "text-brand",
  warn: "text-amber-600 dark:text-amber-400",
  info: "text-muted-foreground",
  log: "text-muted-foreground",
  debug: "text-muted-foreground",
};

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

function Panel({
  title,
  action,
  children,
  className,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0 rounded-xl border bg-card", className)}>
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <h3 className="min-w-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {title}
        </h3>
        {action}
      </header>
      <div className="min-w-0 p-4">{children}</div>
    </section>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 min-w-0 truncate font-mono text-xs">{value}</dd>
    </div>
  );
}

/** A `<pre>` that scrolls inside itself and never widens the page. */
function CodeBlock({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="min-w-0 overflow-x-auto rounded-lg border bg-background">
      <pre className={cn("w-max min-w-full p-3 font-mono text-xs leading-relaxed", className)}>
        {children}
      </pre>
    </div>
  );
}

function ErrorCallout({
  code,
  message,
  status,
}: {
  code: string;
  message: string;
  status?: number;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-brand/40 bg-brand/5 p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-brand">
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
        <span className="font-mono">{code}</span>
        {status !== undefined ? (
          <span className="font-mono text-muted-foreground">HTTP {status}</span>
        ) : null}
      </div>
      <p className="mt-1.5 font-mono text-xs break-words whitespace-pre-wrap">{message}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Copy button
// ---------------------------------------------------------------------------

function CopyTraceButton({ trace }: { trace: RunTrace }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    const json = JSON.stringify(trace, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setState("copied");
    } catch {
      // Clipboard API is unavailable over http:// and in some embedded views.
      // Fall back to a selection-based copy rather than failing silently.
      try {
        const area = document.createElement("textarea");
        area.value = json;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        setState(ok ? "copied" : "failed");
      } catch {
        setState("failed");
      }
    }
    window.setTimeout(() => setState("idle"), 2000);
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors hover:bg-foreground/5"
    >
      {state === "copied" ? (
        <Check className="size-3 text-brand" aria-hidden />
      ) : (
        <Copy className="size-3" aria-hidden />
      )}
      {state === "copied" ? "copied" : state === "failed" ? "copy failed" : "copy trace JSON"}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

function SpanRow({
  span,
  traceStart,
  traceDuration,
  expanded,
  onToggle,
}: {
  span: TraceSpan;
  traceStart: number;
  traceDuration: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const Icon = KIND_ICON[span.kind];
  const duration = span.durationMs ?? 0;
  const offsetPct = traceDuration > 0 ? ((span.startedAt - traceStart) / traceDuration) * 100 : 0;
  // Floor the width so a 2 ms span is still visible next to a 4 s one.
  const widthPct = traceDuration > 0 ? Math.max((duration / traceDuration) * 100, 1.5) : 100;
  const failed = span.ok === false;

  return (
    <li className="min-w-0 border-b last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-foreground/[0.03] sm:gap-3"
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
          aria-hidden
        />
        <Icon
          className={cn("size-3.5 shrink-0", failed ? "text-brand" : "text-muted-foreground")}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-[10px] tracking-wide text-muted-foreground uppercase">
              {KIND_LABEL[span.kind]}
            </span>
            <span className="min-w-0 truncate font-mono text-xs">{span.label}</span>
          </div>
          <div className="mt-1 h-1.5 w-full min-w-0 overflow-hidden rounded-full bg-foreground/5">
            <div
              className={cn("h-full rounded-full", failed ? "bg-brand" : KIND_BAR[span.kind])}
              style={{ marginLeft: `${Math.min(offsetPct, 98)}%`, width: `${widthPct}%` }}
            />
          </div>
        </div>
        <span
          className={cn(
            "shrink-0 font-mono text-[11px] tabular-nums",
            failed ? "text-brand" : "text-muted-foreground",
          )}
        >
          {formatMs(span.durationMs)}
        </span>
      </button>

      {expanded ? <div className="min-w-0 space-y-3 px-3 pb-4 sm:pl-12">{spanDetail(span)}</div> : null}
    </li>
  );
}

function spanDetail(span: TraceSpan): React.ReactNode {
  return (
    <>
      {isGenerationSpan(span) ? <GenerationDetail span={span} /> : null}
      {isCompileSpan(span) ? <CompileDetail span={span} /> : null}
      {isCallSpan(span) ? <CallDetail span={span} /> : null}
      {span.error ? (
        <ErrorCallout
          code={span.error.code}
          message={span.error.message}
          {...(span.error.status !== undefined ? { status: span.error.status } : {})}
        />
      ) : null}
    </>
  );
}

function GenerationDetail({ span }: { span: GenerationSpan }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Field label="credentials" value={span.credentialMode} />
      <Field label="provider" value={span.provider} />
      <Field label="model" value={span.resolvedModel ?? span.model} />
      <Field label="stop reason" value={span.stopReason ?? "—"} />
      <Field label="prompt tokens" value={formatCount(span.usage.promptTokens)} />
      <Field label="completion tokens" value={formatCount(span.usage.completionTokens)} />
      <Field
        label="temperature"
        value={span.temperature === undefined ? "provider default" : String(span.temperature)}
      />
      <Field label="seed" value={span.seed === undefined ? "not set" : String(span.seed)} />
    </dl>
  );
}

function CompileDetail({ span }: { span: CompileSpan }) {
  return (
    <div className="min-w-0 space-y-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="compiler" value={span.compiler} />
        <Field label="input" value={`${span.inputBytes.toLocaleString()} B`} />
        <Field
          label="output"
          value={span.outputBytes === undefined ? "—" : `${span.outputBytes.toLocaleString()} B`}
        />
        <Field label="diagnostics" value={String(span.diagnostics.length)} />
      </dl>
      {span.diagnostics.map((diagnostic, index) => (
        <DiagnosticCallout key={`${diagnostic.text}-${index}`} diagnostic={diagnostic} />
      ))}
    </div>
  );
}

/**
 * One esbuild diagnostic, rendered in full: severity, file:line:column, the
 * message, the offending source line, and a caret under the exact column.
 * This is the thing a compile failure must never lose — a bare "build failed"
 * tells a viewer nothing about why this run broke and the last one didn't.
 */
function DiagnosticCallout({ diagnostic }: { diagnostic: CompileDiagnostic }) {
  const isError = diagnostic.severity === "error";
  return (
    <div
      className={cn(
        "min-w-0 rounded-lg border p-3",
        isError ? "border-brand/40 bg-brand/5" : "border-amber-500/40 bg-amber-500/5",
      )}
    >
      <div
        className={cn(
          "flex flex-wrap items-baseline gap-x-2 font-mono text-[11px]",
          isError ? "text-brand" : "text-amber-600 dark:text-amber-400",
        )}
      >
        <span className="font-medium">{diagnostic.severity}</span>
        {diagnostic.file ? (
          <span className="text-muted-foreground">
            {diagnostic.file}
            {diagnostic.line !== undefined ? `:${diagnostic.line}` : ""}
            {diagnostic.column !== undefined ? `:${diagnostic.column}` : ""}
          </span>
        ) : null}
      </div>
      <p className="mt-1 font-mono text-xs break-words whitespace-pre-wrap">{diagnostic.text}</p>
      {diagnostic.lineText ? (
        <CodeBlock className="mt-2">
          <span className="text-muted-foreground">{diagnostic.lineText}</span>
          {diagnostic.column !== undefined ? (
            <>
              {"\n"}
              <span className="text-brand">
                {" ".repeat(Math.max(diagnostic.column, 0))}
                {"^".repeat(Math.max(diagnostic.length ?? 1, 1))}
              </span>
            </>
          ) : null}
        </CodeBlock>
      ) : null}
    </div>
  );
}

function CallDetail({ span }: { span: CallSpan }) {
  return (
    <div className="min-w-0 space-y-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="namespace" value={span.namespace} />
        <Field label="operation" value={span.operation} />
        <Field label="http status" value={span.status === undefined ? "—" : String(span.status)} />
        <Field label="retries" value={String(span.retries.length)} />
      </dl>
      <div className="min-w-0">
        <p className="mb-1 text-[11px] tracking-wide text-muted-foreground uppercase">arguments</p>
        <CodeBlock>{JSON.stringify(span.args, null, 2)}</CodeBlock>
      </div>
      {span.retries.length > 0 ? (
        <ul className="min-w-0 space-y-1">
          {span.retries.map((retry) => (
            <li key={retry.attempt} className="font-mono text-[11px] text-muted-foreground">
              attempt {retry.attempt} · waited {formatMs(retry.delayMs)} · {retry.reason}
            </li>
          ))}
        </ul>
      ) : null}
      {span.resultPreview ? (
        <div className="min-w-0">
          <p className="mb-1 text-[11px] tracking-wide text-muted-foreground uppercase">
            result preview
          </p>
          <CodeBlock>{span.resultPreview}</CodeBlock>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Source + diff
// ---------------------------------------------------------------------------

function SourcePanel({
  source,
  previousSource,
  previousRunId,
}: {
  source: string | undefined;
  previousSource: string | undefined;
  previousRunId: string | undefined;
}) {
  const canDiff = Boolean(source !== undefined && previousSource !== undefined);
  const [view, setView] = useState<"source" | "diff">("diff");
  const active = canDiff ? view : "source";

  const diff = useMemo(
    () => (canDiff ? diffLines(previousSource ?? "", source ?? "") : null),
    [canDiff, previousSource, source],
  );

  if (source === undefined) {
    return (
      <Panel title="generated source">
        <p className="text-sm text-muted-foreground">
          This run produced no source — generation did not complete.
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      title="generated source"
      action={
        <div className="flex shrink-0 items-center gap-2">
          {diff && active === "diff" ? (
            <span className="font-mono text-[11px] text-muted-foreground">
              <span className="text-emerald-600 dark:text-emerald-400">+{diff.stats.added}</span>{" "}
              <span className="text-brand">−{diff.stats.removed}</span>
            </span>
          ) : null}
          <div className="flex overflow-hidden rounded-md border">
            <button
              type="button"
              onClick={() => setView("source")}
              className={cn(
                "px-2 py-1 font-mono text-[11px] transition-colors",
                active === "source" ? "bg-foreground/10" : "hover:bg-foreground/5",
              )}
            >
              source
            </button>
            <button
              type="button"
              onClick={() => setView("diff")}
              disabled={!canDiff}
              title={canDiff ? undefined : "No previous run to compare against"}
              className={cn(
                "border-l px-2 py-1 font-mono text-[11px] transition-colors",
                active === "diff" ? "bg-foreground/10" : "hover:bg-foreground/5",
                !canDiff && "cursor-not-allowed opacity-40",
              )}
            >
              diff
            </button>
          </div>
        </div>
      }
    >
      {active === "diff" && diff ? (
        <>
          <p className="mb-2 text-xs text-muted-foreground">
            Compared against run{" "}
            <span className="font-mono">{previousRunId ?? "previous"}</span>. Same prompt, different
            output — this is what non-determinism looks like.
          </p>
          {diff.stats.truncated ? (
            <p className="mb-2 text-xs text-brand">
              Sources were too large to align line by line; showing them in full instead.
            </p>
          ) : null}
          <div className="min-w-0 overflow-x-auto rounded-lg border bg-background">
            <pre className="w-max min-w-full font-mono text-xs leading-relaxed">
              {diff.lines.map((line, index) => (
                <div
                  key={index}
                  className={cn(
                    "flex px-3",
                    line.kind === "add" && "bg-emerald-500/10",
                    line.kind === "del" && "bg-brand/10",
                  )}
                >
                  <span className="w-10 shrink-0 pr-2 text-right text-muted-foreground/60 tabular-nums select-none">
                    {line.newNumber ?? line.oldNumber ?? ""}
                  </span>
                  <span
                    className={cn(
                      "w-4 shrink-0 select-none",
                      line.kind === "add" && "text-emerald-600 dark:text-emerald-400",
                      line.kind === "del" && "text-brand",
                      line.kind === "same" && "text-muted-foreground/40",
                    )}
                  >
                    {line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}
                  </span>
                  <span className="whitespace-pre">{line.text || " "}</span>
                </div>
              ))}
            </pre>
          </div>
        </>
      ) : (
        <>
          {!canDiff ? (
            <p className="mb-2 text-xs text-muted-foreground">
              First run of this prompt — run it again to diff the two outputs.
            </p>
          ) : null}
          <CodeBlock>{source}</CodeBlock>
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

function PromptPanel({ span }: { span: GenerationSpan }) {
  const [open, setOpen] = useState(false);
  return (
    <Panel
      title="prompt"
      action={
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="shrink-0 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors hover:bg-foreground/5"
        >
          {open ? "hide" : "show"}
        </button>
      }
    >
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="prompt tokens" value={formatCount(span.usage.promptTokens)} />
        <Field label="completion tokens" value={formatCount(span.usage.completionTokens)} />
        <Field label="total tokens" value={formatCount(span.usage.totalTokens)} />
        <Field label="prompt chars" value={span.prompt.characters.toLocaleString()} />
      </dl>
      {open ? (
        <div className="mt-3 min-w-0 space-y-2">
          {span.prompt.messages.map((message, index) => (
            <div key={index} className="min-w-0">
              <p className="mb-1 text-[11px] tracking-wide text-muted-foreground uppercase">
                {message.role}
              </p>
              <CodeBlock className="whitespace-pre-wrap">{message.content}</CodeBlock>
            </div>
          ))}
          {span.rawCompletion !== undefined && span.rawCompletion !== span.source ? (
            <div className="min-w-0">
              <p className="mb-1 text-[11px] tracking-wide text-muted-foreground uppercase">
                raw completion (before fence extraction)
              </p>
              <CodeBlock className="whitespace-pre-wrap">{span.rawCompletion}</CodeBlock>
            </div>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Viewer
// ---------------------------------------------------------------------------

export interface TraceViewerProps {
  trace: RunTrace;
  /**
   * The run to diff the generated source against. Normally the previous run of
   * the same request; pass `null` for the first run.
   */
  previousTrace?: RunTrace | null;
  className?: string;
}

/** Failed spans start expanded — nobody should have to click to find the cause. */
function failedSpanIds(trace: RunTrace): ReadonlySet<string> {
  return new Set(trace.spans.filter((span) => span.ok === false).map((span) => span.id));
}

export function TraceViewer({ trace, previousTrace, className }: TraceViewerProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => failedSpanIds(trace));
  // Reset the expansion set when a different run is shown. A `useState`
  // initializer runs once, so without this a host that swaps traces into the
  // same mounted viewer would carry the previous run's open rows — and, worse,
  // would not auto-open the new run's failures.
  const [shownRunId, setShownRunId] = useState(trace.runId);
  if (shownRunId !== trace.runId) {
    setShownRunId(trace.runId);
    setExpanded(failedSpanIds(trace));
  }

  const generation = trace.spans.find(isGenerationSpan);
  const source = traceSource(trace);
  const previousSource = traceSource(previousTrace);
  const traceDuration =
    trace.durationMs ??
    Math.max(
      1,
      ...trace.spans.map((span) => (span.endedAt ?? span.startedAt) - trace.startedAt),
    );

  const failures = trace.spans.filter((span) => span.ok === false && span.error);

  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className={cn("w-full min-w-0 space-y-4", className)}>
      {/* Header ---------------------------------------------------------- */}
      <div className="min-w-0 rounded-xl border bg-card p-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-mono text-[11px]",
                  trace.status === "error"
                    ? "bg-brand/10 text-brand"
                    : trace.status === "running"
                      ? "bg-foreground/10 text-muted-foreground"
                      : "bg-foreground/5 text-muted-foreground",
                )}
              >
                {trace.status}
              </span>
              <span className="font-mono text-xs text-muted-foreground">{trace.runId}</span>
              <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                <Clock className="size-3" aria-hidden />
                {formatMs(trace.durationMs)}
              </span>
            </div>
            <p className="mt-2 min-w-0 text-sm break-words">{trace.request}</p>
          </div>
          <CopyTraceButton trace={trace} />
        </div>
      </div>

      {/* Failures, first-class ------------------------------------------- */}
      {failures.length > 0 ? (
        <Panel title={`${failures.length} failure${failures.length > 1 ? "s" : ""}`}>
          <div className="min-w-0 space-y-2">
            {failures.map((span) => (
              <div key={span.id} className="min-w-0">
                <p className="mb-1 font-mono text-[11px] text-muted-foreground">
                  {KIND_LABEL[span.kind]} · {span.label}
                </p>
                <div className="min-w-0 space-y-2">
                  <ErrorCallout
                    code={span.error!.code}
                    message={span.error!.message}
                    {...(span.error!.status !== undefined ? { status: span.error!.status } : {})}
                  />
                  {/* A compile failure's summary line is useless on its own —
                      surface the diagnostic itself, not just "build failed". */}
                  {isCompileSpan(span)
                    ? span.diagnostics.map((diagnostic, index) => (
                        <DiagnosticCallout key={`${diagnostic.text}-${index}`} diagnostic={diagnostic} />
                      ))
                    : null}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {/* Timeline --------------------------------------------------------- */}
      <Panel
        title="timeline"
        className="[&>div]:p-0"
        action={
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
            {trace.spans.length} span{trace.spans.length === 1 ? "" : "s"}
          </span>
        }
      >
        {trace.spans.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No spans recorded.</p>
        ) : (
          <ul className="min-w-0">
            {trace.spans.map((span) => (
              <SpanRow
                key={span.id}
                span={span}
                traceStart={trace.startedAt}
                traceDuration={traceDuration}
                expanded={expanded.has(span.id)}
                onToggle={() => toggle(span.id)}
              />
            ))}
          </ul>
        )}
      </Panel>

      {/* Source + diff ---------------------------------------------------- */}
      <SourcePanel
        source={source}
        previousSource={previousSource}
        previousRunId={previousTrace?.runId ?? trace.previousRunId}
      />

      {/* Prompt ----------------------------------------------------------- */}
      {generation ? <PromptPanel span={generation} /> : null}

      {/* Logs ------------------------------------------------------------- */}
      {trace.logs.length > 0 ? (
        <Panel title="console">
          <div className="min-w-0 overflow-x-auto">
            <ul className="w-max min-w-full space-y-1">
              {trace.logs.map((log, index) => (
                <li key={index} className="font-mono text-xs whitespace-pre">
                  <span className={cn("mr-2 uppercase", LOG_TONE[log.level])}>{log.level}</span>
                  <span>{log.message}</span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      ) : null}

      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <FileCode2 className="size-3 shrink-0" aria-hidden />
        Generated source is shown as text and only ever executed inside the sandboxed compiler.
      </p>
    </div>
  );
}

export default TraceViewer;
