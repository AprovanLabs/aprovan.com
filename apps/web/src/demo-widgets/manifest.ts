/**
 * Typed manifest for the /demo widget fixtures.
 *
 * Each entry pairs a widget's compiled-at-runtime JSX source (see the
 * `*.source.ts` files in this folder) with the metadata an integrating stream
 * needs to list it, describe it, and mount it with sensible default props.
 *
 * `source` is deliberately typed as `string` — it is compiled by the demo
 * runtime (esbuild-wasm via @aprovan/patchwork), not by this package's own
 * `tsc`. See ./README.md for the compile-scope and `tools.*` contract every
 * source string assumes.
 */
import { FILE_BROWSER_SOURCE } from "./file-browser.source";
import { NOTE_WRITER_SOURCE } from "./note-writer.source";
import { REPO_STARS_CHART_SOURCE } from "./repo-stars-chart.source";

/** A tool namespace a widget calls through `props.tools`, e.g. "vfs". */
export type ToolNamespace = "vfs" | "sandbox";

export interface DemoWidgetManifestEntry {
  /** Stable identifier, used as the mount/route key. */
  id: string;
  /** Display title shown above the compiled widget. */
  title: string;
  /** One-line description of what the widget does. */
  description: string;
  /** Tool namespaces this widget calls through `props.tools`. Empty if none. */
  toolNamespaces: ToolNamespace[];
  /**
   * Props to mount the widget with by default, *excluding* `tools` — the
   * integrating stream always injects `tools` itself (see README.md); it is
   * not a "default" in the sense of sample data.
   */
  defaultProps: Record<string, unknown>;
  /** The widget's JSX source, ready to hand to the esbuild-wasm compiler. */
  source: string;
}

export const DEMO_WIDGETS: DemoWidgetManifestEntry[] = [
  {
    id: "file-browser",
    title: "File browser",
    description:
      "Lists a bashkit VFS directory and shows a file's contents on click.",
    toolNamespaces: ["vfs"],
    defaultProps: { initialPath: "/" },
    source: FILE_BROWSER_SOURCE,
  },
  {
    id: "repo-stars-chart",
    title: "Repo stars chart",
    description:
      "Horizontal bar chart of repo star counts, rendered from props alone.",
    toolNamespaces: [],
    defaultProps: {
      title: "Stars by repo",
      repos: [
        { name: "aprovan/registry", stars: 128 },
        { name: "aprovan/patchwork", stars: 64 },
        { name: "aprovan/native", stars: 41 },
        { name: "aprovan/ui", stars: 19 },
      ],
    },
    source: REPO_STARS_CHART_SOURCE,
  },
  {
    id: "note-writer",
    title: "Note writer",
    description:
      "Writes a file into the bashkit VFS and re-lists the directory to show the effect.",
    toolNamespaces: ["vfs"],
    defaultProps: { dir: "/notes" },
    source: NOTE_WRITER_SOURCE,
  },
];
