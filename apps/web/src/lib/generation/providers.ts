/**
 * The chat providers the demo can generate widgets with.
 *
 * These ids are the gateway's LLM namespace aliases — a signed-in run calls
 * `POST /tools/<id>/createChatCompletion` and the gateway resolves the
 * workspace's credential for that provider server-side. The same ids are used
 * for the anonymous path, where the visitor's own key is sent straight to
 * `baseUrl`, because every one of these vendors speaks the OpenAI chat-
 * completions shape (that is the whole premise of the `llm` contract).
 *
 * Keep `id`, `baseUrl`, and `defaultModel` in step with the registry's
 * chat-provider list (`apps/registry/src/lib/llm-compat.ts`). If they drift,
 * the two credential paths silently disagree about which model ran.
 */

export type ProviderId = "openai" | "anthropic" | "gemini" | "synthetic.new";

export interface ProviderSpec {
  id: ProviderId;
  label: string;
  /** OpenAI-compatible API root used by the anonymous BYOK path. */
  baseUrl: string;
  defaultModel: string;
  /**
   * Extra request headers required to call this vendor *from a browser*.
   * Anthropic refuses browser-origin requests unless the caller explicitly
   * acknowledges that its key is now exposed to page scripts — which is the
   * honest description of BYOK, so we say so rather than proxying around it.
   */
  browserHeaders?: Record<string, string>;
  /**
   * Whether the vendor is known to send permissive CORS headers. `false` means
   * the BYOK path will fail with an opaque network error in most browsers, and
   * the UI should steer the visitor to a different provider or to signing in.
   */
  browserCors: boolean;
  /** Shown next to the key field so a visitor can sanity-check what to paste. */
  keyHint: string;
  /** Where to get a key. */
  keyUrl: string;
}

export const PROVIDERS: readonly ProviderSpec[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-5.1",
    browserCors: true,
    keyHint: "sk-…",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "anthropic",
    label: "Claude",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-opus-5",
    browserHeaders: { "anthropic-dangerous-direct-browser-access": "true" },
    browserCors: true,
    keyHint: "sk-ant-…",
    keyUrl: "https://platform.claude.com/settings/keys",
  },
  {
    id: "gemini",
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    browserCors: true,
    keyHint: "AIza…",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "synthetic.new",
    label: "Synthetic.new",
    baseUrl: "https://api.synthetic.new/openai/v1",
    defaultModel: "hf:zai-org/GLM-5.2",
    // Not verified to send Access-Control-Allow-Origin for browser callers;
    // offered through the gateway, kept out of the BYOK picker by default.
    browserCors: false,
    keyHint: "syn_…",
    keyUrl: "https://synthetic.new",
  },
] as const;

const BY_ID = new Map<string, ProviderSpec>(PROVIDERS.map((p) => [p.id, p]));

export function getProvider(id: string): ProviderSpec | undefined {
  return BY_ID.get(id);
}

export function requireProvider(id: string): ProviderSpec {
  const provider = BY_ID.get(id);
  if (!provider) throw new Error(`Unknown chat provider "${id}".`);
  return provider;
}

/** Providers that can realistically be called direct from a browser tab. */
export function byokProviders(): readonly ProviderSpec[] {
  return PROVIDERS.filter((provider) => provider.browserCors);
}

export const DEFAULT_PROVIDER_ID: ProviderId = "anthropic";
