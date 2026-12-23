import type { Exchange } from "../shared.ts";

/** Characters of what a plugin remembers about its view, and of what it gives along with a question. */
export const MOST = 20_000;

/** The newest thing an agent proposed for a box: a block marked with the plugin's id, in a conversation that was given the box by then. */
export function proposalOf(plugin: string, item: string, exchanges: readonly Exchange[]): { id: string; text: string } | undefined {
  const since = new Map<string, number>();
  for (const { conversationId, number, used, seen, told } of exchanges)
    if ([...(used ?? []), ...(seen ?? []), ...(told ?? [])].some(({ id }) => id === item)) since.set(conversationId, Math.min(number, since.get(conversationId) ?? Infinity));
  for (const one of [...exchanges].sort((a, b) => b.createdAt - a.createdAt)) {
    if (!one.closed || one.number < (since.get(one.conversationId) ?? Infinity)) continue;
    const words = one.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
    const block = [...words.matchAll(/^```([\w-]+)[ \t]*\r?\n([\s\S]*?)^```/gm)].findLast(([, mark]) => mark === plugin)?.[2];
    if (block) return { id: one.id, text: block.slice(0, MOST) };
  }
  return undefined;
}
