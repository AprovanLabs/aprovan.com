/**
 * The trace model for a live widget-generation run.
 *
 * WHY THIS SHAPE: the demo's whole claim is that a non-deterministic run is
 * still *explainable*. That only holds if the trace it emits is recognisably
 * the same telemetry the product emits, not a bespoke marketing artifact. So
 * the vocabulary here is lifted from the runtime's `RuntimeEvent` union
 * (`@utdk/remote` / `packages/runtime`): a tool call is a `call` span keyed by
 * `callId` with `namespace` + `operation`, retries carry `attempt`/`delayMs`/
 * `reason`, and console output is a `log` with the same level set. A trace is
 * just those events folded into spans, plus the three things the runtime never
 * sees because they happen upstream of it: generation, compilation, and mount.
 *
 * Everything here is JSON-serialisable by construction — `copy trace as JSON`
 * in the viewer is `JSON.stringify(trace)` with nothing stripped, which is only
 * safe because secrets never enter a span in the first place (see redact.ts).
 */

/** Bumped when a field's meaning changes, so stored traces stay readable. */
export const TRACE_VERSION = 1 as const;

/** Where the model credentials came from for this run. */
export type CredentialMode =
  /** Signed in: the gateway injects workspace credentials server-side. */
  | "gateway"
  /** Anonymous: the visitor's own key, held in sessionStorage, called direct. */
  | "byok"
  /** No credentials at all — generation is disabled. */
  | "unavailable";

export type SpanKind = "generation" | "compile" | "call" | "render";

/** A failure, flattened for serialisation. Never carries a credential. */
export interface TraceError {
  /** Short machine-ish tag: "http_401", "compile_failed", "aborted", … */
  code: string;
  /** Human-readable message, already scrubbed of anything secret-shaped. */
  message: string;
  /** HTTP status when the failure came from a request. */
  status?: number;
}

export interface SpanBase {
  /** Unique within the trace. */
  id: string;
  kind: SpanKind;
  /** Short human label for the timeline row. */
  label: string;
  /** Wall-clock epoch ms. Spans are ordered by this. */
  startedAt: number;
  /** Undefined while the span is still open. */
  endedAt?: number;
  durationMs?: number;
  ok?: boolean;
  error?: TraceError;
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

export interface PromptMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** The exact prompt sent, so a viewer can see what caused the output. */
export interface TracePrompt {
  messages: PromptMessage[];
  /** Characters across all messages — a cheap proxy when tokens are absent. */
  characters: number;
}

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface GenerationSpan extends SpanBase {
  kind: "generation";
  credentialMode: Exclude<CredentialMode, "unavailable">;
  /** Gateway namespace / provider alias: "openai", "anthropic", "gemini", … */
  provider: string;
  /** Model id as requested. */
  model: string;
  /** Model id as reported back by the provider, when it differs. */
  resolvedModel?: string;
  temperature?: number;
  seed?: number;
  maxTokens?: number;
  prompt: TracePrompt;
  usage: TokenUsage;
  /** `finish_reason` from the provider ("stop", "length", …). */
  stopReason?: string | null;
  /**
   * The model's completion, verbatim — fences, prose, and all. This is the
   * single most load-bearing field in the trace: two runs of one prompt differ
   * here, and the viewer diffs it.
   */
  rawCompletion?: string;
  /** `rawCompletion` with any markdown code fence unwrapped. What compiles. */
  source?: string;
}

// ---------------------------------------------------------------------------
// Compile
// ---------------------------------------------------------------------------

/** An esbuild diagnostic, flattened. Shape mirrors esbuild's `Message`. */
export interface CompileDiagnostic {
  severity: "error" | "warning";
  text: string;
  file?: string;
  /** 1-based. */
  line?: number;
  /** 0-based, as esbuild reports it. */
  column?: number;
  /** Length of the offending token, for the caret underline. */
  length?: number;
  /** The source line itself, so the diagnostic is readable without the file. */
  lineText?: string;
}

export interface CompileSpan extends SpanBase {
  kind: "compile";
  /** e.g. "esbuild-wasm@0.27.2" — which compiler produced the diagnostics. */
  compiler: string;
  inputBytes: number;
  outputBytes?: number;
  diagnostics: CompileDiagnostic[];
}

// ---------------------------------------------------------------------------
// Tool calls — the RuntimeEvent `call:*` family, folded into spans
// ---------------------------------------------------------------------------

export interface RetryRecord {
  /** 1-based attempt number that is about to be retried. */
  attempt: number;
  delayMs: number;
  reason: string;
}

export interface CallSpan extends SpanBase {
  kind: "call";
  /** Correlation id from the runtime — same value the gateway logs. */
  callId: string;
  /** Provider namespace, e.g. "github", "vfs", "bashkit". */
  namespace: string;
  /** Dot-path operation, e.g. "users.getByUsername". */
  operation: string;
  /** Call arguments, with sensitive-looking values redacted. */
  args: Record<string, unknown>;
  /** HTTP status when the transport is HTTP-backed. */
  status?: number;
  retries: RetryRecord[];
  /** Truncated preview of the return value — never the whole payload. */
  resultPreview?: string;
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

export interface RenderSpan extends SpanBase {
  kind: "render";
  /** Which surface mounted it, e.g. "iframe" or "inline". */
  target?: string;
}

export type TraceSpan = GenerationSpan | CompileSpan | CallSpan | RenderSpan;

// ---------------------------------------------------------------------------
// Logs + the run itself
// ---------------------------------------------------------------------------

/** Same level set as `RuntimeEvent`'s `log` variant. */
export type LogLevel = "log" | "info" | "warn" | "error" | "debug";

export interface TraceLog {
  level: LogLevel;
  message: string;
  ts: number;
}

export type RunStatus = "running" | "ok" | "error";

export interface RunTrace {
  version: typeof TRACE_VERSION;
  /** Stable for the life of the run; shown in the viewer and copied JSON. */
  runId: string;
  /** The visitor's request, verbatim. */
  request: string;
  status: RunStatus;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  /** Wall-clock ordered by `startedAt`. */
  spans: TraceSpan[];
  logs: TraceLog[];
  /**
   * The run this one should be diffed against — normally the previous run of
   * the same request. Set by the caller; the recorder only carries it.
   */
  previousRunId?: string;
  /** Free-form, non-secret run labels (e.g. `{ preset: "chart" }`). */
  meta?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Narrowing helpers — spans are a union and callers narrow constantly
// ---------------------------------------------------------------------------

export function isGenerationSpan(span: TraceSpan): span is GenerationSpan {
  return span.kind === "generation";
}

export function isCompileSpan(span: TraceSpan): span is CompileSpan {
  return span.kind === "compile";
}

export function isCallSpan(span: TraceSpan): span is CallSpan {
  return span.kind === "call";
}

export function isRenderSpan(span: TraceSpan): span is RenderSpan {
  return span.kind === "render";
}

/** The generated source a run produced, or undefined if it never generated. */
export function traceSource(trace: RunTrace | null | undefined): string | undefined {
  if (!trace) return undefined;
  for (const span of trace.spans) {
    if (isGenerationSpan(span) && span.source !== undefined) return span.source;
  }
  return undefined;
}
