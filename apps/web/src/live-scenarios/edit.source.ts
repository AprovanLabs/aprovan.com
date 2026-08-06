/**
 * Scenario 3 — Write files.
 *
 * The turn where the *mounted widget* is the actor. The script only stages the
 * directory and hands over what is already in it; every write and every
 * re-listing after that comes from a form inside the compiled component, so the
 * span rail fills up while nobody is running a script.
 *
 * That contrast is the point of the scenario: same proxy, same sandbox, same
 * spans — different caller.
 */

export const EDIT_SCRIPT_SOURCE = `export default async function main({ username }) {
  // Step 3 is the widget's turn. The script makes sure the folder exists and
  // leaves exactly one note behind — the one for this pass — so a panel that
  // keeps looping keeps adding files rather than rewriting one.
  await tools.sandbox.exec({ command: "mkdir -p notes" });

  const who = username || "run";
  let summary = "";
  try {
    const csv = await tools.vfs.read({ path: "top.csv" });
    summary = String(csv.content).trim().split("\\n").slice(0, 3).join("\\n");
  } catch (error) {
    summary = "top.csv could not be read: " + (error && error.message ? error.message : String(error));
  }

  await tools.vfs.write({
    path: "notes/" + who + ".md",
    content: "# " + who + "\\n\\nRanked at " + new Date().toISOString() + "\\n\\n" + summary + "\\n",
  });

  const listing = await tools.vfs.list({ prefix: "notes", recursive: true });
  const entries = listing.entries.filter((entry) => entry.kind === "file");

  console.log(entries.length + " note(s) in /work/notes");

  return {
    props: { dir: "notes", initialEntries: entries, username: who },
    note: "The script left one note for this pass; every call after it comes from the form.",
  };
}`;

export const EDIT_WIDGET_SOURCE = `
// A form that writes into the sandbox and re-lists the directory afterwards.
// The component drives both calls; no script runs between the click and the
// new listing.
//
// Contract assumed (see live-scenarios/README.md):
//   props.tools.vfs.write({ path, content }) -> { path, size, etag, ... }
//   props.tools.vfs.list({ prefix, recursive }) -> { entries: [{ path, kind, size }] }
//   props.dir            = string   // sandbox-relative, e.g. "notes"
//   props.initialEntries = entry[] | undefined
//   props.error          = string | undefined
// Compile scope assumed: a bare \`React\` global only.
export default function NoteEditor({ tools, dir, initialEntries, error }) {
  const { useState, useEffect, useCallback } = React;
  const folder = dir || "notes";
  const today = new Date().toISOString().slice(0, 10);

  const [entries, setEntries] = useState(
    Array.isArray(initialEntries) ? initialEntries : null,
  );
  const [listError, setListError] = useState(null);
  const [listing, setListing] = useState(false);
  const [name, setName] = useState("note-" + today + ".md");
  const [body, setBody] = useState("# Notes\\n\\nWritten from a compiled widget.\\n");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [lastWrite, setLastWrite] = useState(null);

  // Keyed on the contents, not the array identity: a host that rebuilds props
  // on every render would otherwise loop through setState forever.
  const seedKey = Array.isArray(initialEntries)
    ? initialEntries.map((entry) => entry.path + ":" + entry.size).join("|")
    : "";
  useEffect(() => {
    if (Array.isArray(initialEntries)) setEntries(initialEntries);
  }, [seedKey]);

  const refresh = useCallback(() => {
    if (!tools) {
      setListError("The panel did not pass a tools proxy, so the directory cannot be listed.");
      return Promise.resolve();
    }
    setListing(true);
    setListError(null);
    return tools.vfs.list({ prefix: folder, recursive: true }).then(
      (result) => {
        setEntries(result.entries.filter((entry) => entry.kind === "file"));
        setListing(false);
      },
      (err) => {
        setListError(err && err.message ? err.message : String(err));
        setListing(false);
      },
    );
  }, [tools, folder]);

  const submit = (event) => {
    event.preventDefault();
    const filename = name.trim();
    if (!filename || !tools) return;
    setSaving(true);
    setSaveError(null);
    tools.vfs.write({ path: folder + "/" + filename, content: body }).then(
      (written) => {
        setLastWrite(written);
        setSaving(false);
        refresh();
      },
      (err) => {
        setSaveError(err && err.message ? err.message : String(err));
        setSaving(false);
      },
    );
  };

  const disabled = saving || !name.trim() || !tools;

  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <p className="font-mono text-xs text-muted-foreground">/work/{folder}/</p>

      {error ? (
        <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          <p className="text-sm font-medium text-foreground">The sandbox was not ready</p>
          <p className="mt-1 break-words text-sm text-muted-foreground">{String(error)}</p>
        </div>
      ) : null}

      <form onSubmit={submit} className="mt-3 flex min-w-0 flex-col gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">filename</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="note.md"
            spellCheck={false}
            className="min-w-0 rounded-lg border bg-background px-2.5 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">contents</span>
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={4}
            className="min-w-0 rounded-lg border bg-background px-2.5 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <button
          type="submit"
          disabled={disabled}
          className="self-start rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
        >
          {saving ? "Writing…" : "Write " + folder + "/" + (name.trim() || "note.md")}
        </button>
        {saveError ? (
          <p className="break-words rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">
            Could not write the note: {saveError}
          </p>
        ) : null}
        {lastWrite && !saveError ? (
          <p className="text-xs text-muted-foreground">
            Wrote <span className="font-mono text-brand">/work/{lastWrite.path}</span> —{" "}
            {lastWrite.size} bytes, etag {String(lastWrite.etag || "").slice(0, 12)}…
          </p>
        ) : null}
      </form>

      <div className="mt-4 min-w-0 border-t pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {listing ? "Re-listing…" : "In the sandbox now"}
          </p>
          <button
            type="button"
            onClick={() => refresh()}
            disabled={listing}
            className="rounded-lg border px-2 py-1 text-xs transition-colors hover:border-brand disabled:opacity-60"
          >
            Re-list
          </button>
        </div>

        {listError ? (
          <p className="mt-2 break-words rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">
            Could not list /work/{folder}: {listError}
          </p>
        ) : null}

        {entries === null && !listError ? (
          <p className="mt-2 text-sm text-muted-foreground">Listing /work/{folder}…</p>
        ) : null}

        {entries !== null && entries.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No notes yet — the file you write will show up here, and step 4 will read it.
          </p>
        ) : null}

        {entries !== null && entries.length > 0 ? (
          <ul className="mt-2 min-w-0 divide-y divide-border/60 text-sm">
            {entries.map((entry) => (
              <li
                className="flex min-w-0 items-center justify-between gap-3 py-1.5"
                key={entry.path}
              >
                <span className="min-w-0 truncate font-mono text-xs" title={entry.path}>
                  {entry.path}
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                  {Number(entry.size) || 0} B
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        <p className="mt-2 text-xs text-muted-foreground">
          Two writers, one directory: the step's script leaves one note per pass, and the
          form above writes whatever you type. Step 4 reads both back.
        </p>
      </div>
    </div>
  );
}
`;
