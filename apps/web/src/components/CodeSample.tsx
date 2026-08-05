/**
 * The hero code sample — the pitch, as code.
 *
 * Tokenised here rather than run through a highlighter: it is one fixed
 * snippet, and a syntax-highlighting dependency would cost more bundle than the
 * whole rest of this page. The palette is the same four colours the page has
 * always used (violet keywords, sky namespaces, amber calls, emerald strings),
 * with numbers and punctuation added because the snippet now has both.
 *
 * This component is deliberately inert — no state, no effects, no network. It
 * renders on the first paint and stays put, which makes it the layer everything
 * else in <LiveRunner> degrades back to.
 */
import { REPORT_SOURCE } from "../lib/report";

const KW = "text-violet-600 dark:text-violet-400";
const NS = "text-sky-700 dark:text-sky-300";
const FN = "text-amber-700 dark:text-amber-300";
const STR = "text-emerald-700 dark:text-emerald-400";
const NUM = "text-orange-700 dark:text-orange-300";
const PUNCT = "text-foreground/45";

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
]);

/** Roots injected into the sandbox — coloured like the namespaces they head. */
const ROOTS = new Set(["tools", "console"]);

type Kind = "str" | "ident" | "num" | "space" | "punct";

interface RawToken {
  text: string;
  kind: Kind;
}

/**
 * Alternation order matters: strings first (so a `.` inside one is not read as
 * a member access), then identifiers, numbers, whitespace, and finally a
 * single-character catch-all so the scan can never drop input. The concatenated
 * token text is therefore always exactly the source.
 */
const SCANNER =
  /(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_$][\w$]*)|(\d+(?:\.\d+)?)|(\s+)|([\s\S])/g;

function scan(source: string): RawToken[] {
  const tokens: RawToken[] = [];
  SCANNER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SCANNER.exec(source)) !== null) {
    if (match[1] !== undefined) tokens.push({ text: match[1], kind: "str" });
    else if (match[2] !== undefined)
      tokens.push({ text: match[2], kind: "ident" });
    else if (match[3] !== undefined) tokens.push({ text: match[3], kind: "num" });
    else if (match[4] !== undefined)
      tokens.push({ text: match[4], kind: "space" });
    else tokens.push({ text: match[5], kind: "punct" });
  }
  return tokens;
}

/** The nearest non-whitespace token in `step` direction, or undefined. */
function neighbour(
  tokens: RawToken[],
  index: number,
  step: 1 | -1,
): RawToken | undefined {
  for (let i = index + step; i >= 0 && i < tokens.length; i += step) {
    if (tokens[i].kind !== "space") return tokens[i];
  }
  return undefined;
}

function classify(tokens: RawToken[], index: number): string {
  const token = tokens[index];
  switch (token.kind) {
    case "str":
      return STR;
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

export function highlight(source: string) {
  const tokens = scan(source);
  return tokens.map((token, index) => ({
    text: token.text,
    className: classify(tokens, index),
  }));
}

export function CodeSample({ className = "" }: { className?: string }) {
  return (
    <pre
      className={`overflow-x-auto rounded-xl border bg-muted/40 p-4 text-[0.75rem] leading-relaxed sm:p-5 sm:text-[0.8125rem] ${className}`}
    >
      <code className="font-mono">
        {highlight(REPORT_SOURCE).map((token, index) =>
          token.className ? (
            <span className={token.className} key={index}>
              {token.text}
            </span>
          ) : (
            <span key={index}>{token.text}</span>
          ),
        )}
      </code>
    </pre>
  );
}
