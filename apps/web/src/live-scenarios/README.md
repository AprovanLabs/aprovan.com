# Live panel scenarios

Four ordered scenarios for the homepage Live panel — `manifest.ts` plus one
`*.source.ts` per step holding that step's script text and widget text.

Everything in this folder is **new files only**. Nothing here imports the panel,
`HomePage.tsx`, `@aprovan/patchwork` or `@aprovan/native`; the panel imports
`LIVE_SCENARIOS` and satisfies the contract below.

| # | id | title | kind | script does | widget does | writes |
|---|----|-------|------|-------------|-------------|--------|
| 1 | `fetch` | Call an API | script | anonymous `api.github.com` for a user + repos | bar chart from props | `/work/repos.json`, `/work/repos/<handle>.json` |
| 2 | `transform` | Run bash | script | `awk` + `sort` over `repos.json` in the WASM shell | table, with a re-read button | `/work/top.csv`, appends `/work/runs.csv` |
| 3 | `edit` | Write files | widget | `mkdir -p notes`, write this pass's note, list it | **form** that writes and re-lists | `/work/notes/*.md` |
| 4 | `report` | Read it back | widget | one manifest of `/work` | composed digest of steps 1–3 | — |

The `title` column is what the selector shows. They are verb phrases in the
visitor's terms, not pipeline nouns: "Fetch / Transform / Edit / Report" named
the *stage*, which only means something to a reader who already knows the shape
of the demo.

The mechanic is that all four share **one sandbox and one dataset**, and each
mutates what the previous one created. Step 4 renders numbers `awk` computed in
step 2 from a GitHub response step 1 fetched. There is no fixture anywhere in
this folder — no sample repo list, no canned CSV, no default note.

## The dataset grows

The panel loops, and every pass hands the scripts a different account from
`LOOP_HANDLES` (exported from `manifest.ts`) as `scriptInput.username`. Every
step is written so that a second pass **adds** rather than overwrites:

- step 1 declares `repos.json` (the current working file, overwritten) *and*
  `repos/<handle>.json` (an archive, one per account);
- step 2 writes `top.csv` (current) and **appends** one line to `runs.csv`;
- step 3's script writes `notes/<handle>.md` before handing over to the form,
  so the directory fills up even when nobody is typing;
- step 4 counts the archives and reads `runs.csv` back.

That is what makes sixty seconds of watching worth anything: the file view under
the span rail gets longer, not just different. **A new step must not overwrite
its own output on every pass** — if it produces one file, it should also leave
one per-handle trace.

GitHub is called at most once per handle. `components/live/tools.ts` caches
every `github.*` response for the life of the tab and the rail marks the repeats
`cached`, because the anonymous budget is sixty requests an hour and a carousel
that refetched would spend it in four minutes.

---

## How the four steps share one sandbox

The panel owns exactly one bashkit sandbox (`workdir: /work`) for the life of
the tab, created lazily. Scenario 1 must not trigger that creation.

- **Scenario 1 declares its files instead of writing them.** Its script returns
  `files: { "repos.json": …, "repos/<handle>.json": … }` rather than calling
  `tools.vfs.write`, because a
  write needs the 6.1 MB interpreter and scenario 1 is the one step that has to
  answer with neither wasm loaded. The panel materialises `result.files` into
  the sandbox **the first time the interpreter is up** — which in practice is
  when the visitor reaches scenario 2. If the visitor never gets there, nothing
  was needed and nothing was paid for.
- **Scenarios 2–4 write directly**, through `sandbox.exec` / `vfs.write`.
- **A step never re-runs its predecessors.** If `repos.json` is absent, step 2
  fails loudly (see *Failures*) rather than silently re-fetching. The panel is
  free to run 1→N on the visitor's behalf; the scenarios do not do it for it.

## Paths

The `@utdk/sandbox` contract (`sandboxRelativePath`) **rejects absolute paths**
for `readFile` / `writeFile` / `listFiles`. So:

- every `tools.*` call in this folder uses a **sandbox-relative** path —
  `repos.json`, `top.csv`, `notes/2026-08-06.md`;
- every path shown to the visitor is written **absolute** — `/work/repos.json` —
  because that is what the sandbox actually contains;
- `manifest.ts`'s `produces` is the absolute, display form.

If the panel changes the workdir away from `/work`, the display strings in the
widget sources need updating; the calls do not.

## `tools.*` — every method these sources call

`tools` is a Proxy tree. It reaches the scripts as an ambient binding and the
widgets **as a prop** (`props.tools`). Three namespaces:

```ts
// github — src/lib/registry.ts, anonymous fetch, no sandbox involved
tools.github.users.getByUsername({ username }): Promise<GithubUser>
tools.github.repos.listForUser({ username, per_page, sort }): Promise<GithubRepo[]>

// sandbox — the @utdk/sandbox driver surface, id bound by the host
tools.sandbox.exec({ command }): Promise<{
  exitCode: number; stdout: string; stderr: string; durationMs: number;
}>

// vfs — the adapter the deleted /demo page's runtime.ts already implements
tools.vfs.read({ path }): Promise<{ path; encoding; content: string; size; etag }>
tools.vfs.write({ path, content }): Promise<{ path; kind: "file"; size; etag }>
tools.vfs.list({ prefix, recursive }): Promise<{
  entries: { path: string; kind: "file" | "directory"; size?: number; etag?: string }[];
}>
```

These are the shapes `pages/demo/runtime.ts` returns today, deliberately — the
panel should be able to lift that file over unchanged. `vfs.list({ prefix: "" })`
means "the whole workdir".

`manifest.ts` records, per scenario, which namespaces the **script** calls
(`scriptTools`) and which the **widget** calls on its own (`widgetTools`), so
the span rail can label a widget-initiated call differently from a
script-initiated one.

**Errors:** every `tools.*` call must reject with something carrying `.message`
(a real `Error`, or anything `String()`-coercible). Sources render
`err.message || String(err)`; nothing is swallowed.

## How the panel runs a script

Script sources are **plain ES2022** — no JSX, no TypeScript syntax, no imports.
That is a hard constraint, not a style: it is what lets scenario 1 run before
esbuild-wasm exists. Evaluate them without a compiler:

```ts
import { LIVE_SCENARIOS, toScriptBody, type ScenarioResult } from "@/live-scenarios/manifest";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const factory = new AsyncFunction("tools", "console", `${toScriptBody(src)}\nreturn __main__;`);
const main = await factory(tools, { log });
const result: ScenarioResult = await main(scenario.scriptInput);
```

`toScriptBody` rewrites `export default async function …` to
`async function __main__` — one export, no imports, one regex.

`@aprovan/patchwork@0.2.1` does now ship `runScriptInSandbox`, and the panel
deliberately does not use it. The reasoning is in the header of
`components/live/script.ts`; the short version is that it is exported from
patchwork's single entry point, so reaching it costs a compiler load that step 1
cannot afford, and this page has no credential and no session for a frame
boundary to protect.

`scriptInput` is the manifest's *default* argument object. The panel merges the
current pass's handle over it (`{ ...scenario.scriptInput, username }`) and
passes the result to every step, not just step 1 — steps 2 and 3 use it to name
what they leave behind. A step that does not destructure `username` is
unaffected.

### What a script returns

```ts
interface ScenarioResult {
  props?: Record<string, unknown>;   // widget props for this scenario
  files?: Record<string, string>;    // sandbox-relative path -> UTF-8 body
  note?: string;                     // one sentence, shown beside the span rail
}
```

The panel mounts the scenario's widget with `{ tools, ...result.props }`. It
must inject `tools` itself — no script returns it.

### Failures

**A script that throws is not a dead end.** The panel catches, and mounts the
scenario's widget with `{ tools, ...lastKnownProps, error: message }`. All four
widget sources accept `props.error` and render it as content — a bordered block
naming what failed and what that means for the later steps. Nothing renders a
plausible-looking result out of data that did not arrive.

The concrete degradation paths these sources are written for:

- **GitHub rate-limits (403, 60/hr anonymous).** Scenario 1's script rejects;
  its chart says GitHub did not answer and that `/work/repos.json` was not
  written. Scenarios 2–4 still run against whatever the sandbox already holds
  from an earlier click or an earlier visit — the sandbox outlives every
  scenario. If the sandbox is genuinely empty, step 2 throws "No
  `/work/repos.json` to rank yet — run step 1 first" and steps 3–4 say which
  step produces the file they are missing, per section.
- **The interpreter fails to load.** Scenario 1 is unaffected
  (`needsInterpreter: false`). Scenarios 2–4 surface the boot error through the
  same `props.error` path.
- **`tools` is missing.** Widgets 2–4 check for it and say so in place of
  calling through a hole.

## How a widget asks for a re-run

There is no callback prop and no message channel. A widget that wants fresh data
**calls the tools proxy again itself** — that is the whole point of scenarios 3
and 4 — and the panel observes the new spans on the rail:

- widget 2 has a *Re-read from the sandbox* button → `tools.vfs.read`;
- widget 3's form → `tools.vfs.write` then `tools.vfs.list`, and a *Re-list*
  button;
- widget 4 reads three files on mount and re-reads when `props.files` changes.

The one thing the panel owes them: **re-mount with fresh props when the
underlying manifest changes.** Widgets 2–4 re-seed from props via `useEffect`,
so a re-mount is not required — but a scenario advanced to and back should be
handed the latest `result.props`, not the ones from three clicks ago.

## Compile contract for the widget sources

These rules are stated in full here — this file is the single source of truth
for the widget compile contract.

- **`export default function Widget(props)` and no imports.** Bare specifiers
  have nothing to resolve against in a browser-side esbuild-wasm compile.
- **`React` is a bare global.** Each widget does
  `const { useState, useEffect, useCallback } = React;` inside the component
  body. Before evaluating the compiled module the panel must set
  `globalThis.React` to the app's own React, so hooks share one dispatcher.
  (`pages/demo/compiler.ts` already does this via `win["React"]`.)
- **`tools` is a prop, never a global.** Mount as
  `<Widget tools={toolsRoot} {...result.props} />`; through patchwork's
  `compiler.mount(built, { target, mode: "embedded", inputs })`, put `tools` in
  `inputs`.
- **Classic JSX transform, ESM out.** The exact settings — this is the one thing
  that silently breaks everything:

```ts
esbuild.transform(scenario.widgetSource, {
  loader: "jsx",
  jsx: "transform",
  jsxFactory: "React.createElement",
  jsxFragment: "React.Fragment",
  format: "esm",
  target: "es2022",
});
```

`jsx: "automatic"` makes esbuild emit
`import { jsx as _jsx } from "react/jsx-runtime"`, which reintroduces the
module-resolution problem and fails every source in this folder. Load the output
as an ES module (Blob URL + dynamic `import()`) and read `.default`.

## Bundle budget

`needsInterpreter` and `needsCompiler` on each entry are the levers:

| id | `needsInterpreter` | `needsCompiler` |
|---|---|---|
| `fetch` | `false` | `false` |
| `transform` | `true` | `true` |
| `edit` | `true` | `true` |
| `report` | `true` | `true` |

`needsCompiler: false` on scenario 1 means its widget is a pure function of
props and calls nothing, so the panel **may** render `result.props` with its own
markup — `LiveRunner`'s existing `BarChart` draws the same thing — and swap the
compiled widget in later, or never. That is what keeps a first click at first
paint free of both wasm payloads. Scenarios 2–4 call tools from inside the
component, so only the compiled widget will do.

## Visual language

`rounded-xl border bg-card`, `text-muted-foreground` for secondary text,
`text-brand` / `bg-brand` for the one accent, monospace for paths and numbers,
`border-destructive/40 bg-destructive/10` for the error blocks. All four sources
are token-only — no hard-coded hex, no `dark:` overrides needed.

Every widget is `min-w-0` at its root and puts wide content in its own
`overflow-x-auto` container (the step-2 table, the step-4 note `<pre>`), so the
page body never scrolls horizontally at 375px.

## Where the panel shows these

Two of the panel's regions used to be collapsed tabs and are now permanent, and
sources should be written for that:

- **The script is always on screen, at the top.** `CodeBlock` chips every
  `tools.*` member chain and lights up the line whose call is currently in
  flight (`toolCallLines` maps `namespace.procedure` to a line). Keep each
  `tools.*` call on **one line** — a call split across lines still highlights,
  but the chip and the active-line marker read best when the call site is one
  row.
- **The widget source is one toggle away**, top-right of the result pane, in the
  same treatment. Widget sources are read as often as they are run.
- **The sandbox listing is always on screen**, under the span rail, with rows
  that changed during the current step marked. A step that writes nothing looks
  like a step that did nothing; that is intended, and it is another reason every
  step leaves a per-handle trace.

## What this folder does not verify

- The widget JSX is opaque to this package's `tsc` — `manifest.ts` typechecks,
  the strings do not. The compile check is a throwaway esbuild pass using the
  config above; its output is in this branch's report.
- The `awk`/`sort` pipeline in scenario 2 was smoke-tested against a real
  `JSON.stringify(rows, null, 2)` fixture with system `awk`, **not** against
  bashkit's WASM shell. Every line of the command is one simple statement for
  exactly that reason — no pipelines split across lines, no multi-line awk
  programs.
- Nothing here has been run in a browser: there is no panel yet to run it in.
