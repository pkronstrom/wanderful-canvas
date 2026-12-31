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

test("a column keeps which boxes it holds and their order, and a box is in one column at most", async () => {
  const tab = p.map().tabs[0]!.id;
  await p.project.addTab("other-canvas", "Other");
  for (const id of ["a", "b", "c"]) await p.project.addItem({ id, kind: "note", text: id });
  const column = (id: string, boxes?: string[], more: object = {}) => p.project.setFrame({ id, tab, title: id, removed: false, ...(boxes && { boxes }), ...more });
  const held = () => Object.fromEntries(p.map().frames.map((one) => [one.id, one.boxes]));
  await column("one", ["b", "a", "b", "nobody", p.id]);
  await column("two", ["c"]);
  expect(held()).toEqual({ one: ["b", "a"], two: ["c"] });
  await column("two", ["a", "c"]);
  expect(held()).toEqual({ one: ["b"], two: ["a", "c"] });
  // An undo gives the first column its box back, and then takes the second one away with its list.
  await column("one", ["b", "a"]);
  await column("three", ["a"]);
  await column("one", ["b", "a"]);
  await column("three", ["a"], { removed: true });
  expect(held()).toEqual({ one: ["b", "a"], two: ["c"], three: ["a"] });
  await column("three", [], { removed: true });
  await column("two", ["a", "c"]);
  // Whoever says nothing about the boxes, such as a page of before there were columns, takes none out.
  await column("two", undefined, { title: "Second", colour: "red" });
  // What is in the bin keeps its place.
  await p.project.removeItem("a", true);
  await column("frame");
  // A column becomes a frame and, when that is taken back, a column again.
  await p.project.setFrame({ id: "three", tab, title: "three", removed: false, boxes: null });
  expect(held().three).toBeUndefined();
  await column("three", ["b"]);
  expect(held()).toEqual({ one: [], two: ["a", "c"], three: ["b"], frame: undefined });
  await column("one", ["b"]);
  await p.project.close();
  p = await openProject(base);
  expect(held()).toEqual({ one: ["b"], two: ["a", "c"], three: [], frame: undefined });
});

test("a copied column holds the copies of its boxes, and the first one keeps its own", async () => {
  const tab = p.map().tabs[0]!.id;
  for (const id of ["a", "b", "c"]) await p.project.addItem({ id, kind: "note", text: id });
  await p.project.setFrame({ id: "one", tab, title: "One", removed: false, boxes: ["b", "c", "a"] });
  // One of its boxes is not copied along.
  await p.project.duplicate({ items: [["a", "a-copy"], ["b", "b-copy"]], frames: [["one", "one-copy"]] });
  expect(p.map().frames.map((one) => [one.id, one.boxes])).toEqual([["one", ["b", "c", "a"]], ["one-copy", ["b-copy", "a-copy"]]]);
});
