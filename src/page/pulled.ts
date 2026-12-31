import type { Piece } from "./incoming.ts";
import type { Item } from "../shared.ts";
import { leadsTo } from "../note-links.ts";
import type { Linked } from "./refs.ts";

/** A link that is taken out of a note. `from`: the note. `box`: what is there already, by its id. */
export type Pulled = { from: string; box?: string; piece?: Piece };
export const PULLED = "application/x-wanderful-link";

/** What the link under a press or a drag is. Nothing when it is none, or leads nowhere yet. */
export function pulledFrom(target: Element, note: Pick<Item, "id" | "tab">, { boxes, tabs }: Linked): Pulled | undefined {
  const name = target.closest<HTMLElement>("[data-wiki]")?.dataset.wiki;
  if (name !== undefined) {
    const box = leadsTo(name, note.tab, boxes, tabs);
    return box && { from: note.id, box: box.id };
  }
  const address = target.closest("a")?.getAttribute("href")?.trim();
  if (!address || address.startsWith("#")) return undefined;
  if (/^https?:/i.test(address)) return { from: note.id, piece: { text: address } };
  if (/^[a-z][a-z\d+.-]*:|^\/|(^|\/)\.\.(\/|$)/i.test(address)) return undefined;
  try {
    return { from: note.id, piece: { path: decodeURIComponent(address.replace(/^\.\//, "").replace(/[?#].*$/, "")) } };
  } catch {
    return undefined;
  }
}
/** What was put in a drag, if it is one of ours. */
export function pulledIn(data: DataTransfer): Pulled | undefined {
  try {
    const { from, box, piece } = JSON.parse(data.getData(PULLED)) as Pulled;
    return typeof from === "string" ? { from, box, piece } : undefined;
  } catch {
    return undefined;
  }
}
