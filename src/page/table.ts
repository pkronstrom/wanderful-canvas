/** A CSV or TSV file as rows of cells. */
export type Table = { between: string; head: string[]; rows: string[][] };

/** Splits by what stands between cells, minding quotes. A quote opens a cell only at its start. Nothing when one is never closed. */
function cells(text: string, between: string, most = Infinity): string[][] | undefined {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const end = () => { row.push(cell); cell = ""; };
  const line = () => { end(); if (row.length > 1 || row[0]!.trim()) rows.push(row); row = []; };
  for (let at = 0; at < text.length && rows.length < most; at++) {
    const one = text[at]!;
    if (quoted) {
      if (one !== '"') cell += one;
      else if (text[at + 1] === '"') cell += text[++at];
      else quoted = false;
    } else if (one === '"' && !cell.trim()) { cell = ""; quoted = true; }
    else if (one === between) end();
    else if (one === "\n" || one === "\r") { if (one === "\r" && text[at + 1] === "\n") at++; line(); }
    else cell += one;
  }
  if (quoted) return undefined;
  if (rows.length < most && (cell || row.length)) line();
  return rows;
}

/** Nothing when this is not a table: fewer than two columns, or no row below the names. */
export function readTable(text: string, tabs = false): Table | undefined {
  const words = text.replace(/^\uFEFF/, "");
  // The one that gives the most columns that most of the first rows agree on.
  const agree = (between: string) => {
    const widths = cells(words, between, 20)?.map((row) => row.length) ?? [];
    return widths.length && widths[0]! > 1 ? widths[0]! * (widths.filter((width) => width === widths[0]).length / widths.length) : 0;
  };
  const between = tabs && agree("\t") ? "\t" : [",", ";", "\t", "|"].map((one) => ({ one, fits: agree(one) })).sort((a, b) => b.fits - a.fits)[0]!;
  const mark = typeof between === "string" ? between : between.fits ? between.one : undefined;
  if (!mark) return undefined;
  const all = cells(words, mark);
  if (!all || all.length < 2) return undefined;
  const width = all.reduce((most, row) => Math.max(most, row.length), 0);
  const even = (row: string[]) => Array.from({ length: width }, (_, at) => (row[at] ?? "").trim());
  return { between: mark, head: even(all[0]!).map((name, at) => name || `Column ${at + 1}`), rows: all.slice(1).map(even) };
}

const bare = (text: string) => text.replace(/[\s\u00A0\u202F'’]/g, "").replace(/^[€$£]|[€$£%]$/g, "").replace(/^[\u2212–]/, "-");
/** Numbers with a dot before the decimals, and those with a comma. The other mark parts thousands. */
const DOT = /^[-+]?(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)?(?:\.\d*)?(?:e[-+]?\d+)?$/i;
const COMMA = /^[-+]?(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)?(?:,\d*)?(?:e[-+]?\d+)?$/i;
/** The numbers in a column, or nothing when it is not one of numbers. 1,5 and 1,500 are told apart by the whole column. */
export function numbersIn(table: Table, column: number): (number | undefined)[] | undefined {
  const words = table.rows.map((row) => bare(row[column]!));
  let some = 0, dots = 0, commas = 0, either = 0, marks = "";
  for (const word of words) {
    if (!word) continue;
    some++;
    if (!/\d/.test(word)) continue;
    const [dot, comma] = [DOT.test(word), COMMA.test(word)];
    if (dot && comma) {
      either++;
      if (/[.,]/.test(word)) marks += word.includes(",") ? "," : ".";
    } else if (dot) dots++;
    else if (comma) commas++;
  }
  // Both ways of writing in one column, or 1.500 where it may be 1500 as well: better no numbers than wrong ones.
  if (dots && commas) return undefined;
  if (!dots && !commas && ((marks.includes(".") && marks.includes(",")) || (marks.includes(".") && table.between === ";"))) return undefined;
  const read = dots + commas + either;
  if (!read || read < some * 0.8) return undefined;
  const comma = commas > 0 || (!dots && marks.includes(",") && table.between === ";");
  return words.map((word) => (/\d/.test(word) && (comma ? COMMA : DOT).test(word) ? Number(comma ? word.replaceAll(".", "").replace(",", ".") : word.replaceAll(",", "")) : undefined));
}

/** The order of the rows by one column. Empty cells come last, both ways. */
export function sorted(table: Table, by: { column: number; down: boolean } | undefined): number[] {
  const order = table.rows.map((_, at) => at);
  if (!by) return order;
  const numbers = numbersIn(table, by.column);
  const word = (at: number) => table.rows[at]![by.column]!;
  const empty = (at: number) => (numbers ? numbers[at] === undefined : !word(at));
  const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return order.sort((a, b) => Number(empty(a)) - Number(empty(b)) || (by.down ? -1 : 1) * (empty(a) ? 0 : numbers ? numbers[a]! - numbers[b]! : compare(word(a), word(b))) || a - b);
}

/** Moments in a column of dates or years, when every row has one of its own. Only then does a line make sense. */
export function timesIn(table: Table, column: number): number[] | undefined {
  if (table.rows.length < 3) return undefined;
  const times = table.rows.map((row) => (/^\d{4}(-\d{2}(-\d{2}([T ]\d{2}:\d{2}.*)?)?)?$/.test(row[column]!) ? Date.parse(row[column]!.replace(" ", "T")) : NaN));
  return times.every(Number.isFinite) && new Set(times).size === times.length ? times : undefined;
}

/** Some rows with the names of the columns, as the file itself would have them. */
export function textOfRows({ between, head, rows }: Table, which: readonly number[]): string {
  const cell = (word: string) => (word.includes(between) || /["\n\r]/.test(word) ? `"${word.replaceAll('"', '""')}"` : word);
  return [head, ...which.map((at) => rows[at]!)].map((row) => row.map(cell).join(between)).join("\n");
}

/** Round numbers around what is shown, always with zero for bars. */
export function ticksOf(low: number, high: number, about = 4): number[] {
  if (low === high) return low === 0 ? [0, 1] : [Math.min(0, low), Math.max(0, low)];
  const rough = (high - low) / about;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * [1, 2, 5, 10].find((one) => one * power >= rough * 0.999)!;
  const first = Math.floor(low / step + 1e-9), last = Math.ceil(high / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, at) => Number(((first + at) * step).toPrecision(12)));
}
