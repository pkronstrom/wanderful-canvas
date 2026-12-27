export type Line = { sign: " " | "+" | "-"; text: string; before?: number; after?: number };
export type Hunk = { about: string; lines: Line[] };
/** `raw`: the lines of the patch about this file, as they are. */
export type Change = { name: string; from?: string; kind: "changed" | "new" | "deleted" | "renamed" | "binary"; hunks: Hunk[]; added: number; removed: number; raw: string };

/** A name after `---` and the like: without `a/` or `b/`, a time behind a tab, and quotes. */
function nameIn(text: string): string | undefined {
  const name = text.split("\t")[0]!.trim().replace(/^"(.*)"$/, "$1");
  return name === "/dev/null" ? undefined : name.replace(/^[ab]\//, "");
}

/** Reads what `git diff` and `diff -u` write. Lines count as the hunk says, so one that looks like a header is still a line. */
export function readDiff(text: string): Change[] {
  const rows = text.replaceAll("\r\n", "\n").split("\n");
  const found: Change[] = [];
  let now: (Change & { start: number }) | undefined;
  const open = (start: number, name = "") => { close(start); now = { name, kind: "changed", hunks: [], added: 0, removed: 0, raw: "", start }; };
  const close = (end: number) => {
    if (!now) return;
    const { start, ...change } = now;
    if (change.name) found.push({ ...change, raw: rows.slice(start, end).join("\n").trimEnd() });
    now = undefined;
  };
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at]!;
    if (row.startsWith("diff --git ")) open(at, / b\/(.+?)"?$/.exec(row)?.[1]);
    else if (row.startsWith("--- ") && rows[at + 1]?.startsWith("+++ ")) {
      // Without git, this is where a file begins.
      if (!now || now.hunks.length) open(at);
      const [before, after] = [nameIn(row.slice(4)), nameIn(rows[++at]!.slice(4))];
      now!.name = after ?? before ?? now!.name;
      if (!before) now!.kind = "new";
      if (!after) now!.kind = "deleted";
    } else if (!now) continue;
    else if (row.startsWith("new file")) now.kind = "new";
    else if (row.startsWith("deleted file")) now.kind = "deleted";
    else if (row.startsWith("rename from ")) { now.kind = "renamed"; now.from = row.slice(12); }
    else if (/^(Binary files |GIT binary patch)/.test(row)) now.kind = "binary";
    else if (row.startsWith("@@ ")) at = readHunk(rows, at, now);
  }
  close(rows.length);
  return found;
}

/** Gives the last row that belongs to the hunk. */
function readHunk(rows: string[], start: number, change: Change): number {
  const [, from, most = 1, to, more = 1, about = ""] = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(rows[start]!) ?? [];
  if (from === undefined) return start;
  let [before, after, left, right] = [Number(from), Number(to), Number(most), Number(more)];
  const lines: Line[] = [];
  let at = start;
  while ((left > 0 || right > 0) && at + 1 < rows.length) {
    const row = rows[at + 1]!;
    const sign = row[0] ?? " "; // editors take away the only space of an empty line
    if (sign === "\\") { at++; continue; }
    if (sign !== " " && sign !== "+" && sign !== "-") break;
    const line: Line = { sign, text: row.slice(1) };
    if (sign !== "+") { line.before = before++; left--; }
    if (sign !== "-") { line.after = after++; right--; }
    if (sign === "+") change.added++;
    if (sign === "-") change.removed++;
    lines.push(line);
    at++;
  }
  change.hunks.push({ about, lines });
  return at;
}

/** The first `most` lines, and what is left. A hunk that is cut goes on in the rest. */
export function firstLines(hunks: readonly Hunk[], most: number): { first: Hunk[]; rest: Hunk[] } {
  const first: Hunk[] = [];
  let left = most;
  for (const [at, one] of hunks.entries()) {
    if (one.lines.length > left) {
      const cut = left ? [{ ...one, lines: one.lines.slice(0, left) }] : [];
      return { first: [...first, ...cut], rest: [{ ...one, lines: one.lines.slice(left) }, ...hunks.slice(at + 1)] };
    }
    first.push(one);
    left -= one.lines.length;
  }
  return { first, rest: [] };
}
export const linesIn = (hunks: readonly Hunk[]) => hunks.reduce((sum, one) => sum + one.lines.length, 0);

const files = (count: number) => (count === 1 ? "1 file" : `${count.toLocaleString("en")} files`);
export const sumOf = (changes: readonly Change[]) => `${files(changes.length)}, ${changes.reduce((sum, one) => sum + one.added, 0).toLocaleString("en")} added, ${changes.reduce((sum, one) => sum + one.removed, 0).toLocaleString("en")} removed`;

/** What goes along with a question. Wanderful takes 20,000 characters, so more is cut here at the end of a line, and said. */
export function wordsFor(chosen: readonly Change[], most = 19_000): { label: string; text: string } {
  if (!chosen.length) return { label: "", text: "" };
  const text = chosen.map((one) => one.raw).join("\n");
  const label = chosen.length === 1 ? `changes in ${chosen[0]!.name}` : `changes in ${files(chosen.length)}`;
  if (text.length <= most) return { label, text };
  return { label: `the first part of the ${label}`, text: `${text.slice(0, Math.max(text.lastIndexOf("\n", most), 0) || most)}\n(cut here)` };
}
