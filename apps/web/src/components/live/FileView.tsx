/**
 * The sandbox filesystem, permanently on screen under the span rail.
 *
 * This used to live behind a collapsed `Files` tab, which meant the one thing
 * the panel's whole argument rests on — that four steps share one growing
 * dataset — was invisible unless you went looking for it. Now it is a fixture:
 * a visitor watching the panel loop sees `repos/`, `notes/` and `runs.csv`
 * appear and change without being told to click anything.
 *
 * Two rules it must not break:
 *
 *   1. **It never boots the interpreter.** Listing files needs the 6 MB bashkit
 *      binary, and this component is always mounted — if it called
 *      `loadSandbox()` on mount it would silently reintroduce exactly the cost
 *      the panel spent a release removing. It renders `state: "cold"` until
 *      something *else* pays for the interpreter, and says what is queued in
 *      the meantime.
 *   2. **Change is marked, not animated away.** Rows whose bytes differ from
 *      the baseline the current step started with are tinted and flagged, so
 *      "what did this step actually do to the disk" is answerable at a glance.
 */
import { FileClock, HardDrive } from "lucide-react";

export interface FileRow {
  path: string;
  size: number;
  hash: string;
}

export type FileViewState = "cold" | "booting" | "ready" | "error";

function bytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} kB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function FileView({
  files,
  state,
  error,
  sandboxId,
  changed,
  queued,
}: {
  files: readonly FileRow[] | null;
  state: FileViewState;
  error: string | null;
  sandboxId: string | null;
  /** Paths whose contents differ from the baseline of the current step. */
  changed: ReadonlySet<string>;
  /** Files a script declared that no interpreter has existed to write yet. */
  queued: readonly string[];
}) {
  const total = files?.reduce((sum, file) => sum + file.size, 0) ?? 0;

  return (
    <div className="min-w-0 overflow-hidden rounded-lg border">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b bg-muted/60 px-2.5 py-1 text-[0.6875rem] text-muted-foreground">
        <HardDrive aria-hidden className="size-3 shrink-0 self-center" />
        <span className="font-medium text-foreground">/work</span>
        {sandboxId ? (
          <span className="min-w-0 truncate font-mono">{sandboxId}</span>
        ) : null}
        {files ? (
          <span className="ml-auto shrink-0 tabular-nums">
            {files.length} file{files.length === 1 ? "" : "s"} · {bytes(total)}
          </span>
        ) : null}
      </div>

      <div className="max-h-44 min-w-0 overflow-auto">
        {state === "error" ? (
          <p className="px-2.5 py-2 text-[0.6875rem] text-destructive">{error}</p>
        ) : state === "cold" ? (
          <div className="px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
            <p>
              Not started. Listing the sandbox means fetching the bash
              interpreter — 6 MB of WebAssembly — so this panel waits until a
              step actually needs it.
            </p>
            {queued.length > 0 ? (
              <div className="mt-2 flex min-w-0 items-start gap-1.5">
                <FileClock aria-hidden className="mt-0.5 size-3 shrink-0" />
                <p className="min-w-0">
                  <span className="text-foreground">{queued.length}</span> file
                  {queued.length === 1 ? "" : "s"} queued from the steps that have
                  already run:{" "}
                  <span className="font-mono">
                    {queued.slice(0, 3).join(", ")}
                    {queued.length > 3 ? `, +${queued.length - 3} more` : ""}
                  </span>
                  . They are written the moment the interpreter is up.
                </p>
              </div>
            ) : null}
          </div>
        ) : state === "booting" || files === null ? (
          <p className="px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
            Starting the bash interpreter (6 MB of WebAssembly)…
          </p>
        ) : files.length === 0 ? (
          <p className="px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
            Empty — nothing has been written to this sandbox yet.
          </p>
        ) : (
          <ul className="divide-y">
            {files.map((file) => {
              const touched = changed.has(file.path);
              return (
                <li
                  className={`flex items-baseline gap-3 whitespace-nowrap px-2.5 py-1 font-mono text-[0.6875rem] ${
                    touched ? "bg-brand/10" : ""
                  }`}
                  key={file.path}
                >
                  <span
                    className={`min-w-0 flex-1 truncate ${touched ? "text-brand" : ""}`}
                    title={`/work/${file.path}`}
                  >
                    {file.path}
                  </span>
                  {touched ? (
                    <span className="shrink-0 rounded-sm bg-brand/15 px-1 text-[0.625rem] font-medium text-brand">
                      changed
                    </span>
                  ) : null}
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {bytes(file.size)}
                  </span>
                  <span
                    className="shrink-0 text-muted-foreground/70"
                    title={file.hash}
                  >
                    {file.hash.slice(0, 8)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
