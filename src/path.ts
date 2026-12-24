import { targetOf } from "./ref-link.ts";
import type { ConversationInfo, Exchange, Item } from "./shared.ts";

/** Whether a box stays connected to a conversation, and goes again when it has changed. Others are attached to one question at a time. */
export const lasts = ({ kind, text }: Pick<Item, "kind" | "text">): boolean => {
  const to = kind === "ref" ? targetOf(text) : undefined;
  return kind === "note" || (!!to && "box" in to);
};

/** Every exchange from the first conversation down to this one, oldest first, also those that were never sent. */
export function lineOf(conversationId: string, conversations: readonly Pick<ConversationInfo, "id" | "from">[], exchanges: readonly Exchange[]): Exchange[] {
  const path: Exchange[] = [];
  let until = Infinity;
  for (let id: string | undefined = conversationId; id !== undefined; ) {
    const own = exchanges.filter((item) => item.conversationId === id && item.number <= until).sort((a, b) => a.number - b.number);
    path.unshift(...own);
    const from = conversations.find((item) => item.id === id)?.from;
    const start = from && exchanges.find((item) => item.id === from.exchange);
    id = start?.conversationId;
    until = start?.number ?? 0;
  }
  return path;
}

/**
 * What the agent of a conversation knows, oldest first: everything up to where it branched off, then its own exchanges.
 * The tests compare this with what the model is really sent.
 */
export const pathOf = (conversationId: string, conversations: readonly Pick<ConversationInfo, "id" | "from">[], exchanges: readonly Exchange[]): Exchange[] =>
  lineOf(conversationId, conversations, exchanges).filter((item) => item.sent);

/** What goes with the next question. `changed`: the agent has an earlier version. `had`: it has a preview of this one, so nothing goes unless the user wants all of it. */
export type Due = { id: string; changed: boolean; had?: boolean };

/**
 * Which of these items a conversation has not been given as they are now. A question in the queue counts as given, and so does
 * a preview, which would say the same again. Other boxes are attached to one question at a time, and go each time. `whole`: those that the user wants all of, for which a preview is not enough.
 */
export function dueOf(items: readonly Item[], conversationId: string, conversations: readonly Pick<ConversationInfo, "id" | "from">[], exchanges: readonly Exchange[], whole?: (id: string) => boolean): Due[] {
  if (!items.length) return [];
  const given = new Map<string, number>();
  const previews = new Set<string>();
  for (const exchange of lineOf(conversationId, conversations, exchanges))
    if (exchange.sent || (!exchange.closed && exchange.state !== "failed")) {
      for (const { id, version, named, card } of exchange.used ?? [])
        if (!named) {
          if (card && given.get(id) !== version) previews.add(id);
          else if (!card) previews.delete(id);
          given.set(id, version);
        }
      for (const { id, version, all } of exchange.seen ?? []) if (all) given.set(id, version), previews.delete(id);
    }
  return items.filter((item) => !lasts(item) || given.get(item.id) !== item.version || (previews.has(item.id) && whole?.(item.id))).map((item) => ({ id: item.id, changed: given.has(item.id) && given.get(item.id) !== item.version, ...(lasts(item) && previews.has(item.id) && given.get(item.id) === item.version && { had: true }) }));
}

/**
 * Notes that an agent of this conversation made and that changed since it last saw them. It hears of them also when they
 * are not connected. A hidden one is only for the conversation that made it, when that is hidden too.
 */
export function newsOf(items: readonly Item[], conversationId: string, conversations: readonly Pick<ConversationInfo, "id" | "from" | "private">[], exchanges: readonly Exchange[]): Due[] {
  if (!items.some((item) => item.madeBy)) return [];
  const line = new Map(lineOf(conversationId, conversations, exchanges).map((one) => [one.id, one.conversationId]));
  const hidden = conversations.find((one) => one.id === conversationId)?.private;
  const made = items.filter((item) => item.kind === "note" && !item.removed && !item.problem && line.has(item.madeBy!) && (!item.private || (hidden && line.get(item.madeBy!) === conversationId)) && !item.attached.includes(conversationId));
  return dueOf(made, conversationId, conversations, exchanges)
    // One it never saw, such as a file it only pointed at, is news from its first change on.
    .filter((one) => one.changed || made.find((item) => item.id === one.id)!.version > 1)
    .map((one) => ({ ...one, changed: true }));
}
