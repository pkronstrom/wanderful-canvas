import type { ConversationInfo, Exchange } from "./shared.ts";

/**
 * What the agent of a conversation knows, oldest first: everything up to where it branched off, then its own exchanges.
 * The tests compare this with what the model is really sent.
 */
export function pathOf(conversationId: string, conversations: readonly ConversationInfo[], exchanges: readonly Exchange[]): Exchange[] {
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
  return path.filter((item) => item.sent);
}
