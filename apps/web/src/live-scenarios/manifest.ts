/**
 * The four scenarios the homepage Live panel steps through.
 *
 * They are ordered and *stateful*: one sandbox, one dataset, and each entry
 * mutates what the previous one produced. By scenario 4 the visitor is looking
 * at a widget rendering numbers that `awk` computed from a real GitHub
 * response. Nothing here is a fixture, and no entry carries sample data.
 *
 *   1 Call an API → /work/repos.json  (anonymous api.github.com, no wasm)
 *   2 Run bash    → /work/top.csv     (awk + sort inside the WASM shell)
 *   3 Write files → /work/notes/*.md  (a form inside the mounted widget)
 *   4 Read it back → —                (a widget reading all of the above)
 *
 * The titles are deliberately verb phrases in the visitor's terms rather than
 * pipeline nouns. "Fetch / Transform / Edit / Report" named the *stage*, which
 * only means something to someone who already knows the shape of the demo; a
 * first-time reader needs the four buttons to say what pressing them does.
 *
 * `scriptSource` and `widgetSource` are deliberately typed as `string`: they
 * are text this package's `tsc` never parses. The scripts are plain ES2022 and
 * are evaluated by the panel; the widgets are JSX compiled in the browser by
 * esbuild-wasm. See ./README.md for the exact contract both assume of the
 * panel — the tool methods they call, the result shape scripts return, how a
 * widget asks for a re-run, and the esbuild settings the widget sources need.
 */
import { EDIT_SCRIPT_SOURCE, EDIT_WIDGET_SOURCE } from "./edit.source";
import { FETCH_SCRIPT_SOURCE, FETCH_WIDGET_SOURCE } from "./fetch.source";
import { REPORT_SCRIPT_SOURCE, REPORT_WIDGET_SOURCE } from "./report.source";
import {
  TRANSFORM_SCRIPT_SOURCE,
  TRANSFORM_WIDGET_SOURCE,
} from "./transform.source";

/** Stable ids, in run order. The panel's tabs are keyed by these. */
export type ScenarioId = "fetch" | "transform" | "edit" | "report";

/**
 * A tool namespace reachable through the `tools` proxy.
 *
 * `github` is the registry dispatch table in `src/lib/registry.ts` — plain
 * anonymous `fetch`, no sandbox involved. `sandbox` and `vfs` are the bashkit
 * namespaces wired in the deleted `/demo` page's `runtime.ts`; the panel is
 * expected to carry that wiring over.
 */
export type ToolNamespace = "github" | "sandbox" | "vfs";

/** Which detail tab the panel opens when the visitor expands one. */
export type DetailTab = "script" | "component" | "files";

interface ScenarioBase {
  id: ScenarioId;
  /**
   * Selector label. A short verb phrase saying what the step *does* — two or
   * three words, because four of them share one row of a 32rem panel.
   */
  title: string;
  /** One sentence, shown under the tabs. No trailing period-plus-clause. */
  oneLiner: string;
  /**
   * The script the panel runs *and* displays, verbatim. Plain ES2022 — no JSX
   * and no TypeScript syntax — so it needs no compiler; see README.md § "How
   * the panel runs a script".
   */
  scriptSource: string;
  /** The widget's JSX source, compiled at mount time. */
  widgetSource: string;
  /**
   * Absolute sandbox paths this scenario leaves behind, for display. The tool
   * calls themselves use sandbox-*relative* paths (`repos.json`), because the
   * `@utdk/sandbox` contract rejects absolute ones — see README.md § "Paths".
   */
  produces: string[];
  /**
   * False only for scenario 1, and load-bearing: the panel must be able to run
   * it without booting the 6.1 MB bashkit interpreter, which is what keeps
   * first paint near 150 kB.
   */
  needsInterpreter: boolean;
  /**
   * False when the scenario's result can be shown without the 13.5 MB
   * esbuild-wasm compiler — i.e. the widget is a pure function of props and
   * makes no tool calls, so the panel may render `result.props` with its own
   * markup first and swap the compiled widget in once the compiler is warm.
   */
  needsCompiler: boolean;
  /** Namespaces the *script* calls. Drives which spans the rail should expect. */
  scriptTools: ToolNamespace[];
  /** Namespaces the *mounted widget* calls on its own. `[]` = renders from props. */
  widgetTools: ToolNamespace[];
}

/**
 * The script is the demonstration: the panel runs it, then mounts the widget
 * with the props the script returned. Spans on the rail are script-initiated.
 */
export interface ScriptScenario extends ScenarioBase {
  kind: "script";
  defaultDetailTab: "script";
  /**
   * The named argument object the script's `main({...})` is called with.
   * Scenario 1 takes a GitHub handle here, and the panel is expected to let the
   * visitor edit it the way the hero's runner already does.
   */
  scriptInput: Record<string, unknown>;
}

/**
 * The mounted widget is the demonstration; `scriptSource` only stages sandbox
 * state before the mount. Spans on the rail are widget-initiated and should be
 * marked as such.
 */
export interface WidgetScenario extends ScenarioBase {
  kind: "widget";
  defaultDetailTab: "component";
  /** Always empty — a widget-driven scenario's script takes no arguments. */
  scriptInput: Record<string, never>;
}

export type LiveScenario = ScriptScenario | WidgetScenario;

export const LIVE_SCENARIOS: readonly LiveScenario[] = [
  {
    id: "fetch",
    kind: "script",
    title: "Call an API",
    oneLiner:
      "A real, anonymous request to api.github.com made from this tab — no token, no server, no WebAssembly.",
    scriptSource: FETCH_SCRIPT_SOURCE,
    widgetSource: FETCH_WIDGET_SOURCE,
    produces: ["/work/repos.json", "/work/repos/*.json"],
    needsInterpreter: false,
    needsCompiler: false,
    scriptTools: ["github"],
    widgetTools: [],
    defaultDetailTab: "script",
    scriptInput: { username: "octocat" },
  },
  {
    id: "transform",
    kind: "script",
    title: "Run bash",
    oneLiner:
      "awk and sort rank that JSON inside a real bash interpreter compiled to WebAssembly — the arithmetic is the shell's, not JavaScript's.",
    scriptSource: TRANSFORM_SCRIPT_SOURCE,
    widgetSource: TRANSFORM_WIDGET_SOURCE,
    produces: ["/work/top.csv", "/work/runs.csv"],
    needsInterpreter: true,
    needsCompiler: true,
    scriptTools: ["sandbox"],
    widgetTools: ["vfs"],
    defaultDetailTab: "script",
    scriptInput: {},
  },
  {
    id: "edit",
    kind: "widget",
    title: "Write files",
    oneLiner:
      "The component on screen writes a file into the sandbox and re-lists the directory — these calls come from the widget, not from a script.",
    scriptSource: EDIT_SCRIPT_SOURCE,
    widgetSource: EDIT_WIDGET_SOURCE,
    produces: ["/work/notes/*.md"],
    needsInterpreter: true,
    needsCompiler: true,
    scriptTools: ["sandbox", "vfs"],
    widgetTools: ["vfs"],
    defaultDetailTab: "component",
    scriptInput: {},
  },
  {
    id: "report",
    kind: "widget",
    title: "Read it back",
    oneLiner:
      "One component reads back every file the first three steps left in the sandbox and composes them into a report.",
    scriptSource: REPORT_SCRIPT_SOURCE,
    widgetSource: REPORT_WIDGET_SOURCE,
    produces: [],
    needsInterpreter: true,
    needsCompiler: true,
    scriptTools: ["vfs"],
    widgetTools: ["vfs"],
    defaultDetailTab: "component",
    scriptInput: {},
  },
];

/**
 * What a scenario script resolves to. Anything else it returns is ignored; a
 * script that throws is surfaced by mounting the widget with
 * `{ error: message }` (README.md § "Failures").
 */
export interface ScenarioResult {
  /** Props for this scenario's widget, merged over `{ tools }` by the panel. */
  props?: Record<string, unknown>;
  /**
   * Files the step declares. Keys are sandbox-relative paths, values are UTF-8
   * bodies. The panel materialises them as soon as the interpreter is up —
   * which is how scenario 1 can produce `/work/repos.json` without loading it.
   */
  files?: Record<string, string>;
  /** One honest sentence about what happened, shown beside the span rail. */
  note?: string;
}

/**
 * The GitHub handles the panel's loop cycles through, one per pass.
 *
 * The loop exists so a visitor watching for a minute sees the *dataset grow*
 * rather than the same four screens redrawn, and growth needs new input. It is
 * a fixed, curated list rather than anything random for one reason: GitHub's
 * anonymous budget is sixty requests an hour per IP, and two requests per
 * handle over a closed list is a number that can be stated. Six handles is
 * twelve requests — the whole network cost of leaving this tab open forever,
 * because every later pass is answered from the in-tab response cache in
 * `components/live/tools.ts` and marked `cached` on the rail.
 *
 * Every account here is long-lived and has public repositories. A handle that
 * 404s is not a crash — scenario 1 renders the failure like any other.
 */
export const LOOP_HANDLES: readonly string[] = [
  "octocat",
  "torvalds",
  "gaearon",
  "sindresorhus",
  "yyx990803",
  "antfu",
];

export function findScenario(id: string): LiveScenario | undefined {
  return LIVE_SCENARIOS.find((scenario) => scenario.id === id);
}

/**
 * Strip a script down to what an `AsyncFunction` body can hold: the panel
 * evaluates the source with `tools` and `console` in scope and then calls
 * `__main__`, so the module syntax has to go. One export and no imports needs
 * one regex — the same trick the deleted `/demo` page used.
 */
export function toScriptBody(source: string): string {
  return source.replace(
    /export\s+default\s+async\s+function\s+\w*/u,
    "async function __main__",
  );
}
