import type { Target } from "../ref-link.ts";
import type { MapState } from "../shared.ts";

/** Where a target is now. Nothing when it was removed, or its canvas was. After an earlier question was asked again, an answer can be in another conversation. */
export function placeOf(state: MapState, to: Target): { id: string; tab: string; answer?: string } | undefined {
  const isThere = (tab: string) => state.tabs.some((one) => one.id === tab && !one.removed);
  if ("canvas" in to) return isThere(to.canvas) ? { id: to.canvas, tab: to.canvas } : undefined;
  const id = to.answer ? state.exchanges.find((one) => one.id === to.answer)?.conversationId : to.box;
  const found = [...state.conversations, ...(to.answer ? [] : state.items)].find((one) => one.id === id && !one.removed);
  return found && isThere(found.tab) ? { id: found.id, tab: found.tab, answer: to.answer } : undefined;
}
