/** Lines `from` up to `to` of the text before became `lines`. */
type Hunk = { from: number; to: number; lines: string[] };

/** Above this many line pairs, everything between the first and the last change counts as one. */
const MAX_PAIRS = 4_000_000;

function hunksOf(before: string[], after: string[]): Hunk[] {
  let start = 0, a = before.length, b = after.length;
  while (start < a && start < b && before[start] === after[start]) start++;
  while (a > start && b > start && before[a - 1] === after[b - 1]) a--, b--;
  if (a === start && b === start) return [];
  const h = a - start, w = b - start;
  if (!h || !w || h * w > MAX_PAIRS) return [{ from: start, to: a, lines: after.slice(start, b) }];
  // How many lines can stay from here to the end.
  const kept = new Uint32Array((h + 1) * (w + 1));
  for (let i = h - 1; i >= 0; i--)
    for (let j = w - 1; j >= 0; j--)
      kept[i * (w + 1) + j] = before[start + i] === after[start + j] ? kept[(i + 1) * (w + 1) + j + 1]! + 1 : Math.max(kept[(i + 1) * (w + 1) + j]!, kept[i * (w + 1) + j + 1]!);
  const hunks: Hunk[] = [];
  let open: Hunk | undefined;
  for (let i = 0, j = 0; i < h || j < w; ) {
    if (i < h && j < w && before[start + i] === after[start + j]) {
      open = undefined;
      i++, j++;
      continue;
    }
    if (!open) hunks.push((open = { from: start + i, to: start + i, lines: [] }));
    if (j >= w || (i < h && kept[(i + 1) * (w + 1) + j]! >= kept[i * (w + 1) + j + 1]!)) open.to = start + ++i;
    else open.lines.push(after[start + j++]!);
  }
  return hunks;
}

const same = (a: Hunk, b: Hunk) => a.from === b.from && a.to === b.to && a.lines.join("\n") === b.lines.join("\n");
const clash = (a: Hunk, b: Hunk) => (a.from < b.to && b.from < a.to) || (a.from === b.from && a.to === b.to);

/** Two changes of one text put together, or nothing when both changed the same lines in different ways. */
export function merge(base: string, one: string, other: string): string | undefined {
  if (one === other || other === base) return one;
  if (one === base) return other;
  const lines = base.split("\n");
  const mine = hunksOf(lines, one.split("\n")), theirs = hunksOf(lines, other.split("\n"));
  const added = theirs.filter((hunk) => !mine.some((has) => same(has, hunk)));
  if (added.some((hunk) => mine.some((has) => clash(has, hunk)))) return undefined;
  for (const { from, to, lines: put } of [...mine, ...added].sort((a, b) => b.from - a.from || b.to - a.to)) lines.splice(from, to - from, ...put);
  return lines.join("\n");
}

/** Where a place in a text is after the text changed. */
export function follow(before: string, after: string, at: number): number {
  const old = before.split("\n");
  const starts = [0];
  for (const line of old) starts.push(starts.at(-1)! + line.length + 1);
  let moved = at;
  for (const { from, to, lines } of hunksOf(old, after.split("\n"))) {
    if (starts[from]! > at) break;
    const size = lines.reduce((sum, line) => sum + line.length + 1, 0);
    // Inside what changed, it stays as near as it can.
    if (starts[to]! > at) return Math.min(after.length, moved - (at - starts[from]!) + Math.min(at - starts[from]!, Math.max(0, size - 1)));
    moved += size - (starts[to]! - starts[from]!);
  }
  return Math.max(0, Math.min(after.length, moved));
}

/** The changed lines for an agent: `-` was there, `+` is there now. */
export function changedLines(before: string, after: string): string {
  const old = before.split("\n");
  return hunksOf(old, after.split("\n"))
    .map(({ from, to, lines }) => [`Line ${from + 1}:`, ...old.slice(from, to).map((line) => `- ${line}`), ...lines.map((line) => `+ ${line}`)].join("\n"))
    .join("\n");
}
