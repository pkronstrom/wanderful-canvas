import type { ConversationInfo, Exchange, Item } from "./shared.ts";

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

/** What goes with the next question. `changed`: the agent has an earlier version. */
export type Due = { id: string; changed: boolean };

/** Which of these items a conversation has not been given as they are now. A question in the queue counts as given. */
export function dueOf(items: readonly Item[], conversationId: string, conversations: readonly Pick<ConversationInfo, "id" | "from">[], exchanges: readonly Exchange[]): Due[] {
  if (!items.length) return [];
  const given = new Map<string, number>();
  for (const exchange of lineOf(conversationId, conversations, exchanges))
    if (exchange.sent || (!exchange.closed && exchange.state !== "failed")) {
      for (const { id, version } of exchange.used ?? []) given.set(id, version);
      for (const { id, version, all } of exchange.seen ?? []) if (all) given.set(id, version);
    }
  return items.filter((item) => item.kind !== "note" || given.get(item.id) !== item.version).map(({ id }) => ({ id, changed: given.has(id) }));
}

/** Notes that an agent of this conversation made and that changed since it last saw them. It hears of them also when they are not connected. */
export function newsOf(items: readonly Item[], conversationId: string, conversations: readonly Pick<ConversationInfo, "id" | "from" | "private">[], exchanges: readonly Exchange[]): Due[] {
  if (!items.some((item) => item.madeBy)) return [];
  const line = new Set(lineOf(conversationId, conversations, exchanges).map((one) => one.id));
  const hidden = conversations.find((one) => one.id === conversationId)?.private;
  const made = items.filter((item) => item.kind === "note" && !item.removed && !item.problem && line.has(item.madeBy!) && (!item.private || hidden) && !item.attached.includes(conversationId));
  return dueOf(made, conversationId, conversations, exchanges).filter((one) => one.changed);
}
