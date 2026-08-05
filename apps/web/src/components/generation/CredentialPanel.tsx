/**
 * CredentialPanel — the visitor-facing half of the three credential paths.
 *
 * The copy here is load-bearing, not decoration. Asking an anonymous visitor
 * on a marketing page to paste a provider API key is a big ask, and the only
 * thing that makes it reasonable is being precise about what happens to it:
 * it is held for this tab only, it is sent to the provider and to nobody else,
 * Aprovan never receives it, and one click removes it. Every one of those
 * claims is enforced in `lib/generation/byokStore.ts` and `client.ts`; this
 * component's job is to state them where the visitor can read them *before*
 * typing.
 *
 * The signed-in path is presented as the better one because it is: the gateway
 * injects workspace credentials server-side, so there is no key in the browser
 * at all. That is also the product, which is the point of the demo.
 */

import { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { cn } from "@aprovan/ui";
import {
  byokProviders,
  forgetByokKey,
  isByokStorageAvailable,
  maskKey,
  readByokKey,
  requireProvider,
  saveByokKey,
  type ProviderId,
} from "@/lib/generation";
import type { GenerationCredentials } from "@/lib/generation";

export interface CredentialPanelProps {
  /** The resolved credential state, from `resolveCredentials`. */
  credentials: GenerationCredentials;
  provider: ProviderId;
  onProviderChange: (provider: ProviderId) => void;
  /**
   * Called after a key is saved or forgotten so the host can re-run
   * `resolveCredentials` and flip generation on or off.
   */
  onKeyChange?: (provider: ProviderId, hasKey: boolean) => void;
  /** Start the hosted sign-in flow. Omit to hide the sign-in affordance. */
  onSignIn?: () => void;
  className?: string;
}

export function CredentialPanel({
  credentials,
  provider,
  onProviderChange,
  onKeyChange,
  onSignIn,
  className,
}: CredentialPanelProps) {
  const spec = requireProvider(provider);
  const [draft, setDraft] = useState("");
  const [reveal, setReveal] = useState(false);
  const [stored, setStored] = useState<string | null>(null);
  const storageAvailable = isByokStorageAvailable();

  useEffect(() => {
    setStored(readByokKey(provider));
    setDraft("");
    setReveal(false);
  }, [provider]);

  function save() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    saveByokKey(provider, trimmed);
    setStored(trimmed);
    setDraft("");
    setReveal(false);
    onKeyChange?.(provider, true);
  }

  function forget() {
    forgetByokKey(provider);
    setStored(null);
    setDraft("");
    onKeyChange?.(provider, false);
  }

  // -- signed in: nothing to do -------------------------------------------
  if (credentials.mode === "gateway") {
    return (
      <div className={cn("min-w-0 rounded-xl border bg-card p-4", className)}>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-medium">Running through your workspace gateway</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Credentials are injected server-side and never enter the browser or the model's
              context. This is the same path the product uses.
            </p>
            <p className="mt-2 font-mono text-[11px] text-muted-foreground">
              {credentials.provider} · {credentials.model}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // -- anonymous: BYOK, or an honest explanation --------------------------
  return (
    <div className={cn("min-w-0 rounded-xl border bg-card", className)}>
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Generation credentials
        </h3>
        {onSignIn ? (
          <button
            type="button"
            onClick={onSignIn}
            className="shrink-0 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors hover:bg-foreground/5"
          >
            sign in instead
          </button>
        ) : null}
      </header>

      <div className="min-w-0 space-y-4 p-4">
        <p className="text-sm text-muted-foreground">
          There is no safe way to ship an API key on a public page, so this demo does not pretend to
          have one. Either sign in and run generation through the gateway, or use your own key
          below. The pre-written widgets work either way.
        </p>

        <div className="min-w-0">
          <label
            htmlFor="byok-provider"
            className="text-[11px] tracking-wide text-muted-foreground uppercase"
          >
            provider
          </label>
          <select
            id="byok-provider"
            value={provider}
            onChange={(event) => onProviderChange(event.target.value as ProviderId)}
            className="mt-1 block w-full min-w-0 rounded-md border bg-background px-2 py-1.5 font-mono text-xs"
          >
            {byokProviders().map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} — {option.defaultModel}
              </option>
            ))}
          </select>
        </div>

        {stored ? (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-3">
            <div className="flex min-w-0 items-center gap-2">
              <KeyRound className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 truncate font-mono text-xs">{maskKey(stored)}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">this tab only</span>
            </div>
            <button
              type="button"
              onClick={forget}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-brand/40 px-2 py-1 font-mono text-[11px] text-brand transition-colors hover:bg-brand/5"
            >
              <Trash2 className="size-3" aria-hidden />
              forget key
            </button>
          </div>
        ) : (
          <div className="min-w-0 space-y-2">
            <label
              htmlFor="byok-key"
              className="text-[11px] tracking-wide text-muted-foreground uppercase"
            >
              {spec.label} API key
            </label>
            <div className="flex min-w-0 gap-2">
              <div className="relative min-w-0 flex-1">
                <input
                  id="byok-key"
                  type={reveal ? "text" : "password"}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") save();
                  }}
                  placeholder={spec.keyHint}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full min-w-0 rounded-md border bg-background py-1.5 pr-8 pl-2 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setReveal((value) => !value)}
                  aria-label={reveal ? "Hide key" : "Show key"}
                  className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-muted-foreground"
                >
                  {reveal ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>
              <button
                type="button"
                onClick={save}
                disabled={!draft.trim()}
                className="shrink-0 rounded-md border px-3 py-1.5 font-mono text-[11px] transition-colors hover:bg-foreground/5 disabled:opacity-40"
              >
                use key
              </button>
            </div>
            {!storageAvailable ? (
              <p className="text-[11px] text-brand">
                This browser is blocking session storage, so the key will not persist past this
                page view.
              </p>
            ) : null}
          </div>
        )}

        <div className="flex min-w-0 items-start gap-2 rounded-lg border border-brand/30 bg-brand/5 p-3">
          <Lock className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden />
          <p className="min-w-0 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Your key stays in this browser.</span> It
            is kept in this tab's session storage — cleared when you close the tab, never written to
            disk — and is sent only to {spec.label}, direct from your browser. It is never sent to
            Aprovan, never written into the trace, and never included in an error report.{" "}
            <a
              href={spec.keyUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="underline underline-offset-2"
            >
              Get a {spec.label} key
            </a>
            .
          </p>
        </div>
      </div>
    </div>
  );
}

export default CredentialPanel;
