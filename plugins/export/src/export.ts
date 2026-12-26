import type { Board, Exporter } from "../../../src/plugin-api.ts";
import { mapOf } from "./map.ts";
import { canvasOf } from "./obsidian.ts";

/** One entry for each format in plugin.json. */
export const FORMATS: Record<string, { end: string; make(board: Board): string }> = {
  obsidian: { end: ".canvas", make: canvasOf },
  map: { end: ".svg", make: mapOf },
};

const run: Exporter = ({ format, board }) => {
  const { end, make } = FORMATS[format]!;
  return { files: [{ name: `${board.name}${end}`, text: make(board) }] };
};
export default run;
