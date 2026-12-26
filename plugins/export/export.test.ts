import { expect, test } from "bun:test";
import manifest from "./plugin.json";
import run, { FORMATS } from "./src/export.ts";

test("each format of plugin.json makes one file with the name of the canvas and the right end", async () => {
  const { formats } = manifest.attaches[0]!;
  expect(formats.map(({ id }) => id)).toEqual(Object.keys(FORMATS));
  for (const { id, end } of formats) {
    const board = { project: "P", name: "Main", boxes: [{ id: "a", kind: "note", title: "Plan", x: 0, y: 0, w: 250, h: 100 }], frames: [], lines: [] };
    const { files } = await run({ format: id, board });
    expect(files).toEqual([{ name: `Main${end}`, text: FORMATS[id]!.make(board) }]);
  }
});
