import type { Board, Exporter, Made, Text } from "../../../src/plugin-api.ts";
import { sceneOf } from "./excalidraw.ts";
import { mapOf } from "./map.ts";
import { archiveOf, markdownOf } from "./markdown.ts";
import { canvasOf } from "./obsidian.ts";
import { pageOf } from "./page.ts";
import { pictureOf } from "./picture.ts";

/** One box by itself gives the file its name. */
const nameOf = ({ name, part, boxes }: Board) => (part && boxes.length === 1 && boxes[0]!.title.trim()) || name;
const one = (end: string, make: (board: Board, name: string) => Text) => (board: Board): Made => { const name = nameOf(board); return { files: [{ name: `${name}${end}`, text: make(board, name) }] }; };

/** One entry for each format in plugin.json. */
export const FORMATS: Record<string, (board: Board) => Made> = {
  markdown: one(".md", markdownOf),
  archive: archiveOf,
  page: one(".html", pageOf),
  pdf: one(".html", pageOf),
  png: one(".svg", pictureOf),
  svg: one(".svg", pictureOf),
  map: one(".svg", (board) => mapOf(board)),
  obsidian: one(".canvas", canvasOf),
  excalidraw: one(".excalidraw", sceneOf),
};

const run: Exporter = ({ format, board }) => FORMATS[format]!(board);
export default run;
