/**
 * The source the demo runs: one workflow script and three widgets.
 *
 * All of it is hand-written and shipped as part of this page. The product's
 * chat is what *generates* source like this; /demo exists to show what happens
 * to it afterwards, so putting a model on the launch page would only add a key,
 * a round trip, and a way for the page to be different every time someone
 * looks at it.
 *
 * These are strings on purpose. They are compiled in the visitor's browser by
 * esbuild-wasm at the moment the pane runs — not by Vite at deploy time — which
 * is the entire claim the page is making.
 */

/**
 * The script pane's source.
 *
 * Runs in a sandboxed iframe (`allow-scripts`, no same-origin) through
 * patchwork's `runScriptInSandbox`, so its only route to anything is the
 * `tools` proxy and the postMessage protocol behind it. `id` is bound by the
 * host — see the note in runtime.ts.
 */
export const SCRIPT_SOURCE = `export default async function main() {
  // Real bash: mkdir, redirection, printf — all inside the WASM interpreter.
  await tools.sandbox.exec({
    command: \`
      mkdir -p notes
      echo '# Release notes' > notes/README.md
      printf 'parser,7\\nruntime,12\\ncompiler,4\\n' > notes/counts.csv
    \`,
  });

  // Same filesystem, read back through the vfs contract.
  const listing = await tools.vfs.list({ prefix: 'notes', recursive: true });

  // Let the interpreter do the arithmetic, so the number on screen came
  // out of awk running in WebAssembly.
  const summed = await tools.sandbox.exec({
    command: "awk -F, '{ total += $2 } END { print total }' notes/counts.csv",
  });

  // A workflow's return value: which widget to mount, and its props.
  return {
    widget: 'file-browser',
    props: {
      title: 'notes/',
      files: listing.entries.map((entry) => entry.path),
      total: Number(summed.stdout.trim()),
    },
  };
}
`;

export interface DemoWidget {
  id: string;
  label: string;
  blurb: string;
  source: string;
  /** Props used when the visitor picks this widget directly. */
  defaultProps: Record<string, unknown>;
}

const FILE_BROWSER = `import React, { useEffect, useState } from "react";

export default function FileBrowser({ title, files = [], total }) {
  const [selected, setSelected] = useState(files[0] ?? null);
  const [body, setBody] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    setError(null);
    tools.vfs
      .read({ path: selected })
      .then((file) => live && setBody(file.content))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [selected]);

  return (
    <div>
      <div className="pw-row">
        <strong>{title}</strong>
        <span className="pw-muted">
          {files.length} files{total ? \` · \${total} open items\` : ""}
        </span>
      </div>

      <div className="pw-list">
        {files.map((path) => (
          <button
            key={path}
            type="button"
            className="pw-file"
            aria-current={path === selected}
            onClick={() => setSelected(path)}
          >
            <span>{path}</span>
          </button>
        ))}
      </div>

      {error ? <p className="pw-error">{error}</p> : <pre className="pw-pre">{body}</pre>}
      <p className="pw-note">Bodies come from tools.vfs.read — one call per selection.</p>
    </div>
  );
}
`;

const NOTE_WRITER = `import React, { useState } from "react";

export default function NoteWriter({ directory = "notes" }) {
  const [name, setName] = useState("hello.txt");
  const [body, setBody] = useState("written from a compiled widget\\n");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  async function write(event) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const written = await tools.vfs.write({
        path: \`\${directory}/\${name}\`,
        content: body,
      });
      setStatus(\`wrote \${written.path} — \${written.size} bytes, etag \${written.etag.slice(0, 12)}…\`);
    } catch (err) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={write}>
      <label className="pw-label">
        path
        <input
          className="pw-input"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="pw-label">
        contents
        <textarea
          className="pw-textarea"
          rows={4}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <div className="pw-row">
        <button className="pw-button" data-variant="primary" type="submit" disabled={busy}>
          {busy ? "Writing…" : \`Write \${directory}/\${name}\`}
        </button>
      </div>
      {status ? <p className="pw-note">{status}</p> : null}
      <p className="pw-note">Watch the filesystem pane — it re-reads on every write.</p>
    </form>
  );
}
`;

const COUNTS_CHART = `import React, { useCallback, useEffect, useState } from "react";

export default function CountsChart({ file = "notes/counts.csv" }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setError(null);
    // sort -t, -k2 -nr runs inside the interpreter, not in this component.
    const result = await tools.sandbox.exec({
      command: \`sort -t, -k2 -nr \${file}\`,
    });
    if (result.exitCode !== 0) {
      setError(result.stderr.trim() || \`exit \${result.exitCode}\`);
      return;
    }
    setRows(
      result.stdout
        .trim()
        .split("\\n")
        .filter(Boolean)
        .map((line) => {
          const [label, value] = line.split(",");
          return { label, value: Number(value) };
        }),
    );
  }, [file]);

  useEffect(() => {
    reload().catch((err) => setError(err.message));
  }, [reload]);

  const peak = rows.reduce((max, row) => Math.max(max, row.value), 0) || 1;

  return (
    <div>
      <div className="pw-row">
        <strong>{file}</strong>
        <button className="pw-button" type="button" onClick={() => reload()}>
          Re-run sort
        </button>
      </div>
      {error ? <p className="pw-error">{error}</p> : null}
      {rows.map((row) => (
        <div className="pw-bar" key={row.label}>
          <span>{row.label}</span>
          <span className="pw-bar-track">
            <span className="pw-bar-fill" style={{ width: \`\${(row.value / peak) * 100}%\` }} />
          </span>
          <span className="pw-muted">{row.value}</span>
        </div>
      ))}
      <p className="pw-note">Sorted by sort(1) in WebAssembly, rendered by React.</p>
    </div>
  );
}
`;

export const WIDGETS: DemoWidget[] = [
  {
    id: "file-browser",
    label: "File browser",
    blurb: "Reads file bodies through tools.vfs.read.",
    source: FILE_BROWSER,
    defaultProps: { title: "notes/", files: ["notes/README.md", "notes/counts.csv"] },
  },
  {
    id: "note-writer",
    label: "Note writer",
    blurb: "Writes a file with tools.vfs.write — the filesystem pane updates.",
    source: NOTE_WRITER,
    defaultProps: { directory: "notes" },
  },
  {
    id: "counts-chart",
    label: "Counts chart",
    blurb: "Shells out to sort(1) with tools.sandbox.exec on every render.",
    source: COUNTS_CHART,
    defaultProps: { file: "notes/counts.csv" },
  },
];

export function findWidget(id: string): DemoWidget | undefined {
  return WIDGETS.find((widget) => widget.id === id);
}

/**
 * Strip the script down to what `runScriptInSandbox` executes: it evaluates the
 * body inside an `AsyncFunction` and then calls `__default__`, so the module
 * syntax has to go. Hosts with a bundler in reach use sucrase; one export and
 * no imports needs one regex.
 */
export function toScriptBody(source: string): string {
  return source.replace(/export\s+default\s+async\s+function\s+\w*/u, "async function __default__");
}
