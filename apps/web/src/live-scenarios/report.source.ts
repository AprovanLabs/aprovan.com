/**
 * Scenario 4 — Read it back.
 *
 * The payoff. The script does nothing but take a manifest of the sandbox; the
 * mounted widget then reads the bodies itself — `repos.json` from step 1,
 * `top.csv` that awk produced in step 2, the notes the form wrote in step 3 —
 * and composes them into one view. Those reads are the follow-up widget calls
 * the scenario exists to demonstrate.
 *
 * Every section is independent: a section whose file is missing says which step
 * produces it, and a section whose read fails prints the failure. A rate-limited
 * step 1 therefore degrades to "repos.json was never written", not to a blank
 * panel and not to invented numbers.
 */

export const REPORT_SCRIPT_SOURCE = `export default async function main() {
  // Everything steps 1–3 left behind, in one manifest. The widget reads the
  // bodies itself — that is the follow-up call this step is here to show.
  const listing = await tools.vfs.list({ prefix: "", recursive: true });

  const files = listing.entries
    .filter((entry) => entry.kind === "file")
    .map((entry) => ({ path: entry.path, size: entry.size }));

  console.log(files.length + " file(s) under /work");

  return {
    props: { files },
    note: files.length
      ? "Reading " + files.length + " file(s) back out of the sandbox."
      : "The sandbox is empty — run step 1 first.",
  };
}`;

export const REPORT_WIDGET_SOURCE = `
// Composed digest: three independent sections, each reading a file an earlier
// step produced. Not a chart and not a table — the point here is that one
// component can consume the whole run.
//
// Contract assumed (see live-scenarios/README.md):
//   props.tools.vfs.read({ path }) -> { content, size, ... }
//   props.files = [{ path: string, size: number }] | undefined
//   props.error = string | undefined
// Compile scope assumed: a bare \`React\` global only.
export default function RunReport({ tools, files, error }) {
  const { useState, useEffect } = React;
  const [repos, setRepos] = useState(null);
  const [top, setTop] = useState(null);
  const [note, setNote] = useState(null);
  const [runs, setRuns] = useState(null);
  const [problems, setProblems] = useState([]);
  const [phase, setPhase] = useState("loading");

  const manifest = Array.isArray(files) ? files : [];
  const paths = manifest.map((entry) => String(entry.path));
  const archives = paths.filter((path) => path.indexOf("repos/") === 0);
  // A stable primitive to key the effect on, so a re-render carrying an equal
  // but freshly-built array does not re-issue every read.
  const manifestKey = paths.join("|");

  useEffect(() => {
    if (!tools) {
      setProblems(["The panel did not pass a tools proxy, so nothing could be read."]);
      setPhase("ready");
      return undefined;
    }

    let live = true;
    const trouble = [];
    setPhase("loading");
    setProblems([]);

    const known = manifestKey ? manifestKey.split("|") : [];
    const notePaths = known
      .filter((path) => path.indexOf("notes/") === 0 && path.slice(-3) === ".md")
      .sort();

    const read = (path) => tools.vfs.read({ path }).then((file) => String(file.content));
    const fail = (label) => (err) => {
      trouble.push(label + ": " + (err && err.message ? err.message : String(err)));
    };

    const jobs = [];

    if (known.indexOf("repos.json") === -1) {
      setRepos(null);
    } else {
      jobs.push(
        read("repos.json").then((text) => {
          if (live) setRepos(JSON.parse(text));
        }, fail("repos.json")),
      );
    }

    if (known.indexOf("top.csv") === -1) {
      setTop(null);
    } else {
      jobs.push(
        read("top.csv").then((text) => {
          const rows = text
            .trim()
            .split("\\n")
            .filter(Boolean)
            .map((line) => {
              const cut = line.lastIndexOf(",");
              return { name: line.slice(0, cut), stars: Number(line.slice(cut + 1)) || 0 };
            });
          const stars = rows.reduce((sum, row) => sum + row.stars, 0);
          if (live) setTop({ rows: rows, stars: stars });
        }, fail("top.csv")),
      );
    }

    if (known.indexOf("runs.csv") === -1) {
      setRuns(null);
    } else {
      jobs.push(
        read("runs.csv").then((text) => {
          const lines = text.trim().split("\\n").filter(Boolean);
          if (live) setRuns({ count: lines.length, last: lines[lines.length - 1] || "" });
        }, fail("runs.csv")),
      );
    }

    if (notePaths.length === 0) {
      setNote(null);
    } else {
      const latest = notePaths[notePaths.length - 1];
      jobs.push(
        read(latest).then((text) => {
          if (live) setNote({ path: latest, count: notePaths.length, body: text });
        }, fail(latest)),
      );
    }

    Promise.all(jobs).then(() => {
      if (!live) return;
      setProblems(trouble);
      setPhase("ready");
    });

    return () => {
      live = false;
    };
  }, [tools, manifestKey]);

  // Plain render helpers rather than nested components: a component declared in
  // the body gets a new identity every render, which would remount the note
  // <pre> (and lose its scroll position) on every state change.
  const section = (title, path, content) => (
    <section className="min-w-0 border-t pt-3" key={path}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-medium text-foreground">{title}</h4>
        <span className="font-mono text-xs text-muted-foreground">{path}</span>
      </div>
      <div className="mt-1.5 min-w-0">{content}</div>
    </section>
  );

  const missing = (step) => (
    <p className="text-sm text-muted-foreground">
      Not in the sandbox yet — step {step} produces it.
    </p>
  );

  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-foreground">One run, read back</p>
        <p className="font-mono text-xs text-muted-foreground">
          {manifest.length} file(s) in /work
        </p>
      </div>

      {error ? (
        <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          <p className="text-sm font-medium text-foreground">The sandbox could not be listed</p>
          <p className="mt-1 break-words text-sm text-muted-foreground">{String(error)}</p>
        </div>
      ) : null}

      {phase === "loading" ? (
        <p className="mt-3 text-sm text-muted-foreground">Reading the sandbox…</p>
      ) : null}

      <div className="mt-3 flex min-w-0 flex-col gap-3">
        {section(
          "Fetched",
          "/work/repos.json",
          repos === null ? (
            missing(1)
          ) : (
            <p className="text-sm text-muted-foreground">
              <span className="text-brand">{repos.length}</span> repos, top one{" "}
              <span className="font-mono text-xs">
                {repos.length ? String(repos[0].name) : "—"}
              </span>
              .
            </p>
          ),
        )}

        {section(
          "Ranked by awk",
          "/work/top.csv",
          top === null ? (
            missing(2)
          ) : (
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                <span className="text-brand">{top.stars}</span> stars across{" "}
                <span className="text-brand">{top.rows.length}</span> repos.
              </p>
              <ol className="mt-1.5 min-w-0 text-xs text-muted-foreground">
                {top.rows.slice(0, 3).map((row, index) => (
                  <li className="flex min-w-0 gap-2 py-0.5" key={row.name + "-" + index}>
                    <span className="shrink-0 tabular-nums">{index + 1}.</span>
                    <span className="min-w-0 truncate font-mono" title={row.name}>
                      {row.name}
                    </span>
                    <span className="ml-auto shrink-0 font-mono tabular-nums">{row.stars}</span>
                  </li>
                ))}
              </ol>
            </div>
          ),
        )}

        {section(
          "Every pass, appended",
          "/work/runs.csv",
          runs === null ? (
            missing(2)
          ) : (
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                <span className="text-brand">{runs.count}</span> pass(es) recorded,{" "}
                <span className="text-brand">{archives.length}</span> account(s) archived
                under <span className="font-mono text-xs">/work/repos/</span>.
              </p>
              <p className="mt-1 min-w-0 truncate font-mono text-xs text-muted-foreground">
                last: {runs.last || "—"}
              </p>
            </div>
          ),
        )}

        {section(
          "Your note",
          "/work/notes/",
          note === null ? (
            missing(3)
          ) : (
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                <span className="text-brand">{note.count}</span> note(s); newest is{" "}
                <span className="font-mono text-xs">/work/{note.path}</span>.
              </p>
              <pre className="mt-1.5 max-h-32 min-w-0 overflow-auto rounded-lg border bg-muted/40 p-2 font-mono text-xs">
                {note.body}
              </pre>
            </div>
          ),
        )}
      </div>

      {problems.length > 0 ? (
        <ul className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-sm">
          {problems.map((problem, index) => (
            <li className="break-words" key={problem + "-" + index}>
              {problem}
            </li>
          ))}
        </ul>
      ) : null}

      <p className="mt-3 text-xs text-muted-foreground">
        Every number above came out of a file an earlier step wrote. Nothing on this panel
        is a fixture.
      </p>
    </div>
  );
}
`;
