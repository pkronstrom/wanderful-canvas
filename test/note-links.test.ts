import { expect, test } from "bun:test";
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
