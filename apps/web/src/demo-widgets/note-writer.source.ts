/**
 * Widget source fixture: Note writer.
 *
 * This is JSX *text*, compiled at runtime by the integrating stream (esbuild-wasm,
 * per @aprovan/patchwork@0.2.0) — not parsed or type-checked by this package's own
 * `tsc`. See ../README.md for the compile-scope and `tools.*` contract this source
 * assumes.
 */
export const NOTE_WRITER_SOURCE = `
// Small form that writes a file into the bashkit VFS, then re-lists the
// directory so the write is visibly reflected — the point of the widget.
//
// Contract assumed (see demo-widgets/README.md):
//   props.tools.vfs.write({ path, content }) -> Promise<void>
//   props.tools.vfs.list({ path })  -> Promise<{ name, path, type, size }[]>
// Compile scope assumed: a bare \`React\` global only.
export default function NoteWriter({ tools, dir }) {
  const { useState, useEffect, useCallback } = React;
  const folder = dir || "/notes";
  const [entries, setEntries] = useState([]);
  const [listStatus, setListStatus] = useState("loading");
  const [listError, setListError] = useState(null);
  const [filename, setFilename] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const refresh = useCallback(() => {
    setListStatus("loading");
    setListError(null);
    return tools.vfs.list({ path: folder }).then(
      (list) => { setEntries(list); setListStatus("ready"); },
      (err) => { setListError(err && err.message ? err.message : String(err)); setListStatus("error"); },
    );
  }, [tools, folder]);

  useEffect(() => { refresh(); }, [refresh]);

  const submit = (event) => {
    event.preventDefault();
    const name = filename.trim();
    if (!name) return;
    setSaving(true);
    setSaveError(null);
    tools.vfs.write({ path: folder + "/" + name, content }).then(
      () => { setFilename(""); setContent(""); setSaving(false); refresh(); },
      (err) => { setSaveError(err && err.message ? err.message : String(err)); setSaving(false); },
    );
  };

  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <p className="font-mono text-xs text-muted-foreground">{folder}</p>

      <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
        <input
          value={filename}
          onChange={(e) => setFilename(e.target.value)}
          placeholder="note.txt"
          className="rounded-lg border bg-background px-2 py-1.5 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Write something…"
          rows={3}
          className="rounded-lg border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="submit"
          disabled={saving || !filename.trim()}
          className="self-start rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save note"}
        </button>
        {saveError ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">Could not save: {saveError}</p>
        ) : null}
      </form>

      <div className="mt-4 min-w-0 border-t pt-3">
        {listStatus === "loading" ? <p className="text-sm text-muted-foreground">Loading {folder}…</p> : null}
        {listStatus === "error" ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">Could not list {folder}: {listError}</p>
        ) : null}
        {listStatus === "ready" && entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        ) : null}
        {listStatus === "ready" && entries.length > 0 ? (
          <ul className="min-w-0 divide-y divide-border overflow-x-auto text-sm">
            {entries.map((entry) => (
              <li key={entry.path} className="flex min-w-0 items-center justify-between gap-3 py-1">
                <span className="min-w-0 truncate font-mono">{entry.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{entry.size}B</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
`;
