import { expect, test } from "bun:test";
import { type Commands, onlyViewing } from "../src/page/commands.ts";

const NAMES = ["ask", "rewind", "branch", "again", "decide", "goOn", "stop", "setMode", "useNewInstructions", "setModel", "rename", "remove", "restore", "arrange", "setFrame", "setFrames", "setColour", "addItem", "editItem", "saveSketch", "saveData", "keepCopy", "recoverItem", "readItem", "saveAsNote", "removeItem", "trashItem", "removeAll", "setPrivate", "setPinned", "attach", "addFiles", "saveFile", "copy", "select", "goTo", "openReader"];

test("view mode refuses what changes the canvas, and leaves reading, answering an agent and words that wait to be saved", async () => {
  const ran: string[] = [];
  const all = Object.fromEntries(NAMES.map((name) => [name, () => void ran.push(name)])) as unknown as Commands;
  const act = onlyViewing(all) as unknown as Record<string, (...given: unknown[]) => unknown>;
  for (const name of NAMES) if (name !== "addItem") await act[name]!([]);
  expect(ran.sort()).toEqual(["copy", "decide", "editItem", "goOn", "goTo", "keepCopy", "openReader", "saveData", "saveFile", "saveSketch", "select", "stop"]);
  await expect(act.addItem!()).rejects.toThrow("view mode");
  const asked: unknown[][] = [];
  onlyViewing({ ...all, decide: (...given: unknown[]) => void asked.push(given) } as Commands).decide("c", "a", "k", true, true);
  // Nor "Always allow", which would only be shown before the switch.
  onlyViewing({ ...all, decide: (...given: unknown[]) => void asked.push(given) } as Commands).decide("c", "a", "k", true, false, "wider");
  expect(asked).toEqual([["c", "a", "k", true, false], ["c", "a", "k", true, false]]);
  // The place of a new box, which the map worked out by itself.
  await act.arrange!([], { silent: true });
  expect(ran).toContain("arrange");
});
