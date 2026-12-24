import type { MapState } from "../shared.ts";
import { nameOf } from "./model.ts";

export type Found = { id: string; title: string; kind: "chat" | "note" | "link" | "image" | "file" | "ref"; tab: string; /** Words around what was found, when it is not in the title. */ near?: string };

const flat = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();
const plain = (text: string) => flat(text).toLocaleLowerCase();

/** The boxes of all canvases that hold every word, those with it in the title first, then the open canvas. Without words, the newest. */
export function findBoxes(state: MapState, words: string, open: string, most = 40): Found[] {
  const tabs = new Set(state.tabs.filter((tab) => !tab.removed).map((tab) => tab.id));
  const said = new Map<string, string[]>();
  for (const one of state.exchanges) {
    const list = said.get(one.conversationId) ?? [];
    list.push(one.question, ...one.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])));
    said.set(one.conversationId, list);
  }
  const all = [
    ...state.conversations.filter((one) => !one.removed && tabs.has(one.tab)).map((one) => ({ id: one.id, title: nameOf(one), kind: "chat" as const, tab: one.tab, text: said.get(one.id) ?? [] })),
    ...state.items.filter((one) => !one.removed && tabs.has(one.tab)).map((one) => ({ id: one.id, title: one.title.replace(/\.(svg|html?)$/i, "") || "Empty note", kind: one.kind, tab: one.tab, text: one.kind === "ref" ? [] : [one.text] })),
  ];
  const wanted = plain(words).split(" ").filter(Boolean);
  return all
    .flatMap(({ text, ...box }, age) => {
      const title = plain(box.title);
      const inTitle = wanted.every((word) => title.includes(word));
      const body = inTitle ? "" : flat(text.join(" "));
      const low = body.toLocaleLowerCase();
      if (!inTitle && !wanted.every((word) => title.includes(word) || low.includes(word))) return [];
      const at = inTitle ? -1 : low.indexOf(wanted.find((word) => !title.includes(word))!);
      const near = at < 0 ? undefined : `${at > 30 ? "…" : ""}${body.slice(Math.max(0, at - 30), at + 70)}`;
      const rank = (inTitle ? (wanted.length && title.startsWith(wanted[0]!) ? 0 : 2) : 4) + (box.tab === open ? 0 : 1);
      return [{ rank, age, box: { ...box, near } }];
    })
    .sort((a, b) => a.rank - b.rank || b.age - a.age)
    .slice(0, most)
    .map(({ box }) => box);
}
