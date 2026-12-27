import type { Board, BoardBox, Text } from "../../../src/plugin-api.ts";
import { drawn, n, stripOf, textAt } from "./map.ts";
import { roomy } from "./roomy.ts";
import { bodyOf, linesOf, readable, safe } from "./text.ts";

/** The whole canvas as one picture. Boxes are as high as their words need, and what is below them moves down. */
const [SIZE, SMALL, STEP, PAD] = [14, 13, 18, 10];
/** Starts a line that was a heading. */
const HEADING = "\u0001";

type Row = { text: string; bold: boolean };
type Laid = { rows: Row[]; picture: number };
function layOut(box: BoardBox): Laid {
  const width = box.w - 2 * PAD;
  const wrap = (text: string, bold: boolean, size: number): Row[] => (text.trim() ? linesOf(text, width, size, Infinity).map((text) => ({ text, bold })) : [{ text: "", bold }]);
  const title = wrap(box.title.replace(/\s+/g, " "), true, SIZE);
  // The row of dashes in a table says nothing here.
  const body = [box.address, bodyOf(box).replace(/^\|?[ :|-]*-{3}[ :|-]*\|[ :|-]*\n/gm, "")].filter(Boolean).join("\n\n");
  const words = body && readable(body.replace(/^#{1,6}[ \t]+/gm, HEADING));
  const rows = words ? words.split("\n").flatMap((line) => wrap(line.replaceAll(HEADING, ""), line.startsWith(HEADING), SMALL)) : [];
  return {
    rows: [...title, ...(rows.length ? [{ text: "", bold: false }, ...rows] : [])],
    // As high as on the canvas, where the title takes a row too.
    picture: box.mime?.startsWith("image/") ? Math.max(Math.round(width * 0.6), box.closed ? 0 : box.h - (title.length + 1) * STEP) : 0,
  };
}

export function pictureOf(board: Board): Text {
  const laid = new Map(board.boxes.map((box) => [box.id, layOut(box)]));
  return drawn(roomy(board, ({ id }) => { const { rows, picture } = laid.get(id)!; return rows.length * STEP + picture + 2 * PAD; }), 1, (box) => {
    const { id, kind, title, x, y, w, h } = box;
    const { rows, picture } = laid.get(id)!;
    return [
      `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"><title>${safe(title)}</title><rect class="box${kind === "conversation" ? " talk" : ""}" x="1" y="1" width="${n(w - 2)}" height="${n(h - 2)}" rx="5"/>${stripOf(box)}\n`,
      ...rows.map(({ text, bold }, at) => (text ? textAt(bold ? "title" : "plain", PAD, PAD + SMALL + at * STEP, at && !bold ? SMALL : SIZE, text) + "\n" : "")),
      ...(picture ? [`<image x="${PAD}" y="${n(rows.length * STEP + PAD)}" width="${n(w - 2 * PAD)}" height="${n(picture)}" href="`, { box: id }, `"/>`] : []),
      "</svg>",
    ];
  });
}
