/**
 * Widget source fixture: Repo stars chart.
 *
 * This is JSX *text*, compiled at runtime by the integrating stream (esbuild-wasm,
 * per @aprovan/patchwork@0.2.0) — not parsed or type-checked by this package's own
 * `tsc`. See ../README.md for the compile-scope contract this source assumes.
 */
export const REPO_STARS_CHART_SOURCE = `
// Horizontal bar chart of repo star counts. Purely presentational — takes its
// data as props, calls no tools. Bars are plain divs (no charting library).
//
// Contract assumed: props.repos = [{ name: string, stars: number }, ...]
// Compile scope assumed: a bare \`React\` global only (unused here, but the
// component is still written as a function so patchwork can mount it the same
// way as the other two widgets).
export default function RepoStarsChart({ repos, title }) {
  const heading = title || "Stars by repo";

  if (!Array.isArray(repos)) {
    return (
      <div className="rounded-xl border bg-card p-4 text-sm text-destructive">
        RepoStarsChart expects a "repos" array — got {typeof repos}.
      </div>
    );
  }

  if (repos.length === 0) {
    return (
      <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        No repos to chart yet.
      </div>
    );
  }

  // Coerce so one bad record (missing/NaN stars) can't wreck the whole bar
  // width calculation for every other row.
  const rows = repos
    .map((r) => ({ name: String(r && r.name), stars: Number(r && r.stars) || 0 }))
    .sort((a, b) => b.stars - a.stars);
  const max = Math.max(1, ...rows.map((r) => r.stars));

  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <p className="text-sm font-medium text-foreground">{heading}</p>
      <div className="mt-3 flex min-w-0 flex-col gap-2 overflow-x-auto">
        {rows.map((row, index) => {
          const pct = row.stars <= 0 ? 0 : (row.stars / max) * 100;
          return (
            <div className="flex min-w-0 items-center gap-3" key={row.name + "-" + index}>
              <span className="w-28 shrink-0 truncate font-mono text-xs text-muted-foreground sm:w-36" title={row.name}>
                {row.name}
              </span>
              <span className="h-2.5 min-w-[6rem] flex-1 overflow-hidden rounded-full bg-foreground/10">
                <span className="block h-full rounded-full bg-brand" style={{ width: pct + "%" }} />
              </span>
              <span className="w-10 shrink-0 text-right font-mono text-xs tabular-nums text-foreground">{row.stars}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
`;
