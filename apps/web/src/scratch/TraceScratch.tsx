/**
 * SCRATCH — development harness for the trace viewer. NOT part of the site.
 *
 * Reached only at `/trace-scratch.html` in `vite dev`. It is not referenced by
 * `App.tsx`, not linked from any nav, and not an input to `vite build` (which
 * builds `index.html` only), so it never ships. Delete it and nothing in the
 * demo changes.
 *
 * It exists so the three cases the viewer must get right — a clean run, a
 * compile failure, and a failing tool call — can be looked at side by side in
 * both themes and at 375px, without waiting on a live model.
 */

import { useState } from "react";
import { TraceViewer } from "@/components/trace/TraceViewer";
import { CredentialPanel } from "@/components/generation/CredentialPanel";
import {
  compileFailureTrace,
  previousRunTrace,
  successRunTrace,
  toolFailureTrace,
} from "@/lib/trace/fixtures";
import { resolveCredentials, type ProviderId } from "@/lib/generation";

const CASES = {
  success: { label: "success", trace: successRunTrace() },
  compile: { label: "compile failure", trace: compileFailureTrace() },
  tool: { label: "tool-call failure", trace: toolFailureTrace() },
} as const;

type CaseKey = keyof typeof CASES;

const PREVIOUS = previousRunTrace();

export function TraceScratch() {
  const [active, setActive] = useState<CaseKey>("success");
  const [dark, setDark] = useState(false);
  const [provider, setProvider] = useState<ProviderId>("anthropic");
  const [keyTick, setKeyTick] = useState(0);

  const credentials = resolveCredentials({ provider, gateway: null });
  void keyTick; // re-resolve credentials whenever the stored key changes

  return (
    <div className={dark ? "dark" : ""}>
      <div className="min-h-screen bg-background px-4 py-6 text-foreground">
        <div className="mx-auto min-w-0 max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-2 font-mono text-[11px] text-brand">SCRATCH — not shipped</span>
            {(Object.keys(CASES) as CaseKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActive(key)}
                className={`rounded-md border px-2 py-1 font-mono text-[11px] ${
                  active === key ? "bg-foreground/10" : ""
                }`}
              >
                {CASES[key].label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDark((value) => !value)}
              className="rounded-md border px-2 py-1 font-mono text-[11px]"
            >
              {dark ? "light" : "dark"}
            </button>
          </div>

          <CredentialPanel
            credentials={credentials}
            provider={provider}
            onProviderChange={setProvider}
            onKeyChange={() => setKeyTick((value) => value + 1)}
            onSignIn={() => window.alert("sign-in is wired by the demo page, not the scratch route")}
          />

          <TraceViewer trace={CASES[active].trace} previousTrace={PREVIOUS} />
        </div>
      </div>
    </div>
  );
}

export default TraceScratch;
