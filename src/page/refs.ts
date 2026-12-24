import { createContext, useContext } from "react";
import { type Target, targetInAddress, targetOf, targetText } from "../ref-link.ts";
import type { Item, ItemKind, MapState } from "../shared.ts";
import { nameOf } from "./model.ts";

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
  /** How long it is all together. */
  chars: number;
};
export function refInfo(state: MapState, item: Item): RefInfo | undefined {
  const to = targetOf(item.text);
  if (!to) return undefined;
  const place = placeOf(state, to);
  const canvas = state.tabs.find((one) => one.id === place?.tab)?.name;
  if ("canvas" in to) return { what: "canvas", gone: !place, chars: 0 };
  const there = place && state.items.find((one) => one.id === place.id);
  if (there) return { what: there.kind, canvas, private: there.private, chars: 0 };
  const talk = place && state.conversations.find((one) => one.id === place.id);
  if (!talk) return { what: to.answer ? "answer" : "conversation", gone: true, chars: 0 };
  const said = state.exchanges.filter((one) => one.conversationId === talk.id);
  const chars = said.filter((one) => !to.answer || one.id === to.answer).reduce((sum, one) => one.parts.reduce((sum, part) => sum + (part.type === "text" ? part.text.length : 0), sum + one.question.length + 40), 0);
  const { summary } = talk;
  return { what: to.answer ? "answer" : "conversation", canvas, private: talk.private, summary: !to.answer && summary && summary.upTo === said.at(-1)?.id ? summary.text : undefined, chars };
}

/** What is known of each reference on the open canvas, by its id. */
export const RefsContext = createContext<ReadonlyMap<string, RefInfo>>(new Map());
export const useRefInfo = (id: string) => useContext(RefsContext).get(id);
