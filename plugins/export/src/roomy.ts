import type { Board, BoardArea } from "../../../src/plugin-api.ts";

/**
 * The same canvas with boxes as high as `heightOf` says, where that is more than now. What stood below a box still does, with the same gap, also in
 * other columns, so rows stay rows. A frame grows with what is in it.
 */
export function roomy(board: Board, heightOf: (box: Board["boxes"][number]) => number): Board {
  const high = new Map<BoardArea, number>(board.boxes.map((box) => [box, Math.max(box.h, Math.ceil(heightOf(box)))]));
  const frames = new Set<BoardArea>(board.frames);
  const all: BoardArea[] = [...board.frames, ...board.boxes];
  const isIn = (one: BoardArea, frame: BoardArea) => one !== frame && one.x >= frame.x && one.y >= frame.y && one.x + one.w <= frame.x + frame.w && one.y + one.h <= frame.y + frame.h && one.w * one.h < frame.w * frame.h;
  const tops = new Map<BoardArea, number>();
  // From the top down: what is above is known by then. Each looks only at what ends before it begins.
  const ends = new Map<BoardArea, number>();
  const topOf = (one: BoardArea): number => {
    const known = tops.get(one);
    if (known !== undefined) return known;
    const top = all.reduce((most, above) => (above !== one && above.h > 0 && above.y + above.h <= one.y ? Math.max(most, endOf(above) + one.y - above.y - above.h) : most), one.y);
    tops.set(one, top);
    return top;
  };
  const endOf = (one: BoardArea): number => {
    const known = ends.get(one);
    if (known !== undefined) return known;
    const own = topOf(one) + (high.get(one) ?? one.h);
    const end = frames.has(one) ? all.reduce((most, inside) => (isIn(inside, one) ? Math.max(most, endOf(inside) + one.y + one.h - inside.y - inside.h) : most), own) : own;
    ends.set(one, end);
    return end;
  };
  const moved = <T extends BoardArea>(one: T): T => ({ ...one, y: topOf(one), h: endOf(one) - topOf(one) });
  // In order, so that no chain of calls gets long.
  for (const one of all.toSorted((a, b) => a.y - b.y)) topOf(one);
  return { ...board, boxes: board.boxes.map(moved), frames: board.frames.map(moved) };
}
