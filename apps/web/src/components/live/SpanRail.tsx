/**
 * The span rail — the hero runner's call rows, kept verbatim.
 *
 * The row is exactly what `<LiveRunner>` shipped: a status dot, the namespace
 * in sky, the rest of the dotted path in the body colour, the HTTP status, and
 * a right-aligned tabular duration. Nothing about that rendering changed when
 * the panel absorbed it, because it was already the best thing on the page.
 *
 * What is new is the origin gutter. Calls a mounted widget made are marked and
 * tinted; calls the scenario's own script made are not. Those two things look
 * different so the visitor can see, without being told, that the component on
 * screen is still talking to the runtime after it was handed to them.
 */
import { useEffect, useRef } from "react";
import type { Span } from "./spans";

const DOT: Record<Span["status"], string> = {
  pending: "bg-muted-foreground/60 animate-pulse",
  ok: "bg-emerald-500",
  error: "bg-destructive",
};

function SpanRow({ span }: { span: Span }) {
  const [namespace, ...rest] = span.operation.split(".");
  const fromWidget = span.origin === "widget";
  return (
    <div
      className={`flex items-center gap-2 border-l-2 pl-2 font-mono text-[0.6875rem] leading-6 ${
        fromWidget ? "border-brand bg-brand/5" : "border-transparent"
      }`}
    >
      <span
        aria-hidden
        className={`size-1.5 shrink-0 rounded-full ${DOT[span.status]}`}
      />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-sky-700 dark:text-sky-300">{namespace}</span>
        <span className="text-foreground/45">.</span>
        {rest.join(".")}
      </span>
      {fromWidget ? (
        <span className="shrink-0 rounded-sm bg-brand/15 px-1 text-[0.625rem] font-medium text-brand">
          widget
        </span>
      ) : null}
      {/* A cached answer is a real call with a real duration, but no round
          trip. Saying so is the difference between a fast rail and a lying
          one. */}
      {span.cached ? (
        <span
          className="shrink-0 rounded-sm bg-muted px-1 text-[0.625rem] font-medium text-muted-foreground"
          title="Answered from this tab's response cache"
        >
          cached
        </span>
      ) : null}
      {span.httpStatus ? (
        <span
          className={`shrink-0 tabular-nums ${
            span.status === "error" ? "text-destructive" : "text-muted-foreground"
          }`}
        >
          {span.httpStatus}
        </span>
      ) : null}
      <span className="w-14 shrink-0 text-right tabular-nums text-muted-foreground">
        {span.ms === undefined ? "…" : `${span.ms} ms`}
      </span>
    </div>
  );
}

/**
 * The rail is always mounted, even with nothing in it — it is a fixture of the
 * panel rather than a result, and a rail that appears and disappears makes the
 * layout jump on every scenario change.
 */
export function SpanRail({ spans }: { spans: readonly Span[] }) {
  const scrollback = useRef<HTMLDivElement>(null);

  // The rail accumulates for the whole session, so by scenario 4 the newest
  // call — usually the one the visitor just caused — is below the fold of a
  // fixed-height box. Follow it.
  useEffect(() => {
    const node = scrollback.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [spans.length]);

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[0.6875rem] font-medium text-muted-foreground">
        <span>Calls</span>
        {spans.length > 0 ? (
          <span className="tabular-nums">{spans.length}</span>
        ) : null}
      </div>
      {/* Exactly five rows at `leading-6`, then it scrolls. A cap on a whole
          number of rows reads as a decision; 6.67 rows reads as a clipped box.
          `tabIndex` keeps the scrollback reachable without a pointer. */}
      <div
        className="mt-1 max-h-[7.5rem] min-w-0 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        ref={scrollback}
        tabIndex={0}
      >
        {spans.length === 0 ? (
          <p className="py-1 font-mono text-[0.6875rem] leading-6 text-muted-foreground">
            No calls yet.
          </p>
        ) : (
          spans.map((span) => <SpanRow key={span.id} span={span} />)
        )}
      </div>
    </div>
  );
}
