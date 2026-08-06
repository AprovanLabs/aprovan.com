/**
 * The span model behind the Live panel's rail.
 *
 * The rail is the most persuasive thing on this site — `namespace.operation ·
 * status · ms`, with the milliseconds being the ones the call actually took —
 * so its data model is deliberately tiny and shared by every caller. A span is
 * opened before the work starts (`pending`, rendered with a pulsing dot) and
 * settled once, in place.
 *
 * `origin` is the one addition over the hero runner's original `CallEvent`: it
 * records whether a call came from the scenario's script or from the mounted
 * widget itself. That distinction is the whole point of scenarios 3 and 4 — a
 * component that keeps calling after it is on screen — and the panel shows it
 * rather than explaining it.
 */

/** Who made the call: the scenario script, or the widget that it mounted. */
export type SpanOrigin = "script" | "widget";

export interface Span {
  /** Monotonic across the page, so a settle can always find its own row. */
  id: number;
  /** `namespace.group.operation`, exactly as the caller wrote it. */
  operation: string;
  origin: SpanOrigin;
  status: "pending" | "ok" | "error";
  /** Wall-clock duration, filled in on settle. */
  ms?: number;
  /** Present for calls that crossed the network. */
  httpStatus?: number;
  /**
   * True when the call was answered from this tab's own response cache instead
   * of the network.
   *
   * The panel loops, and GitHub gives an anonymous visitor sixty requests an
   * hour — so a handle is fetched once and every later pass reads the stored
   * response. That is still a real call through the real proxy and the duration
   * is still measured, but a rail that showed it as `200 · 0 ms` without saying
   * why would be reporting a network round trip that did not happen.
   */
  cached?: boolean;
}

let sequence = 0;

/** Allocate a span id. Module-scoped so ids never collide between origins. */
export function nextSpanId(): number {
  sequence += 1;
  return sequence;
}

/**
 * Insert-or-replace by id, which is the only mutation the rail ever needs:
 * a caller opens a span, then settles the same id.
 */
export function mergeSpan(spans: readonly Span[], span: Span): Span[] {
  const index = spans.findIndex((existing) => existing.id === span.id);
  if (index === -1) return [...spans, span];
  const next = [...spans];
  next[index] = span;
  return next;
}
