/**
 * Scenario 1 — Call an API.
 *
 * The one scenario that must run with *no* WebAssembly loaded: it is a plain
 * `fetch` against api.github.com through the same dispatch table the hero uses
 * (`src/lib/registry.ts`), so the panel can answer a click before it has paid
 * for the 6.1 MB interpreter or the 13.5 MB compiler.
 *
 * That is why the script *declares* `/work/repos.json` in its return value
 * instead of calling `tools.vfs.write`: a write would need the interpreter.
 * The panel materialises `result.files` into the sandbox the moment the
 * interpreter first boots (i.e. when the visitor reaches scenario 2). See
 * ./README.md § "How the four steps share one sandbox".
 *
 * Both strings below are *text*. The script is evaluated as-is (plain ES2022,
 * no JSX, no TS — so it needs no compiler); the widget is compiled by
 * esbuild-wasm at mount time and is not type-checked by this package's `tsc`.
 */

/** Displayed and executed. Receives `tools` and `console` from the runner. */
export const FETCH_SCRIPT_SOURCE = `export default async function main({ username }) {
  const user = await tools.github.users.getByUsername({ username });
  const repos = await tools.github.repos.listForUser({
    username, per_page: 8, sort: "updated",
  });

  console.log(\`\${user.login} — \${user.public_repos} public repos\`);

  const rows = repos.map((repo) => ({
    name: repo.name,
    stars: repo.stargazers_count ?? 0,
  }));
  const body = JSON.stringify(rows, null, 2);

  return {
    // Steps 2–4 read this file. Declaring it rather than writing it is what
    // lets this step run before any WebAssembly has loaded.
    files: {
      "repos.json": body,
      // And one archive per handle. The panel's loop hands this script a
      // different account on every pass, so the directory grows instead of one
      // file being overwritten four times a minute.
      ["repos/" + username + ".json"]: body,
    },
    props: {
      title: \`\${user.login} — stars on recently updated repos\`,
      repos: rows,
      username,
    },
    note: \`\${rows.length} repos from api.github.com, archived as /work/repos/\${username}.json\`,
  };
}`;

export const FETCH_WIDGET_SOURCE = `
// Bar chart of the star counts step 1 fetched. Pure view: it renders
// \`props\` and calls no tools, which is why the panel may render this
// scenario's result without loading the compiler at all (manifest:
// needsCompiler = false).
//
// Contract assumed (see live-scenarios/README.md):
//   props.repos = [{ name: string, stars: number }] | undefined
//   props.error = string | undefined   // set when the script threw
// Compile scope assumed: a bare \`React\` global only.
export default function StarsChart({ title, repos, username, error }) {
  // No hooks: this component is a function of its props and nothing else.
  if (error) {
    return (
      <div className="min-w-0 rounded-xl border border-destructive/40 bg-destructive/10 p-4">
        <p className="text-sm font-medium text-foreground">GitHub did not answer</p>
        <p className="mt-1 break-words text-sm text-muted-foreground">{String(error)}</p>
        <p className="mt-2 text-xs text-muted-foreground">
          Nothing was written to <span className="font-mono">/work/repos.json</span>. The
          later steps will say so rather than invent rows.
        </p>
      </div>
    );
  }

  if (!Array.isArray(repos)) {
    return (
      <div className="min-w-0 rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        Calling <span className="font-mono">api.github.com</span>…
      </div>
    );
  }

  if (repos.length === 0) {
    return (
      <div className="min-w-0 rounded-xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">
          That account has no public repositories, so there is nothing to chart.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          <span className="font-mono">/work/repos.json</span> was still written — as an
          empty list.
        </p>
      </div>
    );
  }

  // Coerce so one malformed record cannot wreck every other bar's width.
  const rows = repos
    .map((repo) => ({
      name: String(repo && repo.name),
      stars: Number(repo && repo.stars) || 0,
    }))
    .sort((a, b) => b.stars - a.stars);
  const max = Math.max(1, ...rows.map((row) => row.stars));

  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <p className="truncate text-sm font-medium text-foreground" title={title}>
        {title || "Stars by repo"}
      </p>
      <div className="mt-3 flex min-w-0 flex-col gap-2">
        {rows.map((row, index) => (
          <div className="flex min-w-0 items-center gap-3" key={row.name + "-" + index}>
            <span
              className="w-24 shrink-0 truncate font-mono text-xs text-muted-foreground sm:w-36"
              title={row.name}
            >
              {row.name}
            </span>
            <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10">
              <span
                className="block h-full rounded-full bg-brand"
                style={{ width: (row.stars <= 0 ? 0 : (row.stars / max) * 100) + "%" }}
              />
            </span>
            <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums text-foreground">
              {row.stars}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Written to <span className="font-mono">/work/repos.json</span>, and kept as{" "}
        <span className="font-mono">/work/repos/{username || "…"}.json</span> — step 2
        ranks the first with awk, and the second pile is what grows as the panel loops.
      </p>
    </div>
  );
}
`;
