/**
 * Redaction — the last line of defence for the trace.
 *
 * The first line is architectural: a visitor's API key is read at the moment of
 * the request, put straight into a `Headers` object, and never handed to the
 * recorder. Nothing in `trace/` is ever *given* a key. This module exists
 * because "never" is a claim about code that will keep changing, and the trace
 * is the one artifact a visitor is invited to copy and paste in public.
 *
 * Two independent guards:
 *
 *   1. KEY-SHAPED LITERALS — `scrubSecrets` rewrites anything that looks like a
 *      credential (provider key prefixes, bearer headers, JWTs) out of free
 *      text, plus any literal value the caller knows is secret. Applied to
 *      every error message before it reaches a span.
 *   2. SENSITIVE FIELD NAMES — `redactArgs` walks a tool call's arguments and
 *      replaces values under key-ish names. Widgets are generated code; their
 *      call arguments are not trusted to be innocuous.
 */

export const REDACTED = "[redacted]";

/** Field names whose *value* is replaced wholesale, regardless of shape. */
const SENSITIVE_KEY = /(?:^|[_-])(?:api[_-]?key|apikey|key|secret|token|password|passwd|pwd|auth|authorization|credential|cookie|session|signature|private)(?:$|[_-])/i;

/**
 * Credential-shaped literals. Deliberately broad: a false positive costs a
 * viewer a few unreadable characters, a false negative costs someone their key.
 */
const SECRET_PATTERNS: RegExp[] = [
  // OpenAI / Anthropic / most OpenAI-compatible vendors: sk-…, sk-ant-…, sk-proj-…
  /\bsk-[A-Za-z0-9_-]{12,}/g,
  // Google AI Studio
  /\bAIza[A-Za-z0-9_-]{10,}/g,
  // GitHub
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g,
  // Anything presented as a bearer token
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi,
  // JWTs (Cognito access tokens on the gateway path)
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];

/** Escape a literal for embedding in a RegExp. */
function escapeLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * Remove credential-shaped substrings from free text.
 *
 * @param text - Any string bound for a trace, error, or analytics payload.
 * @param literals - Values the caller *knows* are secret (e.g. the BYOK key it
 *   just used). Short values are ignored so a one-character key can't turn the
 *   whole message into redaction markers.
 */
export function scrubSecrets(text: string, literals: readonly string[] = []): string {
  let out = text;
  for (const literal of literals) {
    if (typeof literal !== "string" || literal.length < 8) continue;
    out = out.replace(new RegExp(escapeLiteral(literal), "g"), REDACTED);
  }
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out;
}

/** True when a field name suggests its value is a credential. */
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

const MAX_STRING = 2_000;
const MAX_ARRAY = 50;
const MAX_DEPTH = 6;

/**
 * Deep-copy a value for storage in a span: sensitive fields blanked, long
 * strings truncated, cycles broken, non-JSON values stringified.
 */
export function redactValue(value: unknown, literals: readonly string[] = [], depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (depth > MAX_DEPTH) return "[depth limit]";

  switch (typeof value) {
    case "string": {
      const scrubbed = scrubSecrets(value, literals);
      return scrubbed.length > MAX_STRING
        ? `${scrubbed.slice(0, MAX_STRING)}… (${scrubbed.length} chars)`
        : scrubbed;
    }
    case "number":
      return Number.isFinite(value) ? value : String(value);
    case "boolean":
      return value;
    case "bigint":
      return value.toString();
    case "function":
      return "[function]";
    case "symbol":
      return "[symbol]";
    default:
      break;
  }

  if (Array.isArray(value)) {
    const head = value.slice(0, MAX_ARRAY).map((item) => redactValue(item, literals, depth + 1));
    if (value.length > MAX_ARRAY) head.push(`… ${value.length - MAX_ARRAY} more`);
    return head;
  }

  if (value instanceof Error) {
    return scrubSecrets(value.message, literals);
  }

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSensitiveKey(key) ? REDACTED : redactValue(item, literals, depth + 1);
  }
  return out;
}

/** Redact a tool call's argument object for a `call` span. */
export function redactArgs(
  args: Record<string, unknown> | undefined,
  literals: readonly string[] = [],
): Record<string, unknown> {
  if (!args) return {};
  const redacted = redactValue(args, literals);
  return redacted && typeof redacted === "object" && !Array.isArray(redacted)
    ? (redacted as Record<string, unknown>)
    : {};
}

/** A short, safe preview of a call result — never the whole payload. */
export function previewValue(value: unknown, limit = 400): string | undefined {
  if (value === undefined) return undefined;
  let text: string;
  try {
    text = typeof value === "string" ? value : JSON.stringify(redactValue(value));
  } catch {
    text = String(value);
  }
  if (text === undefined || text === null) return undefined;
  const scrubbed = scrubSecrets(text);
  return scrubbed.length > limit ? `${scrubbed.slice(0, limit)}…` : scrubbed;
}
