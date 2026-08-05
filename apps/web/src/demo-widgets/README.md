# Demo widget fixtures

Three widget sources for the `/demo` page, plus a typed manifest
(`manifest.ts`) tying them to titles, descriptions, tool namespaces, and
default props. This folder is new — nothing here edits an existing file.

Each widget's actual content lives as a **string of JSX source** in a
`*.source.ts` file (`FILE_BROWSER_SOURCE`, `REPO_STARS_CHART_SOURCE`,
`NOTE_WRITER_SOURCE`). That string is what the integrating stream hands to
`esbuild-wasm` at runtime; it is not parsed or type-checked by this package's
own `tsc` run, and `manifest.ts` types it as plain `string` for that reason.

## Compile scope every widget source assumes

- **No import/export-of-dependencies, no module resolution.** Each source is
  `export default function Widget(props) { ... }` and nothing else — no
  `import` statements. This is deliberate: a browser-side esbuild-wasm compile
  with no bundler has nothing to resolve bare specifiers against.
- **`React` is a bare global**, not an import. Widgets do
  `const { useState, useEffect, useCallback } = React;` inside the component
  body. Concretely, before evaluating the compiled module the integrating
  stream must set `globalThis.React` to the real React runtime (the same
  React the rest of the app uses, so hooks share one instance/dispatcher).
- **esbuild must be configured for the classic JSX transform**, not the
  automatic one:
  `{ loader: "jsx", jsx: "transform", jsxFactory: "React.createElement", jsxFragment: "React.Fragment" }`.
  The automatic runtime (`jsx: "automatic"`) makes esbuild emit
  `import { jsx as _jsx } from "react/jsx-runtime"`, which reintroduces the
  module-resolution problem above. This is the one setting an integrating
  stream must match exactly, or every widget source fails to compile — it is
  what the validation script in this PR's report exercises.
- **Format: `esm`.** The `export default` is intentional; the integrating
  stream is expected to load the compiled output as an ES module (e.g. via a
  Blob URL + dynamic `import()`) and read `.default` off it to get the
  component.

## The `tools.*` contract

`tools` is **not** a global — it arrives as a **prop**, i.e. the integrating
stream mounts each widget as `<Widget tools={toolsRoot} {...defaultProps} />`.
Only the two widgets that touch the filesystem declare `tools` in their
props; `RepoStarsChart` doesn't take it at all.

Every call is async and namespaced under `tools.<namespace>.<method>(args)`,
mirroring the `tools.github.users.getByUsername(...)` shape already used by
the homepage hero (`apps/web/src/lib/registry.ts`). The methods the fixtures
call:

```ts
tools.vfs.list({ path: string }): Promise<VfsEntry[]>

interface VfsEntry {
  name: string;   // basename
  path: string;   // full path, passed back into list()/read() to navigate
  type: "file" | "directory";
  size: number;   // bytes; widgets show it for files only
}

tools.vfs.read({ path: string }): Promise<string>   // raw file contents

tools.vfs.write({ path: string, content: string }): Promise<void>
```

`tools.sandbox.exec({ cmd })` was the brief's other option for the note
writer; `vfs.write` was chosen instead because it's the narrower, more
obvious contract for "write a file" and doesn't require the integrating
stream to shell-escape a filename/content pair. If the real bashkit surface
only exposes `sandbox.exec`, the integrating stream can implement
`tools.vfs.write` as a thin wrapper around it (e.g. `exec({ cmd: "cat > " +
path })`) without the widget source changing.

**Errors:** every `tools.*` call is expected to reject with something that
has a `.message` (a real `Error`, or anything `String()`-coercible). Widgets
catch and render `err.message || String(err)` — they never swallow a
rejection.

## What each widget assumes about its default props

- `file-browser`: `{ tools, initialPath? = "/" }`
- `repo-stars-chart`: `{ repos: { name: string; stars: number }[], title? }` —
  no `tools`, renders straight from props with inline divs (no charting lib).
- `note-writer`: `{ tools, dir? = "/notes" }`

## What this PR does *not* verify

- The widget sources are opaque strings to this package's `tsc` — `manifest.ts`
  typechecks, the JSX inside the strings does not. See the PR report for the
  standalone esbuild-wasm compile check that covers that gap instead.
- `@aprovan/patchwork` and `@aprovan/native`/bashkit are not dependencies of
  `apps/web` yet (other streams own adding them); nothing here imports them.
