/**
 * Scenario 2 — Run bash.
 *
 * The first step that needs the interpreter. It runs real `awk` and `sort`
 * inside the WASM shell over the `/work/repos.json` step 1 produced, and leaves
 * `/work/top.csv` behind for steps 3 and 4.
 *
 * Degradation: if GitHub rate-limited step 1 *this* visit but a previous visit
 * (or a previous click) already left `repos.json` in the sandbox, this step
 * still works — the sandbox outlives every scenario. If the file genuinely is
 * not there, the script throws with that sentence in it and the widget renders
 * the sentence. Nothing here invents rows.
 *
 * Shell style note: every line of the command is one simple statement. bashkit
 * runs multi-statement command strings (see the deleted /demo page's script,
 * which did the same), but a pipeline or an awk program split across lines is a
 * bigger bet on the shell's parser than this page needs to make.
 */

export const TRANSFORM_SCRIPT_SOURCE = `export default async function main({ username }) {
  // repos.json came from step 1. Rank it with the tools that are actually in
  // the image — awk and sort — rather than in JavaScript.
  const ranked = await tools.sandbox.exec({
    command: [
      "set -e",
      "test -s repos.json",
      "awk -F'\\"' '/\\"name\\":/{n=$4} /\\"stars\\":/{s=$0; gsub(/[^0-9]/,\\"\\",s); print n \\",\\" s}' repos.json > ranked.tmp",
      "sort -t, -k2 -nr ranked.tmp > top.csv",
      "rm -f ranked.tmp",
      "cat top.csv",
    ].join("\\n"),
  });

  if (ranked.exitCode !== 0) {
    throw new Error(
      "No /work/repos.json to rank yet — run step 1 first. " + ranked.stderr.trim(),
    );
  }

  // Let the interpreter do the arithmetic, so the totals on screen came out of
  // awk running in WebAssembly.
  const totals = await tools.sandbox.exec({
    command: "awk -F, '{ stars += $2 } END { print NR \\",\\" stars + 0 }' top.csv",
  });
  const [repoCount, starTotal] = totals.stdout.trim().split(",");

  // One line per pass, appended rather than overwritten. This is the file that
  // grows while the panel loops through accounts — the ranking above is only
  // ever the latest one.
  const ledger = await tools.sandbox.exec({
    command: [
      "awk -F, -v who='" + (username || "unknown") + "' '{ stars += $2 } END { print who \\",\\" NR \\",\\" stars + 0 }' top.csv >> runs.csv",
      "awk 'END { print NR }' runs.csv",
    ].join("\\n"),
  });
  const passes = ledger.exitCode === 0 ? Number(ledger.stdout.trim()) || 0 : 0;

  const rows = ranked.stdout.trim().split("\\n").filter(Boolean).map((line) => {
    const cut = line.lastIndexOf(",");
    return { name: line.slice(0, cut), stars: Number(line.slice(cut + 1)) };
  });

  console.log(\`sort(1) ranked \${rows.length} repos in \${ranked.durationMs} ms\`);

  return {
    props: {
      file: "top.csv",
      rows,
      totals: { repos: Number(repoCount), stars: Number(starTotal) },
      passes,
    },
    note: \`/work/top.csv — \${repoCount} rows, \${starTotal} stars; /work/runs.csv now has \${passes} line(s)\`,
  };
}`;

export const TRANSFORM_WIDGET_SOURCE = `
// Table of the ranking awk produced. Seeded from props, but the "Re-read"
// button goes back to the file through tools.vfs.read — same table, re-parsed
// from bytes that are sitting in the sandbox right now.
//
// Contract assumed (see live-scenarios/README.md):
//   props.tools.vfs.read({ path }) -> { content, size, ... }
//   props.rows   = [{ name: string, stars: number }] | undefined
//   props.totals = { repos: number, stars: number } | undefined
//   props.file   = string  // sandbox-relative, e.g. "top.csv"
//   props.error  = string | undefined
// Compile scope assumed: a bare \`React\` global only.
export default function RankTable({ tools, file, rows, totals, passes, error }) {
  const { useState, useEffect, useCallback } = React;
  const path = file || "top.csv";
  const [table, setTable] = useState(Array.isArray(rows) ? rows : null);
  const [status, setStatus] = useState("ready");
  const [readError, setReadError] = useState(null);

  // Re-seed when the script hands down a fresh ranking. Keyed on the contents
  // rather than the array identity: a host that rebuilds props on every render
  // would otherwise loop through setState forever.
  const rowsKey = Array.isArray(rows)
    ? rows.map((row) => row.name + ":" + row.stars).join("|")
    : "";
  useEffect(() => {
    if (Array.isArray(rows)) {
      setTable(rows);
      setReadError(null);
    }
  }, [rowsKey]);

  const reread = useCallback(() => {
    if (!tools) {
      setReadError("The panel did not pass a tools proxy, so the file cannot be re-read.");
      return;
    }
    setStatus("reading");
    setReadError(null);
    tools.vfs.read({ path }).then(
      (fileResult) => {
        const parsed = String(fileResult.content)
          .trim()
          .split("\\n")
          .filter(Boolean)
          .map((line) => {
            const cut = line.lastIndexOf(",");
            return { name: line.slice(0, cut), stars: Number(line.slice(cut + 1)) };
          });
        setTable(parsed);
        setStatus("ready");
      },
      (err) => {
        setReadError(err && err.message ? err.message : String(err));
        setStatus("ready");
      },
    );
  }, [tools, path]);

  const total = totals && Number(totals.stars) ? Number(totals.stars) : 0;

  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <p className="font-mono text-xs text-muted-foreground">/work/{path}</p>
        <button
          type="button"
          onClick={reread}
          disabled={status === "reading"}
          className="rounded-lg border px-2 py-1 text-xs transition-colors hover:border-brand disabled:opacity-60"
        >
          {status === "reading" ? "Reading…" : "Re-read from the sandbox"}
        </button>
      </div>

      {error ? (
        <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          <p className="text-sm font-medium text-foreground">awk did not produce a ranking</p>
          <p className="mt-1 break-words text-sm text-muted-foreground">{String(error)}</p>
        </div>
      ) : null}

      {readError ? (
        <p className="mt-3 break-words rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">
          Could not read /work/{path}: {readError}
        </p>
      ) : null}

      {!error && table === null ? (
        <p className="mt-3 text-sm text-muted-foreground">Running awk in the sandbox…</p>
      ) : null}

      {!error && table !== null && table.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          <span className="font-mono">/work/{path}</span> is empty — awk found no rows to
          rank.
        </p>
      ) : null}

      {table !== null && table.length > 0 ? (
        <div className="mt-3 min-w-0 overflow-x-auto">
          <table className="w-full min-w-[20rem] border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="w-8 py-1.5 pr-2 font-normal">#</th>
                <th className="py-1.5 pr-2 font-normal">repo</th>
                <th className="py-1.5 pr-2 text-right font-normal tabular-nums">stars</th>
                <th className="w-16 py-1.5 text-right font-normal tabular-nums">share</th>
              </tr>
            </thead>
            <tbody>
              {table.map((row, index) => (
                <tr className="border-b border-border/60" key={row.name + "-" + index}>
                  <td className="py-1.5 pr-2 font-mono text-xs tabular-nums text-muted-foreground">
                    {index + 1}
                  </td>
                  <td className="max-w-[14rem] truncate py-1.5 pr-2 font-mono text-xs" title={row.name}>
                    {row.name}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono text-xs tabular-nums">
                    {Number(row.stars) || 0}
                  </td>
                  <td className="py-1.5 text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {total > 0 ? Math.round(((Number(row.stars) || 0) / total) * 100) + "%" : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {totals ? (
        <p className="mt-3 text-xs text-muted-foreground">
          <span className="text-brand">{totals.repos}</span> repos,{" "}
          <span className="text-brand">{totals.stars}</span> stars — summed by awk, not by
          this component.
        </p>
      ) : null}

      {Number(passes) > 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">
          <span className="font-mono">/work/runs.csv</span> holds{" "}
          <span className="text-brand">{Number(passes)}</span> line(s) — one appended per
          pass, so it grows for as long as this panel keeps running.
        </p>
      ) : null}
    </div>
  );
}
`;
