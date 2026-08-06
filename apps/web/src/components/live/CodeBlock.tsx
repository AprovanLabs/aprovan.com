/**
 * The panel's code listings — the hero's code-block treatment, kept and grown.
 *
 * The tokeniser below is the one `<CodeSample>` shipped with at launch, moved
 * here when the standalone snippet was folded into the Live panel. It is
 * hand-rolled rather than a highlighter dependency for the same reason it
 * always was: this page shows a handful of short listings, and a
 * syntax-highlighting package would cost more bundle than the whole rest of the
 * hero. The palette is unchanged — violet keywords, sky namespaces, amber
 * calls, emerald strings, orange numbers.
 *
 * Two things were added when the script became a permanent fixture of the panel
 * rather than a collapsed tab, and both exist to answer one question a
 * first-time visitor has: *which part of this is the tool call?*
 *
 *   1. **`tools.*` chains are chipped.** {@link markToolChains} walks the token
 *      stream and flags every token from a `tools` root through the end of its
 *      member chain. Those tokens keep their syntax colour and gain a brand
 *      wash, so `tools.github.users.getByUsername` reads as one object on the
 *      line instead of four dotted identifiers.
 *   2. **The listing is line-addressable.** Tokens are split on newlines into
 *      rows so the panel can point at one, and {@link toolCallLines} maps
 *      `namespace.procedure` to the row its call site is on. That is what lets
 *      the executing line light up as spans arrive — the highlight is derived
 *      from a real in-flight call, not from a timer pretending to step through
 *      the source.
 *
 * The block is height-capped and scrolls in both axes inside its own box, so a
 * long line of JSX cannot widen the grid track and scroll the whole document
 * sideways on a phone.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

const KW = "text-violet-600 dark:text-violet-400";
const NS = "text-sky-700 dark:text-sky-300";
const FN = "text-amber-700 dark:text-amber-300";
const STR = "text-emerald-700 dark:text-emerald-400";
const NUM = "text-orange-700 dark:text-orange-300";
const PUNCT = "text-foreground/45";
const CMT = "text-muted-foreground/70 italic";

const KEYWORDS = new Set([
  "export",
  "default",
  "async",
  "function",
  "await",
  "const",
  "let",
  "return",
  "new",
  "for",
  "of",
  "if",
  "else",
  "null",
  "undefined",
  "true",
  "false",
  "typeof",
  "try",
  "catch",
]);

/** Roots injected into the sandbox — coloured like the namespaces they head. */
const ROOTS = new Set(["tools", "console"]);

/** The one root whose member chains are the point of the whole listing. */
const TOOL_ROOT = "tools";

type Kind = "str" | "comment" | "ident" | "num" | "space" | "punct";

interface RawToken {
  text: string;
  kind: Kind;
}

/**
 * Alternation order matters: strings first (so a `//` inside `"https://…"` is
 * not read as a comment, and a `.` inside one is not read as a member access),
 * then comments, identifiers, numbers, whitespace, and finally a
 * single-character catch-all so the scan can never drop input. The concatenated
 * token text is therefore always exactly the source.
 *
 * Comments earn their own kind rather than falling through to identifiers
 * because these sources explain themselves in prose that mentions `tools` —
 * without this, the word "tools" in a sentence gets the same brand chip as an
 * actual call site, which is precisely the distinction the chip exists to draw.
 */
const SCANNER =
  /(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|([A-Za-z_$][\w$]*)|(\d+(?:\.\d+)?)|(\s+)|([\s\S])/g;

function scan(source: string): RawToken[] {
  const tokens: RawToken[] = [];
  SCANNER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SCANNER.exec(source)) !== null) {
    if (match[1] !== undefined) tokens.push({ text: match[1], kind: "str" });
    else if (match[2] !== undefined)
      tokens.push({ text: match[2], kind: "comment" });
    else if (match[3] !== undefined)
      tokens.push({ text: match[3], kind: "ident" });
    else if (match[4] !== undefined) tokens.push({ text: match[4], kind: "num" });
    else if (match[5] !== undefined)
      tokens.push({ text: match[5], kind: "space" });
    else tokens.push({ text: match[6], kind: "punct" });
  }
  return tokens;
}

/** The index of the nearest non-whitespace token in `step` direction, or -1. */
function neighbourIndex(
  tokens: RawToken[],
  index: number,
  step: 1 | -1,
): number {
  for (let i = index + step; i >= 0 && i < tokens.length; i += step) {
    if (tokens[i].kind !== "space") return i;
  }
  return -1;
}

/** The nearest non-whitespace token in `step` direction, or undefined. */
function neighbour(
  tokens: RawToken[],
  index: number,
  step: 1 | -1,
): RawToken | undefined {
  const found = neighbourIndex(tokens, index, step);
  return found === -1 ? undefined : tokens[found];
}

function classify(tokens: RawToken[], index: number): string {
  const token = tokens[index];
  switch (token.kind) {
    case "str":
      return STR;
    case "comment":
      return CMT;
    case "num":
      return NUM;
    case "punct":
      return PUNCT;
    case "space":
      return "";
    case "ident": {
      if (KEYWORDS.has(token.text)) return KW;
      const next = neighbour(tokens, index, 1);
      // `foo(` is a call, wherever it appears.
      if (next?.text === "(") return FN;
      const previous = neighbour(tokens, index, -1);
      // `a.b` — a member that is not being called reads as namespace/property.
      if (previous?.text === ".") return NS;
      if (ROOTS.has(token.text)) return NS;
      return "";
    }
  }
}

/**
 * Flag every token that belongs to a `tools.a.b.c` member chain.
 *
 * A chain starts at an identifier `tools` that is not itself a member of
 * something else (so `foo.tools` is not one) and runs for as long as the next
 * two non-space tokens are a dot and an identifier. Whitespace *inside* the
 * chain is flagged too, which is what makes the wash render as one continuous
 * highlight rather than a row of separate chips.
 */
function markToolChains(tokens: RawToken[]): boolean[] {
  const flags = new Array<boolean>(tokens.length).fill(false);
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].kind !== "ident" || tokens[i].text !== TOOL_ROOT) continue;
    if (neighbour(tokens, i, -1)?.text === ".") continue;

    let end = i;
    for (;;) {
      const dot = neighbourIndex(tokens, end, 1);
      if (dot === -1 || tokens[dot].text !== ".") break;
      const member = neighbourIndex(tokens, dot, 1);
      if (member === -1 || tokens[member].kind !== "ident") break;
      end = member;
    }
    for (let k = i; k <= end; k += 1) flags[k] = true;
    i = end;
  }
  return flags;
}

/**
 * `namespace.procedure` → zero-based line index of its call site.
 *
 * Only chains of at least two members after the root are recorded, because that
 * is what a dispatch is: `tools.github.users.getByUsername` dispatches
 * `github` / `users.getByUsername`, which the rail reports as
 * `github.users.getByUsername`. The first chain wins when a source calls the
 * same operation twice; pointing at the first of two identical lines is a
 * smaller lie than pointing at neither.
 */
export function toolCallLines(source: string): Map<string, number> {
  const lines = source.split("\n");
  const found = new Map<string, number>();
  for (let index = 0; index < lines.length; index += 1) {
    const tokens = scan(lines[index]);
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].kind !== "ident" || tokens[i].text !== TOOL_ROOT) continue;
      if (neighbour(tokens, i, -1)?.text === ".") continue;
      const members: string[] = [];
      let cursor = i;
      for (;;) {
        const dot = neighbourIndex(tokens, cursor, 1);
        if (dot === -1 || tokens[dot].text !== ".") break;
        const member = neighbourIndex(tokens, dot, 1);
        if (member === -1 || tokens[member].kind !== "ident") break;
        members.push(tokens[member].text);
        cursor = member;
      }
      if (members.length >= 2) {
        const operation = members.join(".");
        if (!found.has(operation)) found.set(operation, index);
      }
      i = cursor;
    }
  }
  return found;
}

export interface Piece {
  text: string;
  className: string;
  /** Part of a `tools.*` member chain. */
  tool: boolean;
}

/**
 * The source as rows of coloured pieces. A token that spans a newline (a run of
 * whitespace, or a multi-line template literal) is split across rows carrying
 * the same classification, so the concatenation of every row is still exactly
 * the source.
 */
export function highlightLines(source: string): Piece[][] {
  const tokens = scan(source);
  const tools = markToolChains(tokens);
  const rows: Piece[][] = [[]];
  for (let index = 0; index < tokens.length; index += 1) {
    const className = classify(tokens, index);
    const parts = tokens[index].text.split("\n");
    for (let part = 0; part < parts.length; part += 1) {
      if (part > 0) rows.push([]);
      if (parts[part] !== "") {
        rows[rows.length - 1].push({
          text: parts[part],
          className,
          tool: tools[index],
        });
      }
    }
  }
  return rows;
}

function Row({
  pieces,
  number,
  active,
}: {
  pieces: Piece[];
  number: number;
  active: boolean;
}) {
  return (
    <div
      className={`flex min-w-0 gap-3 ${active ? "bg-brand/10" : ""}`}
      // An inset rule rather than a border: the `tools.*` chips are already a
      // brand wash, so a tint alone does not read as "this line is running".
      // Inset shadow costs no layout, which matters inside a `<pre>` whose
      // columns must stay aligned.
      style={active ? { boxShadow: "inset 2px 0 0 0 var(--brand)" } : undefined}
      {...(active ? { "data-active-line": "true" } : {})}
    >
      <span
        aria-hidden
        className={`sticky left-0 w-6 shrink-0 select-none bg-muted/40 pr-1 text-right tabular-nums ${
          active ? "font-medium text-brand" : "text-muted-foreground/40"
        }`}
      >
        {number}
      </span>
      <span className="min-w-0 whitespace-pre">
        {pieces.length === 0 ? " " : null}
        {pieces.map((piece, index) => (
          <span
            className={
              piece.tool
                ? `rounded-[2px] bg-brand/15 font-semibold ${piece.className}`
                : piece.className
            }
            key={index}
          >
            {piece.text}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * A listing.
 *
 * `activeLine` is a zero-based row index, or null. The panel derives it from
 * the newest in-flight span's operation via {@link toolCallLines}, so the
 * highlight only ever sits on a line whose call is genuinely running.
 */
export function CodeBlock({
  source,
  className = "",
  activeLine = null,
  collapsedClass = "max-h-40",
  expandedClass = "max-h-[26rem]",
  expandable = false,
  label,
  trailing,
}: {
  source: string;
  className?: string;
  activeLine?: number | null;
  collapsedClass?: string;
  expandedClass?: string;
  expandable?: boolean;
  /** Rendered at the left of the header strip. Omit for a bare block. */
  label?: ReactNode;
  /** Rendered at the right of the header strip. */
  trailing?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const box = useRef<HTMLPreElement>(null);
  const rows = highlightLines(source);
  const cap = expanded ? expandedClass : collapsedClass;

  // Follow the executing line. The block is height-capped, so on the longer
  // sources the highlighted row is usually below the fold — a highlight nobody
  // can see is not a highlight. `scrollIntoView` would scroll the *page*, so
  // the offset is applied to the box's own scrollTop instead, measured from
  // rects rather than `offsetTop`: the rows have no positioned ancestor inside
  // the block, so `offsetTop` is relative to somewhere up the document and
  // pins the listing to the bottom.
  useEffect(() => {
    const node = box.current;
    if (!node || activeLine === null) return;
    const row = node.querySelector<HTMLElement>("[data-active-line]");
    if (!row) return;
    const offset =
      row.getBoundingClientRect().top -
      node.getBoundingClientRect().top +
      node.scrollTop;
    node.scrollTo({
      top: Math.max(0, offset - node.clientHeight / 2 + row.clientHeight / 2),
      behavior: "auto",
    });
  }, [activeLine, expanded]);

  const listing = (
    <pre
      className={`${cap} min-w-0 overflow-auto bg-muted/40 p-2.5 text-[0.6875rem] leading-5`}
      id={id}
      ref={box}
    >
      <code className="block font-mono">
        {rows.map((pieces, index) => (
          <Row
            active={activeLine === index}
            key={index}
            number={index + 1}
            pieces={pieces}
          />
        ))}
      </code>
    </pre>
  );

  if (!label && !trailing && !expandable) {
    return (
      <div className={`min-w-0 overflow-hidden rounded-lg border ${className}`}>
        {listing}
      </div>
    );
  }

  return (
    <div className={`min-w-0 overflow-hidden rounded-lg border ${className}`}>
      <div className="flex min-w-0 items-center gap-2 border-b bg-muted/60 px-2.5 py-1 text-[0.6875rem] text-muted-foreground">
        <span className="min-w-0 truncate">{label}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {trailing}
          {expandable ? (
            <button
              aria-controls={id}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition-colors hover:border-brand hover:text-foreground"
              onClick={() => setExpanded((value) => !value)}
              type="button"
            >
              <ChevronDown
                aria-hidden
                className={`size-3 transition-transform ${expanded ? "rotate-180" : ""}`}
              />
              {expanded ? "Less" : "More"}
            </button>
          ) : null}
        </span>
      </div>
      {listing}
    </div>
  );
}
