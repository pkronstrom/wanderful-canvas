import type { Item } from "../shared.ts";
import type { Linked } from "./refs.ts";

const MOST = 30;

/** What is written of a name after "[[", up to the cursor. */
export const nameAt = (text: string, caret: number): string | undefined => /(?<!!)\[\[([^[\]|#\n]{0,80})$/.exec(text.slice(0, caret))?.[1];
/** The text with a picked name in the place of what was typed, and where the cursor goes. */
export function withLink(text: string, caret: number, name: string): { text: string; caret: number } {
  const start = caret - (nameAt(text, caret)?.length ?? 0);
  // The rest of an older link goes with it.
  const rest = text.slice(caret).replace(/^[^[\]|#\n]*\]\]/, "");
  return { text: `${text.slice(0, start)}${name}]]${rest}`, caret: start + name.length + 2 };
}
/** The boxes with these words in their name: those on this canvas first, and of them those that begin with the words. */
export function offered(typed: string, note: Pick<Item, "id" | "tab">, { boxes }: Linked): Linked["boxes"] {
  const words = typed.trim().toLowerCase();
  const rank = (one: Linked["boxes"][number]) => (one.tab === note.tab ? 0 : 2) + (one.title.toLowerCase().startsWith(words) ? 0 : 1);
  return boxes.filter((one) => one.id !== note.id && one.title !== "Empty note" && one.title.toLowerCase().includes(words)).sort((a, b) => rank(a) - rank(b)).slice(0, MOST);
}
