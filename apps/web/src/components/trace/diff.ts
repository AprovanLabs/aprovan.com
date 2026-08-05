/**
 * A minimal line diff.
 *
 * This exists instead of a diff dependency because the payload budget of a
 * marketing page is real and the requirement is narrow: two runs of one prompt,
 * a few hundred lines each, rendered side by nothing. Classic LCS is O(n·m) in
 * time and space, which is fine at that size and falls back gracefully above it.
 *
 * The affordance it powers is the point of the whole trace viewer: two runs of
 * the same prompt produce different code, and "the model is non-deterministic"
 * only means something to a viewer who can see *which lines* moved.
 */

export type DiffKind = "same" | "add" | "del";

export interface DiffLine {
  kind: DiffKind;
  text: string;
  /** 1-based line number in the previous run, when the line exists there. */
  oldNumber?: number;
  /** 1-based line number in the current run, when the line exists there. */
  newNumber?: number;
}

export interface DiffStats {
  added: number;
  removed: number;
  unchanged: number;
  /** True when the inputs were too large to diff and we bailed to a summary. */
  truncated: boolean;
}

export interface DiffResult {
  lines: DiffLine[];
  stats: DiffStats;
}

/** Above this many lines on either side, LCS is abandoned. */
const MAX_LINES = 1200;

function splitLines(source: string): string[] {
  if (source === "") return [];
  return source.replace(/\r\n/gu, "\n").split("\n");
}

/**
 * Diff `previous` against `next`, line by line.
 *
 * @returns Lines in output order: `same` and `del` lines carry `oldNumber`,
 *   `same` and `add` lines carry `newNumber`.
 */
export function diffLines(previous: string, next: string): DiffResult {
  const a = splitLines(previous);
  const b = splitLines(next);

  if (a.length > MAX_LINES || b.length > MAX_LINES) {
    return {
      lines: [
        ...a.map((text, index) => ({ kind: "del" as const, text, oldNumber: index + 1 })),
        ...b.map((text, index) => ({ kind: "add" as const, text, newNumber: index + 1 })),
      ],
      stats: { added: b.length, removed: a.length, unchanged: 0, truncated: true },
    };
  }

  // lcs[i][j] = length of the longest common subsequence of a[i:] and b[j:].
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  let i = 0;
  let j = 0;

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: "same", text: a[i]!, oldNumber: i + 1, newNumber: j + 1 });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      lines.push({ kind: "del", text: a[i]!, oldNumber: i + 1 });
      removed += 1;
      i += 1;
    } else {
      lines.push({ kind: "add", text: b[j]!, newNumber: j + 1 });
      added += 1;
      j += 1;
    }
  }
  while (i < a.length) {
    lines.push({ kind: "del", text: a[i]!, oldNumber: i + 1 });
    removed += 1;
    i += 1;
  }
  while (j < b.length) {
    lines.push({ kind: "add", text: b[j]!, newNumber: j + 1 });
    added += 1;
    j += 1;
  }

  return { lines, stats: { added, removed, unchanged, truncated: false } };
}
