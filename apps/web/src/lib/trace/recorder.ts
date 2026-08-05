/**
 * TraceRecorder — accumulates a {@link RunTrace} as a run happens.
 *
 * Two ways in:
 *
 *   - EXPLICIT SPANS (`beginGeneration` / `beginCompile` / `beginRender`) for
 *     the phases the runtime can't see, because they happen before the widget
 *     exists or after it is handed to React.
 *   - EVENT INGEST (`ingest`) for everything the runtime *does* emit. Feed it
 *     the same `RuntimeEvent` stream the product's execution views consume and
 *     the call spans, retries, and console logs fold in for free.
 *
 * The recorder is deliberately push-only and synchronous. It never fetches,
 * never touches storage, and never sees a credential — see redact.ts for why
 * that matters and what happens if a future edit breaks the invariant.
 */

import { previewValue, redactArgs, scrubSecrets } from "./redact";
import {
  TRACE_VERSION,
  type CallSpan,
  type CompileDiagnostic,
  type CompileSpan,
  type CredentialMode,
  type GenerationSpan,
  type LogLevel,
  type PromptMessage,
  type RenderSpan,
  type RunStatus,
  type RunTrace,
  type SpanBase,
  type TraceError,
  type TracePrompt,
  type TraceSpan,
} from "./types";

/**
 * Structural copy of `RuntimeEvent` from `@utdk/remote` / `packages/runtime`.
 *
 * Declared locally rather than imported: this site does not depend on the
 * runtime package, and the demo must keep working in a build that has no
 * gateway at all. Keep the variants byte-compatible with the upstream union —
 * `ingest` is meant to accept a real `RuntimeEvent` with no adapter.
 */
export type RuntimeEventLike =
  | {
      type: "call:start";
      callId: string;
      provider: string;
      operation: string;
      args: Record<string, unknown>;
      ts: number;
    }
  | {
      type: "call:retry";
      callId: string;
      provider: string;
      operation: string;
      attempt: number;
      delayMs: number;
      reason: string;
      ts: number;
    }
  | {
      type: "call:end";
      callId: string;
      provider: string;
      operation: string;
      ok: boolean;
      durationMs: number;
      result?: unknown;
      error?: string;
      ts: number;
    }
  | { type: "log"; level: LogLevel; message: string; ts: number }
  | { type: "script:start"; ts: number }
  | {
      type: "script:end";
      ok: boolean;
      durationMs: number;
      result?: unknown;
      error?: string;
      ts: number;
    };

// ---------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------

let sequence = 0;

function nextId(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${sequence.toString(36)}`;
}

/** A stable, human-quotable run id. */
export function newRunId(): string {
  return nextId("run");
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Any error carrying an HTTP-ish status, matching the runtime's TransportError. */
interface StatusCarrying {
  status?: number;
  code?: string;
}

/**
 * Normalise a thrown value into a serialisable {@link TraceError}, scrubbing
 * anything credential-shaped out of the message on the way through.
 */
export function toTraceError(error: unknown, literals: readonly string[] = []): TraceError {
  if (error instanceof Error) {
    const carrier = error as Error & StatusCarrying;
    const status = typeof carrier.status === "number" ? carrier.status : undefined;
    const code =
      typeof carrier.code === "string" && carrier.code
        ? carrier.code
        : status !== undefined
          ? `http_${status}`
          : error.name === "AbortError"
            ? "aborted"
            : "error";
    return {
      code,
      message: scrubSecrets(error.message || error.name, literals),
      ...(status !== undefined ? { status } : {}),
    };
  }
  return { code: "error", message: scrubSecrets(String(error), literals) };
}

// ---------------------------------------------------------------------------
// Span handles
// ---------------------------------------------------------------------------

/**
 * A span that is open. `end` closes it; every field but the identity ones can
 * still be filled in at close time, because most of a generation span's
 * content (tokens, stop reason, the source itself) only exists at the end.
 */
export interface SpanHandle<S extends TraceSpan> {
  readonly id: string;
  /** Mutate the open span in place (e.g. attach a diagnostic as it arrives). */
  update(patch: Partial<Omit<S, "id" | "kind" | "startedAt">>): void;
  /** Close the span successfully. */
  end(patch?: Partial<Omit<S, "id" | "kind" | "startedAt">>): S;
  /** Close the span as failed. */
  fail(error: unknown, patch?: Partial<Omit<S, "id" | "kind" | "startedAt">>): S;
}

export interface GenerationSpanInit {
  credentialMode: Exclude<CredentialMode, "unavailable">;
  provider: string;
  model: string;
  messages: PromptMessage[];
  temperature?: number;
  seed?: number;
  maxTokens?: number;
  label?: string;
}

export interface CompileSpanInit {
  compiler: string;
  inputBytes: number;
  label?: string;
}

export interface RenderSpanInit {
  target?: string;
  label?: string;
}

/** Build the prompt record, scrubbing each message and counting characters. */
export function toTracePrompt(messages: PromptMessage[]): TracePrompt {
  const scrubbed = messages.map((message) => ({
    role: message.role,
    content: scrubSecrets(message.content),
  }));
  return {
    messages: scrubbed,
    characters: scrubbed.reduce((total, message) => total + message.content.length, 0),
  };
}

// ---------------------------------------------------------------------------
// Recorder
// ---------------------------------------------------------------------------

export interface TraceRecorderOptions {
  /** The visitor's request, verbatim. */
  request: string;
  runId?: string;
  /** Run to diff this one against — normally the previous run of `request`. */
  previousRunId?: string;
  meta?: Record<string, string>;
  /** Injectable clock, so tests get deterministic durations. */
  now?: () => number;
  /**
   * Literal secrets to scrub from every string this recorder stores. The
   * generation client passes the BYOK key here so that even a provider error
   * echoing the key back cannot land in the trace.
   */
  secretLiterals?: readonly string[];
  /** Fired after every mutation, so a React host can re-render live. */
  onChange?: (trace: RunTrace) => void;
}

export class TraceRecorder {
  readonly runId: string;

  private readonly request: string;
  private readonly previousRunId?: string;
  private readonly meta?: Record<string, string>;
  private readonly now: () => number;
  private readonly secrets: readonly string[];
  private readonly onChange?: (trace: RunTrace) => void;

  private readonly spans: TraceSpan[] = [];
  private readonly logs: RunTrace["logs"] = [];
  /** Open call spans keyed by the runtime's callId. */
  private readonly openCalls = new Map<string, CallSpan>();

  private readonly startedAt: number;
  private endedAt?: number;
  private status: RunStatus = "running";

  constructor(options: TraceRecorderOptions) {
    this.runId = options.runId ?? newRunId();
    this.request = options.request;
    this.previousRunId = options.previousRunId;
    this.meta = options.meta;
    this.now = options.now ?? (() => Date.now());
    this.secrets = options.secretLiterals ?? [];
    this.onChange = options.onChange;
    this.startedAt = this.now();
  }

  // -- explicit spans -------------------------------------------------------

  beginGeneration(init: GenerationSpanInit): SpanHandle<GenerationSpan> {
    const span: GenerationSpan = {
      id: nextId("gen"),
      kind: "generation",
      label: init.label ?? `${init.provider} · ${init.model}`,
      startedAt: this.now(),
      credentialMode: init.credentialMode,
      provider: init.provider,
      model: init.model,
      prompt: toTracePrompt(init.messages),
      usage: {},
      ...(init.temperature !== undefined ? { temperature: init.temperature } : {}),
      ...(init.seed !== undefined ? { seed: init.seed } : {}),
      ...(init.maxTokens !== undefined ? { maxTokens: init.maxTokens } : {}),
    };
    return this.open(span);
  }

  beginCompile(init: CompileSpanInit): SpanHandle<CompileSpan> {
    const span: CompileSpan = {
      id: nextId("compile"),
      kind: "compile",
      label: init.label ?? init.compiler,
      startedAt: this.now(),
      compiler: init.compiler,
      inputBytes: init.inputBytes,
      diagnostics: [],
    };
    return this.open(span);
  }

  beginRender(init: RenderSpanInit = {}): SpanHandle<RenderSpan> {
    const span: RenderSpan = {
      id: nextId("render"),
      kind: "render",
      label: init.label ?? "mount",
      startedAt: this.now(),
      ...(init.target !== undefined ? { target: init.target } : {}),
    };
    return this.open(span);
  }

  /** Record a console line, matching `RuntimeEvent`'s `log` variant. */
  log(level: LogLevel, message: string, ts = this.now()): void {
    this.logs.push({ level, message: scrubSecrets(message, this.secrets), ts });
    this.emit();
  }

  // -- runtime event ingest -------------------------------------------------

  /**
   * Fold one `RuntimeEvent` into the trace. Safe to wire straight into
   * `instrument(transport, (event) => recorder.ingest(event))`.
   */
  ingest(event: RuntimeEventLike): void {
    switch (event.type) {
      case "call:start": {
        const span: CallSpan = {
          id: nextId("call"),
          kind: "call",
          label: `${event.provider}.${event.operation}`,
          startedAt: event.ts,
          callId: event.callId,
          namespace: event.provider,
          operation: event.operation,
          args: redactArgs(event.args, this.secrets),
          retries: [],
        };
        this.spans.push(span);
        this.openCalls.set(event.callId, span);
        this.emit();
        return;
      }

      case "call:retry": {
        const span = this.openCalls.get(event.callId);
        if (!span) return;
        span.retries.push({
          attempt: event.attempt,
          delayMs: event.delayMs,
          reason: scrubSecrets(event.reason, this.secrets),
        });
        this.emit();
        return;
      }

      case "call:end": {
        const span = this.openCalls.get(event.callId);
        if (!span) return;
        this.openCalls.delete(event.callId);
        span.endedAt = event.ts;
        span.durationMs = event.durationMs;
        span.ok = event.ok;
        if (event.result !== undefined) {
          span.resultPreview = previewValue(event.result);
        }
        if (!event.ok) {
          span.error = toTraceError(event.error ?? "call failed", this.secrets);
          if (span.error.status !== undefined) span.status = span.error.status;
        }
        this.emit();
        return;
      }

      case "log":
        this.log(event.level, event.message, event.ts);
        return;

      case "script:start":
        return;

      case "script:end":
        if (!event.ok && event.error) {
          this.log("error", event.error, event.ts);
        }
        return;

      default:
        return;
    }
  }

  /**
   * Attach an HTTP status to an in-flight call span. The runtime's event union
   * has no place for it, but the gateway's response does, and the brief wants
   * it on the span.
   */
  setCallStatus(callId: string, status: number): void {
    const span = this.openCalls.get(callId);
    if (!span) return;
    span.status = status;
    this.emit();
  }

  // -- completion -----------------------------------------------------------

  /** Close the run. Any span still open is marked as abandoned. */
  finish(status: RunStatus = "ok"): RunTrace {
    for (const span of this.spans) {
      if (span.endedAt === undefined) {
        span.endedAt = this.now();
        span.durationMs = span.endedAt - span.startedAt;
        span.ok = false;
        span.error ??= { code: "incomplete", message: "Span never completed." };
      }
    }
    this.openCalls.clear();
    this.endedAt = this.now();
    this.status = status;
    const trace = this.snapshot();
    this.onChange?.(trace);
    return trace;
  }

  /** A serialisable copy of the trace as it stands right now. */
  snapshot(): RunTrace {
    const spans = [...this.spans].sort((a, b) => a.startedAt - b.startedAt);
    return {
      version: TRACE_VERSION,
      runId: this.runId,
      request: this.request,
      status: this.status,
      startedAt: this.startedAt,
      ...(this.endedAt !== undefined
        ? { endedAt: this.endedAt, durationMs: this.endedAt - this.startedAt }
        : {}),
      spans,
      logs: [...this.logs].sort((a, b) => a.ts - b.ts),
      ...(this.previousRunId !== undefined ? { previousRunId: this.previousRunId } : {}),
      ...(this.meta !== undefined ? { meta: this.meta } : {}),
    };
  }

  // -- internals ------------------------------------------------------------

  private open<S extends TraceSpan>(span: S): SpanHandle<S> {
    this.spans.push(span);
    this.emit();

    const close = (
      ok: boolean,
      patch?: Partial<Omit<S, "id" | "kind" | "startedAt">>,
      error?: unknown,
    ): S => {
      Object.assign(span, this.sanitisePatch(patch));
      const base = span as SpanBase;
      base.endedAt = this.now();
      base.durationMs = base.endedAt - base.startedAt;
      base.ok = ok;
      if (!ok) base.error = toTraceError(error, this.secrets);
      this.emit();
      return span;
    };

    return {
      id: span.id,
      update: (patch) => {
        Object.assign(span, this.sanitisePatch(patch));
        this.emit();
      },
      end: (patch) => close(true, patch),
      fail: (error, patch) => close(false, patch, error),
    };
  }

  /**
   * Scrub every string that enters a span through `update`/`end`. This is what
   * makes "the trace cannot contain a key" a property of the recorder rather
   * than of every call site that touches it.
   */
  private sanitisePatch<T extends object>(patch: T | undefined): T | undefined {
    if (!patch) return patch;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
      out[key] = typeof value === "string" ? scrubSecrets(value, this.secrets) : value;
    }
    return out as T;
  }

  private emit(): void {
    if (!this.onChange) return;
    this.onChange(this.snapshot());
  }
}

// ---------------------------------------------------------------------------
// Compile diagnostics
// ---------------------------------------------------------------------------

/** The subset of esbuild's `Message` the trace needs. Structural, not imported. */
export interface EsbuildMessageLike {
  text: string;
  location?: {
    file?: string;
    line?: number;
    column?: number;
    length?: number;
    lineText?: string;
  } | null;
}

/** Convert esbuild errors/warnings into {@link CompileDiagnostic}s. */
export function toCompileDiagnostics(
  messages: readonly EsbuildMessageLike[] | undefined,
  severity: CompileDiagnostic["severity"],
): CompileDiagnostic[] {
  if (!messages) return [];
  return messages.map((message) => ({
    severity,
    text: scrubSecrets(message.text),
    ...(message.location?.file ? { file: message.location.file } : {}),
    ...(message.location?.line !== undefined ? { line: message.location.line } : {}),
    ...(message.location?.column !== undefined ? { column: message.location.column } : {}),
    ...(message.location?.length !== undefined ? { length: message.location.length } : {}),
    ...(message.location?.lineText !== undefined
      ? { lineText: scrubSecrets(message.location.lineText) }
      : {}),
  }));
}

/**
 * Pull diagnostics off a thrown esbuild `BuildFailure`. esbuild throws rather
 * than returning on failure, and the useful detail is on `.errors`, not on
 * `.message` — which is why a naive `catch (e) { e.message }` loses the file,
 * line, and offending source line the viewer is required to show.
 */
export function diagnosticsFromError(error: unknown): CompileDiagnostic[] {
  const candidate = error as { errors?: EsbuildMessageLike[]; warnings?: EsbuildMessageLike[] };
  return [
    ...toCompileDiagnostics(candidate?.errors, "error"),
    ...toCompileDiagnostics(candidate?.warnings, "warning"),
  ];
}
