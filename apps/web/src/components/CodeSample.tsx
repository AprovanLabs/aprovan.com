/**
 * The hero code sample — the pitch, as code.
 *
 * Hand-tokenised rather than run through a highlighter: it is a fixed six-line
 * snippet, and a syntax-highlighting dependency would cost more bundle than
 * the whole rest of this page.
 *
 * Broken across short lines on purpose. The one-liner version overflows the
 * card on anything narrower than a desktop, and a horizontally clipped snippet
 * hides exactly the part that makes the point.
 */
const KW = "text-violet-600 dark:text-violet-400";
const NS = "text-sky-700 dark:text-sky-300";
const FN = "text-amber-700 dark:text-amber-300";
const STR = "text-emerald-700 dark:text-emerald-400";

export function CodeSample({ className = "" }: { className?: string }) {
  return (
    <figure className={className}>
      <pre className="overflow-x-auto rounded-xl border bg-muted/40 p-4 text-[0.8125rem] leading-relaxed sm:p-5 sm:text-sm">
        <code className="font-mono">
          <span className={KW}>const</span> prs = <span className={KW}>await</span>{" "}
          <span className={NS}>github</span>.<span className={NS}>pulls</span>.
          <span className={FN}>list</span>({"{"}
          {"\n"}
          {"  "}owner, repo, state: <span className={STR}>&quot;open&quot;</span>
          {"\n"}
          {"}"}){"\n"}
          {"\n"}
          <span className={KW}>for</span> (<span className={KW}>const</span> pr{" "}
          <span className={KW}>of</span> prs) {"{"}
          {"\n"}
          {"  "}
          <span className={KW}>await</span> <span className={NS}>linear</span>.
          <span className={NS}>issues</span>.<span className={FN}>create</span>({"{"}{" "}
          title: pr.title {"}"}){"\n"}
          {"}"}
        </code>
      </pre>
      <figcaption className="mt-2 text-xs text-muted-foreground">
        The model writes this. It runs in a sandbox that never holds a token.
      </figcaption>
    </figure>
  );
}
