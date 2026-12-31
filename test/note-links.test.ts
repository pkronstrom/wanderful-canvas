import { expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open, type Canvas } from "../src/overview.ts";
import { nameAt, offered, withLink } from "../src/page/typed-link.ts";
import { linkable, mentions } from "../src/page/refs.ts";
import type { Item, MapState } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";
import { leadsTo, linksOf, nameTo, relinked } from "../src/note-links.ts";

const tabs = [{ id: "one", name: "Ideas" }, { id: "two", name: "Work: now" }];
const box = (id: string, tab: string, title: string, path?: string) => ({ id, tab, title, path });

test("links are found as Obsidian writes them, and not in code", () => {
  expect(linksOf("See [[Soil]], [[Work/Ferns#Water|the ferns]].").map(({ name, part, says }) => [name, part, says])).toEqual([["Soil", "", "Soil"], ["Work/Ferns", "#Water", "the ferns"]]);
  for (const text of ["", "[[]]", "[[ ]]", "[[a\nb]]", "![[picture.png]]", "`[[Soil]]`", "``a ` [[Soil]]``", "```\n[[Soil]]\n```", "~~~\n[[Soil]]", "[a](b) [c]"]) expect([text, linksOf(text)]).toEqual([text, []]);
  expect(linksOf("```\n[[No]]\n```\n[[Yes]] `x` [[Also]]").map((one) => one.name)).toEqual(["Yes", "Also"]);
});

test("a name leads to the box with that title or file, on the same canvas first", () => {
  const boxes = [box("far", "two", "Soil", "Work now/Soil.md"), box("near", "one", "Soil", "Soil.md"), box("second", "one", "Soil", "Soil 2.md"), box("pdf", "two", "Report.pdf", "Work now/files/Report.pdf"), box("odd", "one", "Why: a/b?", "Why a b.md")];
  const to = (name: string, tab = "one") => leadsTo(name, tab, boxes, tabs)?.id;
  expect([to("Soil"), to("soil.md"), to("Soil", "two"), to("Work now/Soil"), to("Ideas/Soil", "two"), to("Soil 2"), to("Report.pdf"), to("Why a b"), to("Why: a/b?")]).toEqual(["near", "near", "far", "far", "near", "second", "pdf", "odd", "odd"]);
  expect([to("Sand"), to("Ideas/Report.pdf"), to("...")]).toEqual([undefined, undefined, undefined]);
  // Every name that is written leads back to its box.
  for (const one of boxes) for (const tab of ["one", "two"]) expect(leadsTo(nameTo(one, tab, boxes, tabs)!, tab, boxes, tabs)?.id).toBe(one.id);
  expect([nameTo(boxes[0]!, "one", boxes, tabs), nameTo(boxes[0]!, "two", boxes, tabs), nameTo(boxes[2]!, "one", boxes, tabs)]).toEqual(["Work now/Soil", "Soil", "Soil 2"]);
});

test("a new name goes into the links, and all else in the text stays", () => {
  const text = "[[Soil]] and [[Soil#Wet|mud]], [[Sand]], `[[Soil]]`";
  expect(relinked(text, ({ name }) => (name === "Soil" ? "Earth" : undefined))).toBe("[[Earth]] and [[Earth#Wet|mud]], [[Sand]], `[[Soil]]`");
  expect(relinked(text, () => undefined)).toBe(text);
});

test("a renamed box takes the links to it along, on every canvas, and only those", async () => {
  const { base, root } = folders();
  const p = await openProject(base);
  const now = Date.now;
  const later = async () => { Date.now = () => now() + 6000; try { await p.project.checkFiles(); } finally { Date.now = now; } };
  const item = (id: string) => p.map().items.find((one) => one.id === id)!;
  try {
    await p.project.addTab("other", "Other");
    await p.project.addItem({ id: "soil", kind: "note", text: "# Soil" });
    await p.project.addItem({ id: "near", kind: "note", text: "See [[Soil]], [[Soil|mud]] and [[Sand]]" });
    await p.project.addItem({ id: "far", kind: "note", text: "Also [[soil#Wet]]" }, { tab: "other" });
    await p.project.editItem("soil", "# Earth\n\nSee [[Soil]]", item("soil").stamp);
    // While it is written, its name can still change.
    expect(item("near").text).toContain("[[Soil]]");
    await later();
    expect(item("soil")).toMatchObject({ title: "Earth", path: "Earth.md", text: "# Earth\n\nSee [[Earth]]" });
    expect([item("near").text, item("far").text]).toEqual(["See [[Earth]], [[Earth|mud]] and [[Sand]]", "Also [[Earth#Wet]]"]);
    expect(readFileSync(join(root, ".wanderful", item("near").path!), "utf8")).toBe(item("near").text);
    // A conversation has a name too, and what another program wrote meanwhile is not lost.
    await p.project.rename(p.id, "Ferns");
    await p.project.editItem("near", "Asked in [[Ferns]]", item("near").stamp);
    await p.project.rename(p.id, "Mosses");
    expect(item("near").text).toBe("Asked in [[Mosses]]");
    writeFileSync(join(root, ".wanderful", item("near").path!), "Theirs [[Mosses]]");
    await p.project.rename(p.id, "Lichen");
    expect(readFileSync(join(root, ".wanderful", item("near").path!), "utf8")).toStartWith("Theirs");
  } finally {
    await p.project.close();
    rmSync(base, { recursive: true, force: true });
  }
});

const note = (id: string, tab: string, title: string, text = "", more: Partial<Item> = {}) => ({ id, tab, kind: "note", title, text, attached: [], removed: false, private: false, version: 1, ...more }) as Item;

test("agents hear where the links of a note lead and which notes link to a box, and nothing of what is hidden", async () => {
  const items = [note("aaaa1111", "one", "Soil", "See [[Ferns]] and [[Nothing]]"), note("bbbb2222", "two", "Ferns", "x")];
  const canvas = { name: "p", tabs, conversations: [], exchanges: [], items, private: new Map(), textOf: async (one: Item) => one.text } as unknown as Canvas;
  expect((await open(canvas, "aaaa1111")).text).toContain('(Its [[links]] lead to bbbb2222 "Ferns" in the canvas "Work: now".)');
  expect((await open(canvas, "bbbb2222")).text).toContain('(Mentioned in aaaa1111 "Soil" in the canvas "Ideas".)');
  expect((await open({ ...canvas, items: items.slice(1) }, "bbbb2222")).text).not.toContain("Mentioned");
});

test("a box says which notes mention it, each once, and not itself", () => {
  const state = { tabs: tabs.map((one) => ({ ...one, removed: false })), conversations: [], exchanges: [], frames: [], items: [note("a", "one", "Soil", "[[Soil]] [[Ferns]] [[Ferns|f]]"), note("b", "two", "Ferns"), note("c", "one", "Gone", "[[Ferns]]", { removed: true })] } as unknown as MapState;
  expect(mentions(state, "two", linkable(state))).toEqual([["b", [{ id: "a", title: "Soil" }]]]);
  expect(mentions(state, "one", linkable(state))).toEqual([]);
});

test("a name is offered while it is typed after two brackets, and picking it closes the link", () => {
  expect([nameAt("a [[So", 6), nameAt("[[", 2), nameAt("[[So]] b", 8), nameAt("![[So", 5), nameAt("[[a|b", 5), nameAt("[So", 3)]).toEqual(["So", "", undefined, undefined, undefined, undefined]);
  expect(withLink("a [[So b", 6, "Soil")).toEqual({ text: "a [[Soil]] b", caret: 10 });
  expect(withLink("a [[Sand]] b", 6, "Soil")).toEqual({ text: "a [[Soil]] b", caret: 10 });
  const all = [["1", "two", "Soil far"], ["2", "one", "Wet soil"], ["3", "one", "Soil"], ["4", "one", "Sand"], ["me", "one", "Soil too"]].map(([id, tab, title]) => ({ id: id!, tab: tab!, title: title!, kind: "note" as const }));
  expect(offered("soil", { id: "me", tab: "one" }, { boxes: all, tabs, frames: [] }).map((one) => one.id)).toEqual(["3", "2", "1"]);
});
