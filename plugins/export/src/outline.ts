import type { Board, BoardBox } from "../../../src/plugin-api.ts";

/** A part of a page: a frame with what is in it, or what stands in none. */
export type Part = { title?: string; boxes: BoardBox[] };

/** In rows from the top, and from left to right in each. Boxes that begin at nearly the same height are one row. */
function inOrder(boxes: readonly BoardBox[]): BoardBox[] {
  const rows: BoardBox[][] = [];
  for (const box of boxes.toSorted((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && box.y < row[0]!.y + 60) row.push(box);
    else rows.push([box]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

/** A canvas in the order in which one would read it: first what is in no frame, then frame by frame. */
export function outlineOf({ boxes, frames }: Board): Part[] {
  const named = frames.toSorted((a, b) => a.y - b.y || a.x - b.x).map(({ id, title }): Part => ({ title: title.trim() || "Frame", boxes: inOrder(boxes.filter(({ frame }) => frame === id)) }));
  return [{ boxes: inOrder(boxes.filter(({ frame }) => !frame)) }, ...named].filter((part) => part.boxes.length);
}

/** What a box is connected to. Each connection is said once, where it begins. */
export function leadsTo(board: Board, id: string): { says: string; box: BoardBox }[] {
  const says = { branch: "Goes on in", made: "Made", given: "Given to" };
  return board.lines.filter(({ from }) => from === id).flatMap(({ to, kind }) => { const box = board.boxes.find((one) => one.id === to); return box ? [{ says: says[kind], box }] : []; });
}
