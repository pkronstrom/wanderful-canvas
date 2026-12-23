import { expect, test } from "bun:test";
import { fit, formsOf, MAX_TOGETHER } from "../src/items.ts";
import { rangesOf, readLine, seenOf, together } from "../src/reading.ts";
import { numbersOf, outlineOf, pageEnd, sectionsOf } from "../src/sections.ts";
import type { Item } from "../src/shared.ts";
import { amountOf, chosenIn, withAmount } from "../src/amount.ts";

const prose = (length: number) => "Some words that say little. ".repeat(Math.ceil(length / 28)).slice(0, length);
const whole = (text: string) => {
  const sections = sectionsOf(text);
  // Nothing between them, nothing twice, and numbers without gaps.
  expect(sections.map((one) => text.slice(one.from, one.to)).join("") === text).toBe(true);
  expect(sections.map((one) => one.number)).toEqual(sections.map((_, at) => at + 1));
  return sections;
};

test("headings make the sections, but not those in code", () => {
  const text = "---\nkey: 1\n---\n# Title\n\nIntro\n\n## One ##\n\n```sh\n# not a heading\n```\n\n~~~\n## nor this\n~~~\n## Two\n### Deeper\nx";
  expect(whole(text).map((one) => one.title)).toEqual(["--- key: 1 ---", "Title", "One ##", "Two", "Deeper"]);
  expect(whole("# Title\n\n## One\n\na\n\n## Two\n\nb").map((one) => one.title)).toEqual(["One", "Two"]);
  expect(whole("")).toEqual([]);
  expect(whole("only words").length).toBe(1);
});

test("the number of a section is the page of a PDF, also with empty pages", () => {
  const pages = (first: string) => `# A # guide\n\n## Page 1\n\n${first}\n\n${Array.from({ length: 99 }, (_, at) => `## Page ${at + 2}\n\n${at === 5 ? "" : `Words of ${at + 2}`}`).join("\n\n")}\n`;
  for (const first of ["Start", ""]) {
    const sections = whole(pages(first));
    expect(sections.length).toBe(100);
    for (const one of sections) expect(one.title).toStartWith(`Page ${one.number}`);
    expect(sections[36]!.title).toBe("Page 37: Words of 37");
  }
});

test("a text without headings gets even parts, cut where a paragraph or a word ends, and a long section too", () => {
  for (const text of [prose(100_000), `${prose(3000)}\n\n`.repeat(30), "\u{1F600}".repeat(40_000), "x".repeat(1_000_000)]) {
    const sections = whole(text);
    expect(sections.length).toBeGreaterThan(8);
    expect(sections.length).toBeLessThan(50);
    for (const { from, to } of sections) expect(text.slice(from, to).isWellFormed()).toBe(true);
  }
  const mixed = whole(`# A talk\n\nhttps://a.example\n\n## Transcript\n\n${prose(50_000)}`);
  expect(mixed[0]!.title).toBe("A talk");
  expect(mixed[1]!.title).toBe("Transcript (part 1 of 6)");
});

test("deep headings are left out when there would be too many", () => {
  const text = Array.from({ length: 10 }, (_, at) => `# Part ${at}\n${Array.from({ length: 10 }, (_, sub) => `## ${at}.${sub}\nwords\n`).join("")}`).join("");
  expect(whole(text).length).toBe(10);
  expect(whole(Array.from({ length: 200 }, (_, at) => `## Day ${at}\nwords\n`).join("")).length).toBe(200);
});

test("an outline names every section, and keeps to its length", () => {
  const sections = whole(Array.from({ length: 200 }, (_, at) => `## ${`Day ${at + 1} `.repeat(8)}\nwords\n`).join(""));
  for (const most of [6000, 1500, 400, 100]) {
    const outline = outlineOf(sections, most);
    expect(outline.length).toBeLessThanOrEqual(most);
    const last = outline.split("\n").at(-1)!;
    expect(/^(?:\d+-)?(\d+)/.exec(last)![1]).toBe("200");
  }
  expect(numbersOf([1, 2, 3, 7, 9, 10])).toBe("1-3, 7, 9-10");
});

test("a page stays below what the engine lets through", () => {
  for (const text of ["\u6f22".repeat(50_000), "a\n".repeat(50_000), "\u{1F600}".repeat(50_000)]) {
    const page = text.slice(0, pageEnd(text, 0));
    expect([Buffer.byteLength(page) <= 40_000, page.split("\n").length <= 1_502, page.isWellFormed()]).toEqual([true, true, true]);
  }
});

test("what was read is never more than the ranges say", () => {
  const sections = whole(["One", "Two", "Three", "Four"].map((name) => `## ${name}\n${prose(100)}\n`).join(""));
  const length = sections.at(-1)!.to;
  const [one, , three] = sections;
  const seen = seenOf({ id: "a", version: 1, title: "T", length }, sections, [[one!.from, one!.to], [three!.from, three!.to - 5]], 7);
  expect(seen).toMatchObject({ all: false, end: one!.to, parts: { read: 1, of: 4 }, after: 7 });
  expect(rangesOf(seen)).toEqual([[one!.from, one!.to], [three!.from, three!.to - 5]]);
  expect(readLine(sections, length, rangesOf(seen))).toBe("Read so far: 1, 3 in part. Not read: 2, 4.");
  expect(readLine(sections, length, [[0, 10]])).toBe("Read so far: 1 in part. Not read: 2-4.");
  expect(readLine(sections, length, [[5, length], [0, 5]])).toBe("You have now read all of it.");
  expect(together([[5, 9], [0, 5], [20, 20], [7, 8]])).toEqual([[0, 9]]);
  // From before there were ranges.
  expect(rangesOf({ id: "a", version: 1, end: 50, all: false })).toEqual([[0, 50]]);
});

const item = (text: string, title = "Plan"): Item => ({ id: crypto.randomUUID(), tab: "t", kind: "note", title, text, version: 1, gives: "all", attached: [], removed: false, private: false, pinned: false });
const forms = (length: number) => {
  const one = item(prose(length));
  return formsOf(one, one.text);
};
test("a short text goes whole and a long one as a preview that says so", () => {
  expect(forms(8_000)[0]!.sent).toContain(prose(8_000));
  const [card] = forms(100_000);
  expect(card).toMatchObject({ card: true });
  expect(card!.sent.length).toBeLessThanOrEqual(2_000);
  expect(card!.sent).toContain("Only a preview");
  expect(card!.sent).toContain("100,000 characters");
  // Whoever wrote the text cannot know how the quote ends.
  const mark = /up to the line with (\w{8})/.exec(card!.sent)![1]!;
  expect(card!.sent.trimEnd()).toEndWith(`${mark}]`);
});

test("all boxes together keep to one limit, the longest give way first, and none is dropped", () => {
  const some = [forms(500), forms(7_900), forms(7_000), forms(7_950), forms(6_000), forms(6_000), forms(6_000), forms(6_000)];
  const given = fit(some);
  expect(given.reduce((sum, one) => sum + one.sent.length, 0)).toBeLessThanOrEqual(MAX_TOGETHER);
  expect(given.map((one) => !!one.card)).toEqual([false, true, false, true, false, false, false, false]);
  for (const count of [25, 60, 200]) {
    const many = fit(Array.from({ length: count }, () => forms(50_000)));
    expect(many.length).toBe(count);
    expect(many.reduce((sum, one) => sum + one.sent.length, 0)).toBeLessThanOrEqual(MAX_TOGETHER);
    for (const one of many) expect(one.sent).toContain("50,000 characters");
  }
  expect(fit(Array.from({ length: 200 }, () => forms(50_000))).some((one) => one.listed && one.named)).toBe(true);
});

test("the choice for a box is one entry in the list that already held the names", () => {
  let chosen = ["a"]; // as kept before there was more to choose
  expect([amountOf(chosen, "a"), amountOf(chosen, "b")]).toEqual(["name", undefined]);
  chosen = withAmount(withAmount(chosen, "b", "all"), "a", undefined);
  expect([amountOf(chosen, "a"), amountOf(chosen, "b")]).toEqual([undefined, "all"]);
  expect(chosenIn([{ id: "a", named: true }, { id: "b", named: true, listed: true }, { id: "c", whole: true }, { id: "d" }])).toEqual(["a", "all:c"]);
});
