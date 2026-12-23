import type { SeenItem } from "./shared.ts";

/** What goes along of a box at the most, when the user wants all of it. */
export const MAX_SENT = 60_000;
/** Up to so many characters a text goes along whole by itself. Of a longer one, a preview does. */
export const SHORT = 8_000;

/**
 * How much of a box goes along with a question, when the user chose it: only the name, or all of it. Kept as one list for a
 * question: an id alone stands for only the name, as it did before there was more to choose, and `all:` before it for all.
 */
export type Amount = "name" | "all";
const ALL = "all:";

export const boxOf = (entry: string) => (entry.startsWith(ALL) ? entry.slice(ALL.length) : entry);
export const amountOf = (chosen: readonly string[], id: string): Amount | undefined => (chosen.includes(id) ? "name" : chosen.includes(ALL + id) ? "all" : undefined);
export const withAmount = (chosen: readonly string[], id: string, amount: Amount | undefined): string[] => [...chosen.filter((one) => boxOf(one) !== id), ...(amount ? [amount === "all" ? ALL + id : id] : [])];
/** What was chosen for the boxes of a question that is asked again. What had no room was not chosen. */
export const chosenIn = (used: readonly { id: string; named?: boolean; listed?: boolean; whole?: boolean }[] = []): string[] => used.flatMap(({ id, named, listed, whole }) => (whole ? [ALL + id] : named && !listed ? [id] : []));

/** How much of a text an agent read, when it read only a part. */
export function readOf(seen: SeenItem | undefined): string | undefined {
  if (!seen?.parts || !seen.read?.length) return undefined;
  const { read, of } = seen.parts;
  return read ? `read ${read} of ${of} sections` : "read a part";
}
/** The same for a box that went along with a question. The last entry counts: an earlier version, which the agent had all of, can stand before it. */
export function partOf({ id, card }: { id: string; card?: boolean }, seen: readonly SeenItem[]): string | undefined {
  const last = seen.findLast((one) => one.id === id);
  return readOf(last) ?? (card && !last?.all ? "only a preview" : undefined);
}
