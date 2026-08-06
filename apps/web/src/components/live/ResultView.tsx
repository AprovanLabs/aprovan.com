/**
 * The result of a scenario whose widget has not been compiled.
 *
 * There is exactly one such scenario, and the manifest names it:
 * `needsCompiler: false` on step 1, because its widget is a pure function of
 * props and calls nothing. Pulling 13.5 MB of esbuild WebAssembly to draw a bar
 * chart from data the page already holds would blow the only hard budget this
 * page has, so the first result is drawn here — with `<LiveRunner>`'s own bar
 * chart, unchanged — and the Component tab offers to compile it for real.
 *
 * That is the line: the *data* is never invented, and the panel never says a
 * widget was compiled when it was not. Which renderer drew a bar is a fact
 * about this page's bundle budget, not a claim about the product.
 */
import { AlertTriangle } from "lucide-react";
import type { ChartSpec } from "../../lib/report";

interface Chart {
  title: string;
  rows: Array<{ label: string; value: number }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Coax a chart out of whatever the scenario script returned.
 *
 * Four shapes, because the scenario stream owns the scripts and a fallback
 * renderer should not dictate their return values: step 1's `repos`/`stars`
 * list, the hero's `{ chart }` envelope, explicit rows, and parallel
 * `labels`/`values` arrays. Anything else falls through to the data view, which
 * is honest about showing raw output rather than inventing a visual for it.
 */
export function toChart(value: unknown): Chart | null {
  if (!isRecord(value)) return null;
  const title = typeof value["title"] === "string" ? value["title"] : "";

  const repos = value["repos"];
  if (Array.isArray(repos)) {
    return {
      title,
      rows: repos.filter(isRecord).map((repo) => ({
        label: String(repo["name"] ?? repo["label"] ?? ""),
        value: Number(repo["stars"] ?? repo["stargazers_count"] ?? repo["value"] ?? 0),
      })),
    };
  }

  const chart = value["chart"];
  if (isRecord(chart) && Array.isArray(chart["labels"])) {
    const spec = chart as unknown as ChartSpec;
    const values = spec.series?.[0]?.values ?? [];
    return {
      title: spec.title ?? title,
      rows: spec.labels.map((label, index) => ({
        label: String(label),
        value: Number(values[index] ?? 0),
      })),
    };
  }

  const rows = value["rows"];
  if (Array.isArray(rows) && rows.every(isRecord)) {
    return {
      title,
      rows: rows.map((row) => ({
        label: String(row["label"] ?? row["name"] ?? ""),
        value: Number(row["value"] ?? row["count"] ?? row["stars"] ?? 0),
      })),
    };
  }

  const labels = value["labels"];
  const values = value["values"];
  if (Array.isArray(labels) && Array.isArray(values)) {
    return {
      title,
      rows: labels.map((label, index) => ({
        label: String(label),
        value: Number(values[index] ?? 0),
      })),
    };
  }

  return null;
}

/** The hero runner's bar chart, moved here verbatim. */
export function BarChart({ chart }: { chart: Chart }) {
  const max = Math.max(1, ...chart.rows.map((row) => row.value));
  return (
    <figure className="min-w-0">
      {chart.title ? (
        <figcaption className="truncate text-[0.6875rem] text-muted-foreground">
          {chart.title}
        </figcaption>
      ) : null}
      <div className="mt-2 flex flex-col gap-1.5">
        {chart.rows.map((row, index) => (
          <div className="flex min-w-0 items-center gap-2" key={`${row.label}-${index}`}>
            <span
              className="w-24 shrink-0 truncate font-mono text-[0.6875rem] text-muted-foreground sm:w-32"
              title={row.label}
            >
              {row.label}
            </span>
            <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10">
              <span
                className="block h-full rounded-full bg-brand"
                style={{ width: `${row.value <= 0 ? 0 : (row.value / max) * 100}%` }}
              />
            </span>
            <span className="w-10 shrink-0 text-right font-mono text-[0.6875rem] tabular-nums">
              {row.value}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

/**
 * The uncompiled result.
 *
 * `props.error` is the manifest's failure channel: the panel hands a failed
 * script's message to the widget rather than swallowing it, and the uncompiled
 * path has to honour the same contract or a rate-limited visitor would see an
 * empty box.
 */
export function ResultView({
  props,
  pending,
}: {
  props: Record<string, unknown>;
  pending: boolean;
}) {
  const error = props["error"];
  if (typeof error === "string" && error) {
    return (
      <p className="flex min-w-0 items-start gap-2 text-xs">
        <AlertTriangle aria-hidden className="mt-px size-3.5 shrink-0 text-destructive" />
        <span className="min-w-0">{error}</span>
      </p>
    );
  }

  const chart = toChart(props);
  if (chart && chart.rows.length > 0) return <BarChart chart={chart} />;

  if (pending) {
    return (
      <p className="text-xs text-muted-foreground">Calling api.github.com…</p>
    );
  }

  return (
    <pre className="max-h-56 min-w-0 overflow-auto font-mono text-[0.6875rem] leading-relaxed">
      <code>{JSON.stringify(props, null, 2)}</code>
    </pre>
  );
}
