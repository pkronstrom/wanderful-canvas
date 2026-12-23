import type { Item } from "../shared.ts";
import { videoOf } from "../video.ts";

/** A link of which only the address is there. That is its head then, and is not said again below. */
export const isOnlyAddress = (item: Item) => item.kind === "link" && !item.file && !item.card && !item.sound && !item.problem && !videoOf(item.text);
/** One with nothing to say about it either. It is one row, without a body. */
export const isBareLink = (item: Item) => isOnlyAddress(item) && !item.hearing && (!item.reading || !!item.reading.quiet) && !item.suggested;
/** Whether a box is open before the user chose. A page that said nothing for a preview is one row, which opens to its text. */
export const startsOpen = (item?: Item) => !item?.file?.plain;

/** Links that one press can load: this one first, then the others that the same answer put on the canvas. */
export const unreadWith = (item: Item, all: Iterable<Item>): Item[] => {
  const isUnread = (one: Item) => isOnlyAddress(one) && !one.removed && (!one.reading || !!one.reading.problem);
  return [item, ...(item.madeBy === undefined ? [] : [...all].filter((one) => one.id !== item.id && one.madeBy === item.madeBy && one.tab === item.tab))].filter(isUnread);
};
/** More may not be seen whole in a row, and an address can carry words to its site. */
const FITS = 50;
/** Whether the user has to see the whole addresses before they are opened. */
export const showsFirst = (links: readonly Item[]) => links.length > 1 || links.some(({ text }) => text.length > FITS);
