import { createContext, useContext } from "react";
import { type Target, targetInAddress, targetOf, targetText } from "../ref-link.ts";
import type { Item, ItemKind, MapState } from "../shared.ts";
import { leadsTo, type Linkable, linksOf, type Named } from "../note-links.ts";
import { nameOf } from "./model.ts";
import { type Shape, smallOf } from "./small.ts";

/** Where a target is now. Nothing when it was removed, or its canvas was. After an earlier question was asked again, an answer can be in another conversation. */
export function placeOf(state: MapState, to: Target): { id: string; tab: string; answer?: string } | undefined {
  const isThere = (tab: string) => state.tabs.some((one) => one.id === tab && !one.removed);
  if ("canvas" in to) return isThere(to.canvas) ? { id: to.canvas, tab: to.canvas } : undefined;
  const id = to.answer ? state.exchanges.find((one) => one.id === to.answer)?.conversationId : to.box;
  const found = [...state.conversations, ...(to.answer ? [] : state.items)].find((one) => one.id === id && !one.removed);
  return found && isThere(found.tab) ? { id: found.id, tab: found.tab, answer: to.answer } : undefined;
}

/** What a pasted address becomes when it points to something here: the text of a reference. */
export function pastedRef(state: MapState, text: string): string | undefined {
  const found = targetInAddress(text);
  if (found?.project !== state.project.id || !placeOf(state, found.to)) return undefined;
  const item = "box" in found.to && state.items.find((one) => one.id === (found.to as { box: string }).box);
  return item && item.kind === "ref" ? item.text : targetText(found.to);
}

/** The first words of a question, for a name. */
export const shortly = (question: string) => question.replace(/\s+/g, " ").trim().slice(0, 80);
/** What a target is called now. */
function titleOf(state: MapState, to: Target): string | undefined {
  const place = placeOf(state, to);
  if (!place) return undefined;
  if ("canvas" in to) return state.tabs.find((one) => one.id === place.id)!.name;
  if (to.answer) return shortly(state.exchanges.find((one) => one.id === to.answer)!.question);
  const talk = state.conversations.find((one) => one.id === place.id);
  return talk ? nameOf(talk) : state.items.find((one) => one.id === place.id)!.title;
}
/** The boxes, with references named after what they point to now. The same list when nothing has another name. */
export function named(state: MapState): Item[] {
  let changed = false;
  const items = state.items.map((item) => {
    const to = item.kind === "ref" ? targetOf(item.text) : undefined;
    const title = to && titleOf(state, to);
    if (!title || title === item.title) return item;
    changed = true;
    return { ...item, title };
  });
  return changed ? items : state.items;
}

/** What the box of a reference shows. */
export type RefInfo = {
  what: "conversation" | "answer" | "canvas" | ItemKind;
  /** The canvas that it is on. */
  canvas?: string;
  /** Of a conversation, when it is about all that was said. */
  summary?: string;
  gone?: boolean;
  /** Agents get nothing of it. */
  private?: boolean;
  /** Of a canvas: what is on it, for a small picture. */
  shapes?: Shape[];
  /** How long it is all together. */
  chars: number;
  /** The answer that a conversation here can go on from. `busy`: a newer one is on its way. */
  from?: { exchange: string; question: string; busy: boolean };
};
export function refInfo(state: MapState, item: Item): RefInfo | undefined {
  const to = targetOf(item.text);
  if (!to) return undefined;
  const place = placeOf(state, to);
  const canvas = state.tabs.find((one) => one.id === place?.tab)?.name;
  if ("canvas" in to) return { what: "canvas", gone: !place, chars: 0, shapes: place && smallOf(state, place.id) };
  const there = place && state.items.find((one) => one.id === place.id);
  if (there) return { what: there.kind, canvas, private: there.private, chars: 0 };
  const talk = place && state.conversations.find((one) => one.id === place.id);
  if (!talk) return { what: to.answer ? "answer" : "conversation", gone: true, chars: 0 };
  const said = state.exchanges.filter((one) => one.conversationId === talk.id);
  const chars = said.filter((one) => !to.answer || one.id === to.answer).reduce((sum, one) => one.parts.reduce((sum, part) => sum + (part.type === "text" ? part.text.length : 0), sum + one.question.length + 40), 0);
  const { summary } = talk;
  const last = said.filter((one) => one.closed && one.sent && (!to.answer || one.id === to.answer)).sort((a, b) => a.number - b.number).at(-1);
  return { what: to.answer ? "answer" : "conversation", canvas, private: talk.private, summary: !to.answer && summary && summary.upTo === said.at(-1)?.id ? summary.text : undefined, chars, from: last && { exchange: last.id, question: shortly(last.question), busy: !to.answer && said.some((one) => !one.closed && one.number > last.number) } };
}

/** What is known of each reference on the open canvas, by its id. */
export const RefsContext = createContext<ReadonlyMap<string, RefInfo>>(new Map());
export const useRefInfo = (id: string) => useContext(RefsContext).get(id);

/** Where a box or a whole canvas is used on another canvas: the reference or the branch there. */
export type Use = { id: string; canvas: string };
/** What is on one canvas and used on others, by its id, and the canvas itself. One place for each other canvas. */
export function usedOn(state: MapState, tab: string): [string, Use[]][] {
  const all = new Map<string, Use[]>();
  const ownerOf = (exchange: string) => state.exchanges.find((one) => one.id === exchange)?.conversationId;
  const here = new Set([tab, ...[...state.conversations, ...state.items].flatMap((one) => (one.tab === tab && !one.removed ? [one.id] : []))]);
  const add = (of: string | undefined, id: string, on: string) => {
    const canvas = state.tabs.find((one) => one.id === on && !one.removed)?.name;
    if (of === undefined || canvas === undefined || on === tab || !here.has(of)) return;
    const uses = all.get(of) ?? [];
    if (!uses.some((one) => one.canvas === canvas)) all.set(of, [...uses, { id, canvas }]);
  };
  for (const one of state.conversations) if (one.from && !one.removed && one.tab !== tab) add(ownerOf(one.from.exchange), one.id, one.tab);
  for (const one of state.items) {
    const to = one.kind === "ref" && !one.removed && one.tab !== tab ? targetOf(one.text) : undefined;
    if (to) add("canvas" in to ? to.canvas : to.answer ? ownerOf(to.answer) : to.box, one.id, one.tab);
  }
  return [...all];
}
export const UsesContext = createContext<ReadonlyMap<string, Use[]>>(new Map());
export const useUses = (id: string): readonly Use[] => useContext(UsesContext).get(id) ?? NONE;
const NONE: readonly Use[] = [];

/** What links in notes can lead to: every box and conversation of the project. */
export type Linked = { boxes: (Linkable & { kind: ItemKind | "conversation" })[]; tabs: Named[]; frames: { id: string; title: string }[] };
/** What a link in an answer leads to: agents know boxes by the start of their id, and frames by their title. */
export function meant(words: string, { boxes, tabs, frames }: Linked): { id: string; title: string } | undefined {
  const start = words.trim().toLowerCase();
  const byId = /^[\da-f-]{8,}$/.test(start) ? boxes.filter((one) => one.id.toLowerCase().startsWith(start)) : [];
  return byId.length === 1 ? byId[0] : leadsTo(words, "", boxes, tabs) ?? frames.find((one) => one.title.toLowerCase() === start);
}
export function linkable(state: MapState): Linked {
  const tabs = state.tabs.filter((one) => !one.removed).map(({ id, name }) => ({ id, name }));
  const here = new Set(tabs.map((one) => one.id));
  return {
    tabs,
    frames: state.frames.filter((one) => !one.removed && here.has(one.tab)).map(({ id, title }) => ({ id, title })),
    boxes: [
      ...state.items.filter((one) => !one.removed && one.kind !== "ref" && here.has(one.tab)).map(({ id, tab, title, path, kind }) => ({ id, tab, title, path, kind })),
      ...state.conversations.filter((one) => !one.removed && one.name && here.has(one.tab)).map(({ id, tab, name }) => ({ id, tab, title: name, kind: "conversation" as const })),
    ],
  };
}
/** The notes that link to what is on one canvas, by its id. */
export function mentions(state: MapState, tab: string, { boxes, tabs }: Linked): [string, { id: string; title: string }[]][] {
  const all = new Map<string, { id: string; title: string }[]>();
  const here = new Set(tabs.map((one) => one.id));
  for (const note of state.items) {
    if (note.kind !== "note" || note.removed || !here.has(note.tab)) continue;
    for (const { name } of linksOf(note.text)) {
      const to = leadsTo(name, note.tab, boxes, tabs);
      if (!to || to.tab !== tab || to.id === note.id) continue;
      const known = all.get(to.id) ?? [];
      if (!known.some((one) => one.id === note.id)) all.set(to.id, [...known, { id: note.id, title: note.title }]);
    }
  }
  return [...all];
}
export const LinkedContext = createContext<Linked & { mentions: ReadonlyMap<string, { id: string; title: string }[]> }>({ boxes: [], tabs: [], frames: [], mentions: new Map() });
export const useLinked = () => useContext(LinkedContext);
