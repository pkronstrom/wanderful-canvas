import type { NodeLayout } from "./shared.ts";

/** Said by the page and by the server, for the same reason. */
export const lockedSays = (title: string) => `“${title}” is locked, so it stays. Unlock it first, in its menu.`;

/**
 * What is stored when a place is sent for a box. A locked box keeps its place and size until it is unlocked in so many
 * words: who sends a place without knowing of the lock must not take it off. Its layer can still change.
 */
export function withLock(known: NodeLayout | undefined, wanted: NodeLayout): NodeLayout {
  if (wanted.locked === false) return { ...wanted, locked: undefined };
  return known?.locked ? { ...known, z: wanted.z } : wanted;
}
