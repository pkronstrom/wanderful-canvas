import type { MapState } from "../shared.ts";
import type { AnyIcon } from "./parts.tsx";
import type { MenuAt } from "./menu.tsx";
import { nameOf } from "./model.ts";

export type Found = { id: string; title: string; kind: "chat" | "note" | "link" | "image" | "file" | "ref"; tab: string; /** Words around what was found, when it is not in the title. */ near?: string; /** The answer of a conversation that they are in. */ answer?: string };

const flat = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();
const plain = (text: string) => flat(text).toLocaleLowerCase();

export type Command = { label: string; icon?: AnyIcon; run: () => void; /** What it is for, such as the chosen box. */ about?: string };
/** All that a menu offers in one list, also what is behind a row of it, with names that say enough without the menu around them. `about`: the box it is for. */
export const commandsOf = ({ groups }: MenuAt, about?: string): Command[] =>
  groups.flat().flatMap((choice) => {
    const behind = choice.label.replace(/…$/, "");
    return (choice.rows ?? [choice]).map(({ label, icon, run }) => ({ label: (choice.rows && behind !== "More" && !label.startsWith(behind) ? `${behind}: ${label}` : label).replace(/ here$/, ""), icon: icon ?? choice.icon, run, about }));
  });

/** Those with every word in their name, or in the name of what they are for. */
export function findCommands(commands: Command[], words: string): Command[] {
  const wanted = plain(words).split(" ").filter(Boolean);
  const has = (text: string, word: string) => plain(text).includes(word);
  // The words are about what it does. The name of a box alone does not bring up all that can be done with it.
  return commands.filter(({ label, about = "" }) => wanted.every((word) => has(`${label} ${about}`, word)) && (!wanted.length || wanted.some((word) => has(label, word))));
}

/** The boxes of all canvases that hold every word, those with it in the title first, then the open canvas. Without words, the newest. */
export function findBoxes(state: MapState, words: string, open: string, most = 40): Found[] {
  const tabs = new Set(state.tabs.filter((tab) => !tab.removed).map((tab) => tab.id));
  const said = new Map<string, { answer: string; text: string }[]>();
  for (const one of state.exchanges) {
    const list = said.get(one.conversationId) ?? [];
    list.push({ answer: one.id, text: [one.question, ...one.parts.flatMap((part) => (part.type === "text" ? [part.text] : []))].join(" ") });
    said.set(one.conversationId, list);
  }
  const all = [
    ...state.conversations.filter((one) => !one.removed && tabs.has(one.tab)).map((one) => ({ id: one.id, title: nameOf(one), kind: "chat" as const, tab: one.tab, text: said.get(one.id) ?? [] })),
    ...state.items.filter((one) => !one.removed && tabs.has(one.tab)).map((one) => ({ id: one.id, title: one.title.replace(/\.(svg|html?)$/i, "") || "Empty note", kind: one.kind, tab: one.tab, text: one.kind === "ref" ? [] : [{ answer: undefined, text: one.text }] })),
  ];
  const wanted = plain(words).split(" ").filter(Boolean);
  return all
    .flatMap(({ text, ...box }, age) => {
      const title = plain(box.title);
      const inTitle = wanted.every((word) => title.includes(word));
      const rest = wanted.filter((word) => !title.includes(word));
      const said = inTitle ? [] : text.map((one) => ({ answer: one.answer, body: flat(one.text), low: plain(one.text) }));
      if (!rest.every((word) => said.some(({ low }) => low.includes(word)))) return [];
      // The one with all the words, or else the first with some of them.
      const there = said.find(({ low }) => rest.every((word) => low.includes(word))) ?? said.find(({ low }) => low.includes(rest[0]!));
      const { body = "", low = "", answer } = there ?? {};
      const at = there ? low.indexOf(rest[0]!) : -1;
      const near = at < 0 ? undefined : `${at > 30 ? "…" : ""}${body.slice(Math.max(0, at - 30), at + 70)}`;
      const rank = (inTitle ? (wanted.length && title.startsWith(wanted[0]!) ? 0 : 2) : 4) + (box.tab === open ? 0 : 1);
      return [{ rank, age, box: { ...box, near, ...(answer && { answer }) } }];
    })
    .sort((a, b) => a.rank - b.rank || b.age - a.age)
    .slice(0, most)
    .map(({ box }) => box);
}
