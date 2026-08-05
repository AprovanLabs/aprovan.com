/**
 * Widget source fixture: File browser.
 *
 * This is JSX *text*, compiled at runtime by the integrating stream (esbuild-wasm,
 * per @aprovan/patchwork@0.2.0) — not parsed or type-checked by this package's own
 * `tsc`. See ../README.md for the compile-scope and `tools.*` contract this source
 * assumes.
 */
export const FILE_BROWSER_SOURCE = `
// File browser over the bashkit VFS.
//
// Contract assumed (see demo-widgets/README.md):
//   props.tools.vfs.list({ path }) -> Promise<{ name, path, type, size }[]>
//   props.tools.vfs.read({ path }) -> Promise<string>
// Compile scope assumed: a bare \`React\` global only.
export default function FileBrowser({ tools, initialPath }) {
  const { useState, useEffect, useCallback } = React;
  const dir = initialPath || "/";
  const [path, setPath] = useState(dir);
  const [entries, setEntries] = useState([]);
  const [listStatus, setListStatus] = useState("loading");
  const [listError, setListError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [content, setContent] = useState(null);
  const [readError, setReadError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setListStatus("loading");
    setListError(null);
    setSelected(null);
    tools.vfs.list({ path }).then(
      (list) => { if (!cancelled) { setEntries(list); setListStatus("ready"); } },
      (err) => { if (!cancelled) { setListError(err && err.message ? err.message : String(err)); setListStatus("error"); } },
    );
    return () => { cancelled = true; };
  }, [path, tools]);

  const openFile = useCallback((entry) => {
    setSelected(entry.path);
    setContent(null);
    setReadError(null);
    tools.vfs.read({ path: entry.path }).then(
      (text) => setContent(text),
      (err) => setReadError(err && err.message ? err.message : String(err)),
    );
  }, [tools]);

  const goUp = () => {
    const trimmed = path.replace(/\\/+$/, "");
    const parent = trimmed.slice(0, trimmed.lastIndexOf("/")) || "/";
    setPath(parent);
  };

  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{path}</span>
        {path !== "/" ? (
          <button onClick={goUp} className="shrink-0 rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground">up</button>
        ) : null}
      </div>

      {listStatus === "loading" ? <p className="mt-3 text-sm text-muted-foreground">Loading {path}…</p> : null}
      {listStatus === "error" ? (
        <p className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm text-foreground">
          Could not list {path}: {listError}
        </p>
      ) : null}
      {listStatus === "ready" && entries.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">This directory is empty.</p>
      ) : null}
      {listStatus === "ready" && entries.length > 0 ? (
        <ul className="mt-3 min-w-0 divide-y divide-border overflow-x-auto">
          {entries.map((entry) => (
            <li key={entry.path}>
              <button
                onClick={() => (entry.type === "directory" ? setPath(entry.path) : openFile(entry))}
                className="flex w-full min-w-0 items-center justify-between gap-3 py-1.5 text-left text-sm hover:text-brand"
              >
                <span className="min-w-0 truncate font-mono">{entry.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{entry.type === "directory" ? "dir" : entry.size + "B"}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {selected ? (
        <div className="mt-4 min-w-0 border-t pt-3">
          <p className="truncate font-mono text-xs text-muted-foreground">{selected}</p>
          {readError ? (
            <p className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">Could not read file: {readError}</p>
          ) : content === null ? (
            <p className="mt-2 text-sm text-muted-foreground">Reading…</p>
          ) : (
            <pre className="mt-2 max-h-48 min-w-0 overflow-auto rounded-lg bg-muted/40 p-2 text-xs">
              <code>{content}</code>
            </pre>
          )}
        </div>
      ) : null}
    </div>
  );
}
`;
