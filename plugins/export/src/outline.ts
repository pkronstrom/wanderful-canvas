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

/** What a box is connected to. Each connection is said once, where it begins, but one from a frame at the box where it ends. `box`: missing when it is a frame. */
export function leadsTo(board: Board, id: string): { says: string; title: string; box?: BoardBox }[] {
  const says = { branch: "Goes on in", made: "Made", given: "Given to" };
  const boxOf = (id: string) => board.boxes.find((one) => one.id === id);
  const frameOf = (id: string) => { const found = board.frames.find((one) => one.id === id); return found && (found.title.trim() || "Frame"); };
  const given = board.lines.filter(({ from }) => from === id).flatMap(({ to, kind }) => { const box = boxOf(to); return box ? [{ says: says[kind], title: box.title, box }] : []; });
  const drawn = (board.relations ?? []).flatMap(({ from, to, label, plain }) => {
    const words = label?.replace(/\s+/g, " ").trim();
    if (from === id) {
      const box = boxOf(to), title = box?.title ?? frameOf(to);
      return title === undefined ? [] : [{ says: words || (plain ? "Goes with" : "Leads to"), title, ...(box && { box }) }];
    }
    const frame = to === id ? frameOf(from) : undefined;
    return frame === undefined ? [] : [{ says: words ? `${words}, from` : "From", title: frame }];
  });
  return [...given, ...drawn];
}
