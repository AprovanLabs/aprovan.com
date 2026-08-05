/** Public surface of the run-trace model. */
export * from "./types";
export {
  TraceRecorder,
  diagnosticsFromError,
  newRunId,
  toCompileDiagnostics,
  toTraceError,
  toTracePrompt,
  type CompileSpanInit,
  type EsbuildMessageLike,
  type GenerationSpanInit,
  type RenderSpanInit,
  type RuntimeEventLike,
  type SpanHandle,
  type TraceRecorderOptions,
} from "./recorder";
export { REDACTED, previewValue, redactArgs, redactValue, scrubSecrets } from "./redact";
