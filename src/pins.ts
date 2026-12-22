import { shortId } from "./items.ts";
import { lineOf } from "./path.ts";
import type { ConversationInfo, Exchange, Item, Told } from "./shared.ts";

/** More would cost words in every conversation. Agents find the rest by searching. */
export const MAX_PINS = 50;

type Conversations = readonly (Pick<ConversationInfo, "id" | "from"> & Partial<ConversationInfo>)[];
const wordOf = { note: "note", link: "link", image: "picture", file: "file" } as const;
const clean = (title: string) => title.replace(/\s+/g, " ").trim().slice(0, 120);

/** What a conversation has to be told about pinned boxes with its next question: only what changed since it was last told. */
export function pinsFor(conversationId: string, items: readonly Item[], conversations: Conversations, exchanges: readonly Exchange[]): Told[] {
  const told = new Map<string, Told>();
  for (const exchange of lineOf(conversationId, conversations, exchanges))
    if (exchange.sent || (!exchange.closed && exchange.state !== "failed")) for (const one of exchange.told ?? []) told.set(one.id, one);
  // Conversations last: there are few of them, and the first ones are left out when there are too many.
  const pinned: Told[] = [
    ...items.filter((one) => one.pinned && !one.removed && !one.private).map(({ id, kind, title }) => ({ id, what: wordOf[kind], title: clean(title) })),
    ...conversations.filter((one) => one.pinned && !one.removed && !one.private && one.id !== conversationId).map(({ id, name }) => ({ id, what: "conversation", title: clean(name ?? "") || "New conversation" })),
  ];
  const now = new Set(pinned.map((one) => one.id));
  return [
    ...pinned.slice(-MAX_PINS).filter(({ id, title }) => { const before = told.get(id); return !before || before.gone || before.title !== title; }),
    ...[...told.values()].filter((one) => !one.gone && !now.has(one.id) && one.id !== conversationId).map((one) => ({ ...one, gone: true })),
  ];
}

/** The words an agent gets about them. */
export function pinText(told: readonly Told[]): string {
  const list = (some: readonly Told[]) => some.map(({ id, what, title }) => `- ${shortId(id)} ${what} "${title}"`).join("\n");
  const here = told.filter((one) => !one.gone), gone = told.filter((one) => one.gone);
  return [
    here.length ? `Pinned on the canvas for every conversation. Only the names are given here; open one with canvas_open when it matters:\n${list(here)}` : "",
    gone.length ? `No longer pinned:\n${list(gone)}` : "",
  ].filter(Boolean).join("\n\n");
}
