import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});

test("a frame keeps its title and place after a restart, can be removed and comes back", async () => {
  const tab = p.map().tabs[0]!.id;
  const frame = { id: "f", tab, title: "  Open   questions ", removed: false };
  await p.project.setLayout([{ id: "f", x: 1, y: 2, w: 3, h: 4 }], "page");
  expect(p.map().layout.some((node) => node.id === "f")).toBe(false);
  await p.project.setFrame(frame);
  await p.project.setLayout([{ id: "f", x: 24, y: 48, w: 720, h: 480 }], "page");
  await p.project.setFrame({ ...frame, title: "Decided", removed: true });
  await p.project.close();
  p = await openProject(base);
  expect(p.map().frames).toEqual([{ id: "f", tab, title: "Decided", removed: true }]);
  expect(p.map().layout.find((node) => node.id === "f")).toMatchObject({ x: 24, y: 48, w: 720, h: 480 });
  await p.project.setFrame({ ...frame, title: " ", removed: false });
  expect(p.map().frames).toEqual([{ id: "f", tab, title: "Frame", removed: false }]);
});

test("a frame stays on its canvas, and is never made of something else or on a canvas that is not there", async () => {
  const main = p.map().tabs[0]!.id;
  await p.project.addTab("other-canvas", "Other");
  await p.project.conversation(p.fake.model, "other-canvas");
  await p.project.setFrame({ id: "f", tab: main, title: "One", removed: false });
  await p.project.setFrame({ id: "f", tab: "other-canvas", title: "Two", removed: false });
  expect(p.map().frames).toEqual([{ id: "f", tab: main, title: "Two", removed: false }]);
  await expect(p.project.setFrame({ id: p.id, tab: main, title: "No", removed: false })).rejects.toThrow("not a frame");
  await expect(p.project.setFrame({ id: "g", tab: "nowhere", title: "No", removed: false })).rejects.toThrow("removed");
});

test("a frame and a note keep a colour, and only the six there are", async () => {
  const tab = p.map().tabs[0]!.id;
  const frame = { id: "f", tab, title: "One", removed: false };
  await p.project.setFrame({ ...frame, colour: "blue" });
  // A page of before there were colours says nothing about them.
  await p.project.setFrame({ ...frame, title: "Two" });
  await p.project.addItem({ id: "n", kind: "note", text: "# Plan\n\nwords", attach: p.id });
  const note = () => p.map().items.find((one) => one.id === "n")!;
  const before = note();
  await p.project.setColour("n", "yellow");
  // Its words, its file and what an agent was told of them are as they were.
  expect(note()).toEqual({ ...before, colour: "yellow" });
  await p.project.editItem("n", "# Plan\n\nother words", note().stamp);
  await expect(p.project.setColour("n", "pink")).rejects.toThrow("Unknown colour");
  await expect(p.project.setFrame({ ...frame, colour: "pink" })).rejects.toThrow("Unknown colour");
  await expect(p.project.setColour(p.id, "red")).rejects.toThrow("not here");
  await p.project.addItem({ id: "l", kind: "link", text: "https://example.com/" });
  await expect(p.project.setColour("l", "red")).rejects.toThrow("Only notes");
  await p.project.close();
  p = await openProject(base);
  expect([note().colour, note().text, p.map().frames[0]]).toEqual(["yellow", "# Plan\n\nother words", { ...frame, title: "Two", colour: "blue" }]);
  await p.project.setFrame({ ...frame, colour: null });
  await p.project.setColour("n", null);
  expect([note().colour, p.map().frames[0]!.colour]).toEqual([undefined, undefined]);
});

test("a colour is no change that an agent is told of", async () => {
  await p.project.addItem({ id: "n", kind: "note", text: "The plan of the week", attach: p.id });
  await p.project.ask(p.id, crypto.randomUUID(), "What is this?", ["n"]);
  await p.ended();
  await p.project.setColour("n", "red");
  await p.project.ask(p.id, crypto.randomUUID(), "And now?", ["n"]);
  await p.ended();
  expect(p.map().items[0]!.version).toBe(1);
  expect(p.view().exchanges.at(-1)!.used ?? []).toEqual([]);
});
