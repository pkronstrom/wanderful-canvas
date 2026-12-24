import { useRef } from "react";
import type { ConversationInfo, Exchange, MapState } from "../shared.ts";

/** What the page works out from the map's state. */

const same = <T,>(a: readonly T[] | undefined, b: readonly T[]) => !!a && a.length === b.length && a.every((item, index) => item === b[index]);

/** Each conversation's exchanges. A list stays the same object while nothing in it changes, so only what changed is drawn again. */
export function useByConversation(exchanges: Exchange[]): Map<string, Exchange[]> {
  const before = useRef(new Map<string, Exchange[]>());
  const now = new Map<string, Exchange[]>();
  for (const item of exchanges) now.set(item.conversationId, [...(now.get(item.conversationId) ?? []), item]);
  for (const [id, list] of now) {
    list.sort((a, b) => a.number - b.number);
    const old = before.current.get(id);
    if (same(old, list)) now.set(id, old!);
  }
  return (before.current = now);
}

/** `value`, but the same object as last time while `key` is the same. */
export function useStable<T>(value: T, key: string): T {
  const kept = useRef({ key, value });
  if (kept.current.key !== key) kept.current = { key, value };
  return kept.current.value;
}

export type Status = { label: string; kind: "working" | "asking" | "failed" | "new" | "quiet" };

export function statusOf(conversation: ConversationInfo, exchanges: Exchange[]): Status {
  const open = exchanges.filter((item) => !item.closed);
  if (open.some((item) => item.state === "waiting" || item.state === "held")) return { label: "Needs your answer", kind: "asking" };
  if (open.some((item) => item.state === "running" || item.state === "queued")) return { label: "Working", kind: "working" };
  if (open.some((item) => item.state === "failed")) return { label: "Failed", kind: "failed" };
  if (conversation.unread) return { label: "New answer", kind: "new" };
  return { label: exchanges.length === 1 ? "1 question" : `${exchanges.length} questions`, kind: "quiet" };
}

export const nameOf = (conversation: ConversationInfo | undefined) => conversation?.name || "New conversation";
/** The conversation another one branched off from. */
export const parentOf = (conversation: ConversationInfo, exchanges: Exchange[]) =>
  conversation.from && exchanges.find((item) => item.id === conversation.from!.exchange)?.conversationId;

/** The conversations that cannot be removed: the locked ones, and those they branched from, because branches on the same canvas go along. */
export function keptBy(locked: (id: string) => boolean, conversations: readonly ConversationInfo[], exchanges: Exchange[]): Map<string, ConversationInfo> {
  const kept = new Map<string, ConversationInfo>();
  for (const one of conversations.filter((one) => !one.removed && locked(one.id)))
    for (let at: ConversationInfo | undefined = one; at && !kept.has(at.id); ) {
      kept.set(at.id, one);
      const parent = parentOf(at, exchanges);
      const { tab }: ConversationInfo = at;
      at = conversations.find((other) => other.id === parent && other.tab === tab);
    }
  return kept;
}

/** What a conversation was given, in any of its own questions. */
export const usedBy = (exchanges: Exchange[]) => [...new Set(exchanges.flatMap((item) => item.used?.map((one) => one.id) ?? []))];

/** One colour per branch of a first conversation, shared by everything that grew from it. */
export function huesOf(state: MapState): Map<string, string> {
  const hues = new Map<string, string>();
  const parents = new Map(state.conversations.map((item) => [item.id, parentOf(item, state.exchanges)]));
  let next = 0;
  for (const { id } of state.conversations) {
    const parent = parents.get(id);
    if (parent) hues.set(id, hues.get(parent) ?? `var(--h${(next++ % 6) + 1})`);
  }
  return hues;
}
