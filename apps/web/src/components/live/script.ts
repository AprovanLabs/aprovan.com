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
 * runner (`runScriptInSandbox`, which evaluates the body inside an
 * `<iframe sandbox="allow-scripts">` and speaks postMessage) exists in the
 * package source but is not in the exports of the published 0.2.0 build — and
 * reaching it would cost a compiler load, which scenario 1 cannot afford. So
 * the body is evaluated in the page, against a real `tools` proxy. The call
 * path is production's; the frame boundary is not there. Nothing on this page
 * is worth isolating — there is no credential and no session — but it should
 * not be claimed either.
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
