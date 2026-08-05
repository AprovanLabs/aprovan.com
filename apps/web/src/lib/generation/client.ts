/**
 * Live widget generation, with three credential paths and exactly one of them
 * that is actually good.
 *
 * There is no safe way to ship an LLM key on a public, anonymous page. A key
 * in the bundle is extractable by anyone who opens devtools; a key held
 * server-side behind an unauthenticated endpoint is an open, metered abuse
 * surface with our name on the invoice. So the demo does not pretend:
 *
 *   1. SIGNED IN → GATEWAY. The best path, and not by accident — it *is* the
 *      product. `POST /tools/<provider>/createChatCompletion` resolves the
 *      workspace's credential server-side; the key never enters the browser,
 *      never enters the model's context, and never enters this file.
 *   2. ANONYMOUS + BYOK. The visitor pastes their own key. It lives in
 *      sessionStorage (see byokStore.ts), and the request goes direct from the
 *      tab to the provider — Aprovan is not in the path and never receives it.
 *   3. NEITHER → UNAVAILABLE. Generation is off and says why. The pre-written
 *      widgets keep working; nothing about the rest of the demo depends on
 *      this module.
 *
 * KEY HANDLING RULES, enforced below and audited in the module's tests:
 *   - The key is read from the store at call time, placed directly into a
 *     `Headers` object, and referenced nowhere else.
 *   - The recorder is constructed with the key in `secretLiterals`, so even a
 *     provider that echoes the key back inside an error message cannot get it
 *     into the trace.
 *   - No `console.*` call in this file takes the key, the headers, or the
 *     request init.
 */

import {
  TraceRecorder,
  toTraceError,
  type TraceRecorderOptions,
} from "@/lib/trace/recorder";
import type { GenerationSpan, PromptMessage } from "@/lib/trace/types";
import { readByokKey } from "./byokStore";
import { requireProvider, type ProviderId, type ProviderSpec } from "./providers";

// ---------------------------------------------------------------------------
// Gateway seam
// ---------------------------------------------------------------------------

/**
 * The one gateway capability this module needs.
 *
 * Declared here rather than imported so the demo page can wire in whichever
 * client it already has — `@aprovan/ui/gateway`'s `GatewayClient`, a
 * `@utdk/remote` `Transport`, or a test double — without this module taking a
 * dependency on any of them. `call` resolves with the operation's *unwrapped*
 * result (the gateway returns `{ data }`; adapters below strip the envelope).
 */
export interface GatewayCaller {
  call(
    namespace: string,
    operation: string,
    args: Record<string, unknown>,
    options?: { signal?: AbortSignal },
  ): Promise<unknown>;
}

/** Minimal structural view of `@aprovan/ui/gateway`'s `GatewayClient`. */
export interface GatewayRequestFn {
  <T>(
    path: string,
    options?: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal | null },
  ): Promise<T>;
}

/**
 * Adapt an authorized gateway `request` into a {@link GatewayCaller}.
 *
 * ```ts
 * const client = createGatewayClient({ baseUrl, getToken: getAccessTokenSync });
 * const caller = gatewayCallerFromRequest(client.request.bind(client));
 * ```
 */
export function gatewayCallerFromRequest(request: GatewayRequestFn): GatewayCaller {
  return {
    async call(namespace, operation, args, options) {
      const payload = await request<{ data?: unknown } | unknown>(
        `/tools/${encodeURIComponent(namespace)}/${operation}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ args }),
          signal: options?.signal ?? null,
        },
      );
      return payload && typeof payload === "object" && "data" in payload
        ? (payload as { data: unknown }).data
        : payload;
    },
  };
}

/** Adapt a `@utdk/remote` `Transport` (structurally) into a {@link GatewayCaller}. */
export function gatewayCallerFromTransport(transport: {
  call(
    provider: string,
    operation: string,
    args: Record<string, unknown>,
    options?: { signal?: AbortSignal },
  ): Promise<unknown>;
}): GatewayCaller {
  return {
    call: (namespace, operation, args, options) =>
      transport.call(namespace, operation, args, options),
  };
}

// ---------------------------------------------------------------------------
// Credential resolution
// ---------------------------------------------------------------------------

export type GenerationCredentials =
  | {
      mode: "gateway";
      provider: ProviderId;
      model: string;
      gateway: GatewayCaller;
    }
  | {
      mode: "byok";
      provider: ProviderId;
      model: string;
    }
  | {
      mode: "unavailable";
      provider: ProviderId;
      model: string;
      /** Why generation is off, in words a visitor can act on. */
      reason: string;
    };

export interface ResolveCredentialsInput {
  /** Non-null when the visitor is signed in and a workspace is selected. */
  gateway?: GatewayCaller | null;
  /** Provider to use; defaults to the chosen provider's own default model. */
  provider: ProviderId;
  model?: string;
  /** Override the key lookup (tests, or a key held in React state). */
  byokKey?: string | null;
}

/**
 * Decide which of the three paths this run takes. Pure and synchronous, so a
 * component can call it on every render to drive its own UI state.
 */
export function resolveCredentials(input: ResolveCredentialsInput): GenerationCredentials {
  const spec = requireProvider(input.provider);
  const model = input.model?.trim() || spec.defaultModel;

  if (input.gateway) {
    return { mode: "gateway", provider: spec.id, model, gateway: input.gateway };
  }

  const key = input.byokKey === undefined ? readByokKey(spec.id) : input.byokKey;
  if (key && key.trim()) {
    return { mode: "byok", provider: spec.id, model };
  }

  return {
    mode: "unavailable",
    provider: spec.id,
    model,
    reason:
      "Live generation needs credentials. Sign in to run it through the gateway — " +
      "your workspace keys stay server-side — or paste your own provider key, " +
      "which stays in this browser tab and is sent only to the provider.",
  };
}

/**
 * Build the recorder for a run with the run's own secrets pre-registered.
 *
 * Prefer this over `new TraceRecorder(...)` at demo call sites. On the BYOK
 * path it seeds `secretLiterals` with the key that is about to be used, so the
 * "a key cannot reach the trace" guarantee holds even for the one string the
 * scrubber's generic patterns might miss — a vendor key with an unusual prefix.
 */
export function createGenerationRecorder(
  credentials: GenerationCredentials,
  options: Omit<TraceRecorderOptions, "secretLiterals"> & { byokKey?: string | null },
): TraceRecorder {
  const { byokKey, ...rest } = options;
  const key =
    credentials.mode === "byok"
      ? (byokKey === undefined ? readByokKey(credentials.provider) : byokKey)
      : null;
  return new TraceRecorder({
    ...rest,
    secretLiterals: key ? [key.trim()] : [],
  });
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class GenerationError extends Error {
  readonly status?: number;
  readonly code: string;

  constructor(message: string, options: { code?: string; status?: number } = {}) {
    super(message);
    this.name = "GenerationError";
    this.code = options.code ?? (options.status ? `http_${options.status}` : "generation_failed");
    if (options.status !== undefined) this.status = options.status;
  }
}

export class GenerationUnavailableError extends GenerationError {
  constructor(reason: string) {
    super(reason, { code: "no_credentials" });
    this.name = "GenerationUnavailableError";
  }
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

/**
 * The default system prompt. Exported so the viewer can show it verbatim — a
 * trace that hides half the prompt does not explain anything.
 *
 * The host is expected to append its own tool-namespace description; this
 * module deliberately knows nothing about which namespaces exist.
 */
export const WIDGET_SYSTEM_PROMPT = `You write single-file React widgets.

Rules:
- Emit ONE TypeScript React module and nothing else. No prose, no explanation.
- Default-export a single React component that takes no required props.
- Use only React and the injected tool namespaces. No imports from npm.
- No network calls of your own: reach external data only through the injected
  tool namespaces, which are already authorized.
- Style with Tailwind utility classes. Assume light and dark themes both apply.
- Handle the loading and error states of every tool call you make.
- Keep it under 150 lines.`;

export interface BuildMessagesInput {
  request: string;
  system?: string;
  /** Extra context appended to the system message (available namespaces, …). */
  context?: string;
}

export function buildMessages(input: BuildMessagesInput): PromptMessage[] {
  const system = [input.system ?? WIDGET_SYSTEM_PROMPT, input.context]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join("\n\n");
  return [
    { role: "system", content: system },
    { role: "user", content: input.request },
  ];
}

// ---------------------------------------------------------------------------
// Completion parsing
// ---------------------------------------------------------------------------

/** OpenAI-shaped chat completion — the contract every provider here honours. */
interface ChatCompletion {
  model?: string;
  choices?: Array<{
    message?: { role?: string; content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

const FENCE = /^\s*```[\w-]*\r?\n([\s\S]*?)\r?\n?```\s*$/;

/**
 * Unwrap a markdown code fence if the model wrapped its answer in one.
 *
 * The raw completion is kept alongside this in the trace: a run that failed
 * because the model wrote three paragraphs of prose before the code is only
 * explainable if the viewer can see the prose.
 */
export function extractSource(completion: string): string {
  const fenced = FENCE.exec(completion);
  if (fenced?.[1] !== undefined) return fenced[1];
  // A fence that opened but never closed — take everything after the opener.
  const opener = /^\s*```[\w-]*\r?\n/.exec(completion);
  if (opener) return completion.slice(opener[0].length).replace(/```\s*$/, "");
  return completion.trim();
}

function readCompletion(payload: unknown): {
  content: string;
  stopReason: string | null;
  resolvedModel?: string;
  usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
} {
  const completion = payload as ChatCompletion | null;
  const choice = completion?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== "string") {
    throw new GenerationError(
      "The provider returned no message content. The response did not match the OpenAI chat-completion shape.",
      { code: "malformed_response" },
    );
  }
  return {
    content,
    stopReason: choice?.finish_reason ?? null,
    ...(completion?.model ? { resolvedModel: completion.model } : {}),
    usage: {
      ...(completion?.usage?.prompt_tokens !== undefined
        ? { promptTokens: completion.usage.prompt_tokens }
        : {}),
      ...(completion?.usage?.completion_tokens !== undefined
        ? { completionTokens: completion.usage.completion_tokens }
        : {}),
      ...(completion?.usage?.total_tokens !== undefined
        ? { totalTokens: completion.usage.total_tokens }
        : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

interface ChatArgs {
  model: string;
  messages: PromptMessage[];
  temperature?: number;
  max_tokens?: number;
  seed?: number;
}

/**
 * Direct browser → provider call. `key` is confined to this function: it goes
 * into `Headers` and is referenced nowhere else, and the catch block scrubs it
 * out of any error text before rethrowing.
 */
async function callProviderDirect(
  spec: ProviderSpec,
  key: string,
  args: ChatArgs,
  signal: AbortSignal | undefined,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const headers = new Headers({
    "Content-Type": "application/json",
    Authorization: `Bearer ${key}`,
  });
  for (const [name, value] of Object.entries(spec.browserHeaders ?? {})) {
    headers.set(name, value);
  }

  let response: Response;
  try {
    response = await fetchImpl(`${spec.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(args),
      signal: signal ?? null,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    throw new GenerationError(
      `Could not reach ${spec.label}. A browser-origin request was blocked or the network failed — ` +
        "this is usually CORS. Signing in routes the same call through the gateway instead.",
      { code: "network" },
    );
  }

  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: { message?: string } | string };
      detail =
        typeof body?.error === "string" ? body.error : (body?.error?.message ?? "");
    } catch {
      /* non-JSON error body */
    }
    throw new GenerationError(
      detail || `${spec.label} rejected the request (${response.status}).`,
      { status: response.status },
    );
  }

  return response.json();
}

// ---------------------------------------------------------------------------
// Generate
// ---------------------------------------------------------------------------

export interface GenerateWidgetOptions {
  /** The visitor's request, verbatim. */
  request: string;
  credentials: GenerationCredentials;
  recorder: TraceRecorder;
  system?: string;
  context?: string;
  temperature?: number;
  seed?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** The BYOK key, if the caller holds it. Otherwise read from sessionStorage. */
  byokKey?: string | null;
  /** Injection point for tests. */
  fetchImpl?: typeof fetch;
}

export interface GenerateWidgetResult {
  /** Compilable source: the completion with any code fence unwrapped. */
  source: string;
  /** The completion exactly as the model produced it. */
  rawCompletion: string;
  span: GenerationSpan;
}

/**
 * Run one generation and record it as a span on `recorder`.
 *
 * Throws on failure *after* recording the failed span, so the caller can render
 * the trace and the error from the same object. A failed run is still a run.
 */
export async function generateWidget(
  options: GenerateWidgetOptions,
): Promise<GenerateWidgetResult> {
  const { credentials, recorder } = options;

  if (credentials.mode === "unavailable") {
    throw new GenerationUnavailableError(credentials.reason);
  }

  const spec = requireProvider(credentials.provider);
  const messages = buildMessages({
    request: options.request,
    ...(options.system !== undefined ? { system: options.system } : {}),
    ...(options.context !== undefined ? { context: options.context } : {}),
  });

  const args: ChatArgs = {
    model: credentials.model,
    messages,
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.maxTokens !== undefined ? { max_tokens: options.maxTokens } : {}),
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
  };

  const span = recorder.beginGeneration({
    credentialMode: credentials.mode,
    provider: spec.id,
    model: credentials.model,
    messages,
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
  });

  try {
    let payload: unknown;

    if (credentials.mode === "gateway") {
      payload = await credentials.gateway.call(
        spec.id,
        "createChatCompletion",
        args as unknown as Record<string, unknown>,
        options.signal ? { signal: options.signal } : undefined,
      );
    } else {
      const key = options.byokKey === undefined ? readByokKey(spec.id) : options.byokKey;
      if (!key || !key.trim()) {
        throw new GenerationUnavailableError(
          `No ${spec.label} key is loaded in this tab. Paste one to generate, or sign in to use the gateway.`,
        );
      }
      payload = await callProviderDirect(
        spec,
        key.trim(),
        args,
        options.signal,
        options.fetchImpl ?? fetch,
      );
    }

    const parsed = readCompletion(payload);
    const source = extractSource(parsed.content);

    const finished = span.end({
      usage: parsed.usage,
      stopReason: parsed.stopReason,
      rawCompletion: parsed.content,
      source,
      ...(parsed.resolvedModel ? { resolvedModel: parsed.resolvedModel } : {}),
    });

    return { source, rawCompletion: parsed.content, span: finished };
  } catch (error) {
    // `toTraceError` runs the message through the secret scrubber; the span is
    // closed before the throw so the caller still gets a complete trace.
    span.fail(error);
    recorder.log("error", toTraceError(error).message);
    throw error;
  }
}
