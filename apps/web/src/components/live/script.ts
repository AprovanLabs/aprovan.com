/**
 * Running a scenario's script.
 *
 * The body is evaluated through `AsyncFunction` with `tools` and `console`
 * bound as parameters rather than installed on `window`. Two reasons, in order
 * of how much they cost when ignored: patchwork's embedded mount installs its
 * own global `tools` root for as long as a widget is up, and two owners of one
 * global is a race; and a captured `console` is what lets the panel show a
 * script's own output instead of dumping it into the browser's.
 *
 * The shape — `toScriptBody` rewriting the default export to `__main__`, then
 * `main(scenario.scriptInput)` — is the one `live-scenarios/README.md` pins
 * down, and `toScriptBody` itself is imported from the manifest so there is one
 * definition of it rather than two that can drift.
 *
 * Worth being precise about what is *not* happening. Patchwork's own script
 * runner — `runScriptInSandbox`, which evaluates the body inside an
 * `<iframe sandbox="allow-scripts">` and speaks postMessage — *is* shipped as
 * of `@aprovan/patchwork@0.2.1`, which this app now depends on. The panel still
 * does not use it, for two reasons that are worth writing down so the question
 * is not reopened every quarter:
 *
 *   1. **It costs a compiler load.** `runScriptInSandbox` is exported from
 *      patchwork's single entry point, so importing it pulls in the
 *      esbuild-wasm JS host. Step 1 must be able to run with neither wasm
 *      payload in memory — that is the entire reason the panel's first paint is
 *      ~150 kB — so at minimum step 1 could never take that path, and a panel
 *      with two script runners is a panel with two ways to be broken.
 *   2. **The isolation buys nothing here.** The frame boundary exists to keep
 *      generated code away from a session and a credential. This page has
 *      neither: every call is anonymous, the sandbox is a data structure in the
 *      tab, and the scripts are four fixed strings in this repository. Moving
 *      them behind postMessage would mean a second dispatcher, a second span
 *      numbering scheme, and a new class of "the frame did not answer" failure,
 *      in exchange for isolating our own source from our own page.
 *
 * So the body is evaluated in the page, against a real `tools` proxy. The call
 * path is production's; the frame boundary is not there. That is a fact about
 * this page's threat model, and it should not be claimed otherwise.
 */
import type { ScenarioResult } from "@/live-scenarios/manifest";
import { toScriptBody } from "@/live-scenarios/manifest";
import { createToolsRoot, type Dispatch } from "./tools";

/** `new AsyncFunction(...)` — the constructor is not a global binding. */
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<unknown>;

export interface ScriptRun {
  result: ScenarioResult;
  /** Lines the script wrote with `console.log`. */
  logs: string[];
  ms: number;
}

export async function runScript(
  source: string,
  input: Record<string, unknown>,
  dispatch: Dispatch,
): Promise<ScriptRun> {
  const logs: string[] = [];
  const write = (...parts: unknown[]): void => {
    logs.push(parts.map(stringify).join(" "));
  };
  const capture = { log: write, info: write, warn: write, error: write };

  const factory = new AsyncFunction(
    "tools",
    "console",
    `${toScriptBody(source)}\nreturn __main__;`,
  );

  const started = performance.now();
  const main = (await factory(createToolsRoot(dispatch), capture)) as (
    args: Record<string, unknown>,
  ) => Promise<ScenarioResult | undefined>;
  const result = (await main(input)) ?? {};
  return { result, logs, ms: Math.round(performance.now() - started) };
}

function stringify(part: unknown): string {
  if (typeof part === "string") return part;
  try {
    return JSON.stringify(part);
  } catch {
    return String(part);
  }
}
