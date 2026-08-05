/**
 * Pane 3 — the filesystem, and a prompt into it.
 *
 * The listing is `sandbox.listFiles`, which is the driver's real manifest walk:
 * `find -type f` inside the interpreter, then a sha256 of each body computed in
 * JS. The hashes are the cheapest proof on the page that the files are not
 * props — they change when the bytes change.
 *
 * The pane re-reads whenever the runtime says something mutated, which is how a
 * widget writing a file 40 pixels to the left shows up here without either pane
 * knowing about the other.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DemoRuntime, ExecOutput, FileEntry } from "./runtime";
import { WORKDIR } from "./runtime";
import { Button, ErrorBox, Note, Pane } from "./ui";

interface Line {
  id: number;
  command: string;
  output: ExecOutput;
}

const SUGGESTIONS = ["ls -la notes", "cat notes/counts.csv", "echo hi > hi.txt"];

export function FilesystemPane({ runtime }: { runtime: DemoRuntime | null }) {
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [command, setCommand] = useState("ls -la notes");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollback = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);

  const refresh = useCallback(() => {
    if (!runtime) return;
    runtime
      .listFiles()
      .then(setFiles)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [runtime]);

  // One subscription for the whole page: any mutating tool call — from the
  // script's iframe, from a mounted widget, from the prompt below — lands here.
  useEffect(() => {
    if (!runtime) return;
    refresh();
    return runtime.subscribe(refresh);
  }, [runtime, refresh]);

  useEffect(() => {
    const node = scrollback.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [lines]);

  async function run(next: string): Promise<void> {
    const trimmed = next.trim();
    if (!runtime || !trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const output = await runtime.exec(trimmed);
      nextId.current += 1;
      setLines((prior) => [...prior, { id: nextId.current, command: trimmed, output }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Pane
      step={3}
      title="Filesystem"
      subtitle={
        runtime
          ? `${WORKDIR} in sandbox ${runtime.sandboxId}`
          : `${WORKDIR} — waiting for the interpreter`
      }
      actions={
        <Button disabled={!runtime} onClick={refresh}>
          Refresh
        </Button>
      }
    >
      <div className="min-w-0 rounded-lg border">
        <div className="border-b px-3 py-1.5 text-[0.6875rem] font-medium text-muted-foreground">
          {files.length} file{files.length === 1 ? "" : "s"} · sha256 manifest
        </div>
        <div className="max-h-40 overflow-auto">
          {files.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted-foreground">
              Empty. Run the script, or write a file from the prompt below.
            </p>
          ) : (
            <ul className="divide-y">
              {files.map((file) => (
                <li
                  className="flex items-baseline gap-3 whitespace-nowrap px-3 py-1.5 font-mono text-[0.6875rem]"
                  key={file.path}
                >
                  <span className="flex-1 truncate">{file.path}</span>
                  <span className="text-muted-foreground">{file.size}B</span>
                  <span className="text-muted-foreground/70">{file.hash.slice(0, 8)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div
        className="min-h-24 max-h-56 min-w-0 flex-1 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-[0.6875rem] leading-relaxed"
        ref={scrollback}
      >
        {lines.length === 0 ? (
          <p className="text-muted-foreground">
            A real bash interpreter, compiled to WebAssembly. Try one:{" "}
            {SUGGESTIONS.join(", ")}
          </p>
        ) : (
          lines.map((line) => (
            <div className="whitespace-pre" key={line.id}>
              <span className="text-muted-foreground">{WORKDIR} $ </span>
              {line.command}
              {line.output.stdout ? `\n${line.output.stdout.replace(/\n$/u, "")}` : ""}
              {line.output.stderr ? (
                <span className="text-destructive">{`\n${line.output.stderr.replace(/\n$/u, "")}`}</span>
              ) : null}
              {line.output.exitCode !== 0 ? (
                <span className="text-muted-foreground">{`\nexit ${line.output.exitCode}`}</span>
              ) : null}
              {"\n"}
            </div>
          ))
        )}
      </div>

      <form
        className="flex min-w-0 gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run(command);
        }}
      >
        <span className="shrink-0 self-center font-mono text-[0.6875rem] text-muted-foreground">
          $
        </span>
        <input
          aria-label="bash command"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 font-mono text-[0.6875rem] outline-none focus-visible:border-brand"
          disabled={!runtime}
          onChange={(event) => setCommand(event.target.value)}
          spellCheck={false}
          value={command}
        />
        <Button disabled={!runtime || busy} type="submit" variant="primary">
          {busy ? "…" : "Run"}
        </Button>
      </form>

      {error ? <ErrorBox detail={error} title="Command failed" /> : null}
      <Note>
        No network, no container, no shell on a server. The filesystem is a data
        structure in this tab and dies with it.
      </Note>
    </Pane>
  );
}
