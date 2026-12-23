import { createHash } from "node:crypto";
import { count, numbersOf, type Section } from "./sections.ts";
import type { SeenItem } from "./shared.ts";

/** What an agent has really been given of a text. Previews, outlines and what a search shows are never in here. */
export type Range = [from: number, to: number];

/** In order, and with those that touch as one. */
export function together(ranges: readonly Range[]): Range[] {
  const found: Range[] = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = found.at(-1);
    if (to <= from) continue;
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else found.push([from, to]);
  }
  return found;
}
const holds = (ranges: readonly Range[], { from, to }: { from: number; to: number }) => ranges.some((one) => one[0] <= from && one[1] >= to);
const touches = (ranges: readonly Range[], { from, to }: { from: number; to: number }) => ranges.some((one) => one[0] < to && one[1] > from);

/** The ranges of a stored entry. Before they were stored, only the start of a text counted. */
export const rangesOf = ({ read, end }: SeenItem): Range[] => read ?? (end > 0 ? [[0, end]] : []);

/** What to store about a text after some of it was read. `ranges`: all that this agent has of it. */
export function seenOf(of: { id: string; version: number; title: string; length: number }, sections: readonly Section[], ranges: readonly Range[], after: number | undefined): SeenItem {
  const read = together(ranges);
  const end = read[0]?.[0] === 0 ? read[0][1] : 0;
  const { id, version, title, length } = of;
  if (end >= length) return { id, version, end: length, all: true, after };
  return { id, version, end, all: false, after, read, title, parts: { read: sections.filter((one) => holds(read, one)).length, of: sections.length } };
}

/** One line for the agent about what it has read of a text by now. */
export function readLine(sections: readonly Section[], length: number, ranges: readonly Range[]): string {
  const read = together(ranges);
  if (holds(read, { from: 0, to: length })) return "You have now read all of it.";
  if (sections.length < 2) return `You have read ${count(read.reduce((sum, [from, to]) => sum + to - from, 0))} of its ${count(length)} characters so far.`;
  const whole = sections.filter((one) => holds(read, one));
  const part = sections.filter((one) => !whole.includes(one) && touches(read, one));
  const none = sections.filter((one) => !whole.includes(one) && !part.includes(one));
  const list = (some: Section[]) => numbersOf(some.map((one) => one.number));
  return `Read so far: ${[whole.length && list(whole), part.length && `${list(part)} in part`].filter(Boolean).join(", ")}.${none.length ? ` Not read: ${list(none)}.` : ""}`;
}

/** Tells whether the start of a conversation is still the same. Its text grows, and has no version of its own. */
export const printOf = (text: string) => parseInt(createHash("sha256").update(text).digest("hex").slice(0, 12), 16);
