import { expect, test } from "bun:test";
import { numbersIn, readTable, sorted, textOfRows, ticksOf, timesIn } from "../src/page/table.ts";

test("a table is read with quotes, line breaks in cells, short rows and other marks between cells", () => {
  expect(readTable('\uFEFFname,note\r\n"Oak, old","says ""hi""\nthere"\r\nElm\r\n\r\n')).toEqual({ between: ",", head: ["name", "note"], rows: [["Oak, old", 'says "hi"\nthere'], ["Elm", ""]] });
  expect(readTable("a;b\n1,5;x, y\n2,5;z")!.between).toBe(";");
  expect(readTable("a\tb, c\n1\t2", true)!.head).toEqual(["a", "b, c"]);
  expect(readTable('5" pipe,ok\n6" pipe,no')!.rows).toEqual([['6" pipe', "no"]]);
  for (const none of ["", "only words\nand more", "a,b"]) expect(readTable(none)).toBeUndefined();
});

test("numbers are told from words, also with a decimal comma or thousands", () => {
  const column = (words: string[], between = ";") => numbersIn({ between, head: ["n"], rows: words.map((word) => [word]) }, 0);
  expect(column(["1,5", "2", ""])).toEqual([1.5, 2, undefined]);
  expect(column(["1,500", "2,000,000"], ",")).toEqual([1500, 2_000_000]);
  expect(column(["1,500", "2,25"], ",")).toEqual([1.5, 2.25]);
  expect(column(["1.234,5 €", "−3 %", "12 000"])).toEqual([1234.5, -3, 12000]);
  expect(column(["oak", "3"])).toBeUndefined();
  expect(column(["", ""])).toBeUndefined();
});

test("rows are sorted as numbers or words, with empty ones last both ways, and keep their text", () => {
  const table = readTable("name,size\nElm,10\nash,9\nOak,\nBirch,100")!;
  expect(sorted(table, { column: 1, down: false })).toEqual([1, 0, 3, 2]);
  expect(sorted(table, { column: 1, down: true })).toEqual([3, 0, 1, 2]);
  expect(sorted(table, { column: 0, down: false }).map((at) => table.rows[at]![0])).toEqual(["ash", "Birch", "Elm", "Oak"]);
  expect(sorted(table, undefined)).toEqual([0, 1, 2, 3]);
  const odd = readTable('a,b\n"x, y","q ""z"""\n1,2')!;
  expect(readTable(textOfRows(odd, [0]))!.rows).toEqual([odd.rows[0]!]);
});

test("a line only for dates that are all different", () => {
  const days = (words: string[]) => timesIn({ between: ",", head: ["d"], rows: words.map((word) => [word]) }, 0);
  expect(days(["2026-01-01", "2026-01-03", "2026-01-02"])).toHaveLength(3);
  expect(days(["2024", "2025", "2026"])).toHaveLength(3);
  expect(days(["2024", "2024", "2026"])).toBeUndefined();
  expect(days(["Mon", "Tue", "Wed"])).toBeUndefined();
  expect(ticksOf(0, 97)).toEqual([0, 50, 100]);
  expect(ticksOf(-3, 12)).toEqual([-5, 0, 5, 10, 15]);
});

test("numbers that could be read two ways are no numbers, and one sure sign settles the rest", () => {
  const read = (between: string, ...cells: string[]) => numbersIn({ between, head: ["a"], rows: cells.map((one) => [one]) }, 0);
  expect(read(";", "1.5", "2.5", "1,250")).toEqual([1.5, 2.5, 1250]);
  expect(read(";", "950", "1.500", "12.000")).toBeUndefined();
  expect(read(";", "1,500", "2,000,000", "900", "1,000", "3")).toEqual([1500, 2_000_000, 900, 1000, 3]);
  expect(read(";", "1.500", "1.250.000", "3")).toEqual([1500, 1_250_000, 3]);
  expect(read(",", "1.5", "2,5")).toBeUndefined();
  expect(read(";", "0,500", "1,250")).toEqual([0.5, 1.25]);
});

test("a table that is broken is no table, and long rows keep their cells", () => {
  expect(readTable('name,size\nOak,1\n"Elm,2\nAsh,3\nBirch,4')).toBeUndefined();
  const long = readTable(`a,b\n${"1,2\n".repeat(1200)}1,2,3`)!;
  expect([long.head.length, long.rows.at(-1)]).toEqual([3, ["1", "2", "3"]]);
});
