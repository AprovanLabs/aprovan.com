/**
 * The small shared pieces of the /demo layout.
 *
 * `min-w-0` on the pane is the load-bearing class: grid and flex children
 * default to `min-width: auto`, so a single long line of terminal output would
 * otherwise widen the track, then the grid, then the page — and the whole
 * document would scroll sideways on a phone. Every wide thing on this page
 * scrolls inside its own box instead.
 */
import type { ReactNode } from "react";

export function Pane({
  step,
  title,
  subtitle,
  actions,
  children,
}: {
  step: number;
  title: string;
  subtitle: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card">
      <header className="flex flex-wrap items-start gap-x-3 gap-y-2 border-b px-4 py-3">
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand text-[0.6875rem] font-semibold text-white">
          {step}
        </span>
        {/* A floor rather than `min-w-0`: without one the title column just
            keeps shrinking and the subtitle renders three words wide next to a
            fat button. With it, the actions wrap onto their own line first. */}
        <div className="min-w-[11rem] flex-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
      </header>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">{children}</div>
    </section>
  );
}

/** A read-only source listing. Scrolls in both axes inside its own box. */
export function Source({ children, className = "" }: { children: string; className?: string }) {
  return (
    <pre
      className={`max-h-72 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-[0.6875rem] leading-relaxed ${className}`}
    >
      <code>{children}</code>
    </pre>
  );
}

export function Button({
  children,
  onClick,
  disabled,
  variant = "default",
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "default" | "primary";
  type?: "button" | "submit";
}) {
  const tone =
    variant === "primary"
      ? "border-brand bg-brand text-white hover:bg-brand/90"
      : "hover:border-brand";
  return (
    <button
      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${tone}`}
      disabled={disabled}
      onClick={onClick}
      type={type}
    >
      {children}
    </button>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

export function ErrorBox({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
      <p className="text-xs font-medium text-destructive">{title}</p>
      <pre className="mt-1 max-h-40 overflow-auto font-mono text-[0.6875rem] leading-relaxed text-destructive/90">
        <code>{detail}</code>
      </pre>
    </div>
  );
}

/** Spinner-free loading line — a dot that pulses, and what is being fetched. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-brand" />
      {children}
    </p>
  );
}
