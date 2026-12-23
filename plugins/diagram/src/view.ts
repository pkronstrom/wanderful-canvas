/** Where the drawing is on the screen: its corner, and how large. */
export type View = { x: number; y: number; k: number };
export type Size = { width: number; height: number };

/** All of the drawing in the middle. A small one grows only a little. */
export function fit(drawing: Size, room: Size, edge: number, most: number): View {
  const k = Math.max(0.001, Math.min(most, (room.width - 2 * edge) / Math.max(1, drawing.width), (room.height - 2 * edge) / Math.max(1, drawing.height)));
  return { x: (room.width - drawing.width * k) / 2, y: (room.height - drawing.height * k) / 2, k };
}
/** What is under the point stays there. */
export function zoom({ x, y, k }: View, by: number, at: { x: number; y: number }): View {
  // One that is far out already, because the drawing is huge, does not jump.
  const next = Math.min(10, Math.max(Math.min(0.1, k), k * by));
  return { x: at.x - ((at.x - x) * next) / k, y: at.y - ((at.y - y) * next) / k, k: next };
}
/** What was kept from last time, which can be anything. */
export function readView(text: string): View | undefined {
  try {
    const { x, y, k } = JSON.parse(text);
    return [x, y, k].every(Number.isFinite) && k > 0 && k <= 10 ? { x, y, k } : undefined;
  } catch {
    return undefined;
  }
}
