/**
 * The script the hero shows, and the script the hero runs.
 *
 * REPORT_SOURCE is what the visitor reads; `report()` below is what executes.
 * They are kept character-identical on purpose — if you edit one, edit the
 * other. (Deriving the display from `report.toString()` was the alternative and
 * it loses: the production build minifies, so the visitor would be shown
 * mangled identifiers.)
 */
import type { Tools } from "./registry";

export interface ChartSeries {
  label: string;
  values: number[];
}

export interface ChartSpec {
  type: "bar";
  title: string;
  labels: string[];
  series: ChartSeries[];
}

export interface ReportResult {
  chart: ChartSpec;
}

export interface ReportConsole {
  log: (message: string) => void;
}

export const REPORT_SOURCE = `export default async function report({ username }) {
  const user = await tools.github.users.getByUsername({ username });
  const repos = await tools.github.repos.listForUser({
    username, per_page: 6, sort: "updated",
  });

  console.log(\`\${user.login} has \${user.public_repos} public repos\`);

  return {
    chart: {
      type: "bar",
      title: \`\${user.login} — stars on recently updated repos\`,
      labels: repos.map((r) => r.name),
      series: [
        { label: "stars", values: repos.map((r) => r.stargazers_count ?? 0) },
      ],
    },
  };
}`;

/**
 * `tools` and `console` arrive as parameters rather than globals so the body is
 * the same text as REPORT_SOURCE: in the product they are injected into the
 * sandbox the same way, and `console` is captured rather than written to the
 * browser's own console.
 */
export default async function report(
  { username }: { username: string },
  tools: Tools,
  console: ReportConsole,
): Promise<ReportResult> {
  const user = await tools.github.users.getByUsername({ username });
  const repos = await tools.github.repos.listForUser({
    username, per_page: 6, sort: "updated",
  });

  console.log(`${user.login} has ${user.public_repos} public repos`);

  return {
    chart: {
      type: "bar",
      title: `${user.login} — stars on recently updated repos`,
      labels: repos.map((r) => r.name),
      series: [
        { label: "stars", values: repos.map((r) => r.stargazers_count ?? 0) },
      ],
    },
  };
}
