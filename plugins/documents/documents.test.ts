import { expect, test } from "bun:test";
import { join } from "node:path";
import type { FileReader } from "../../src/plugin-api.ts";
import { headOf, tidy } from "./src/words.ts";

// The built script: some of the package only works once it is bundled. built.test.ts says when it is older than src/.
const read = (await import(join(import.meta.dir, "dist/read.js"))).default as FileReader;

// Made with the generator of the same package, from the same few lines.
const textOf = async (name: string) => (await read({ name, bytes: await Bun.file(join(import.meta.dir, "samples", name)).bytes() }))!.text;
const headings = (text: string) => text.match(/^#+ .*/gm);

test.each(["plan.epub", "plan.docx", "plan.odt", "plan.rtf"])("%s gives headings, a table, a list and links", async (name) => {
  const text = await textOf(name);
  expect(headings(text)).toEqual(["# Garden plan", "## Costs", "## Steps"]);
  expect(text).toContain("Ferns go **north**, see [the shop](https://shop.example/a_%28b%29).");
  expect(text).toContain("| What | Euro |\n| --- | --- |\n| Ferns | 12 |");
  expect(text).toMatch(/^\d\. .*Dig\n/m);
  expect(text).not.toMatch(/\{#|<a id|^---|\]\(image/m);
});

test.each(["plan.pptx", "plan.odp"])("%s gives a section for each slide, with its title", async (name) => {
  const text = await textOf(name);
  expect(headings(text)).toEqual(["# plan", "## Slide 1: Garden plan", "## Slide 2: Costs", "## Slide 3: Steps", "## Slide 4: Steps", "## Slide 5: Steps"]);
  expect(text).toContain("| Ferns | 12 |");
});

test.each(["plan.xlsx", "plan.ods"])("%s gives a section for each sheet", async (name) => {
  const text = await textOf(name);
  expect(headings(text)).toEqual(["# plan", "## Costs", "## Text"]);
  expect(text).toContain("| Ferns | 12 |");
});

test("what is no document says so", async () => {
  const wrong = (bytes: Uint8Array) => Promise.resolve(read({ name: "a.docx", bytes })).then((got) => got?.text, (error) => error.message);
  expect(await wrong(new Uint8Array([1, 2, 3, 4]))).toBe("It may be broken, or of another kind than its name says.");
  const whole = await Bun.file(join(import.meta.dir, "samples/plan.docx")).bytes();
  expect(await wrong(whole.slice(0, 2000))).toBe("It may be broken, or of another kind than its name says.");
});

test("the name of the file is the title when the document has none that says something", () => {
  expect(headOf({ title: "Untitled", author: " " }, "My trip.epub")).toEqual({ title: "# My trip", about: "" });
  expect(headOf({ title: "War\nand *Peace*", author: "Leo Tolstoy" }, "x.epub")).toEqual({ title: "# War and \\*Peace\\*", about: "By Leo Tolstoy" });
});

test("only what leads inside the document is taken out", () => {
  expect(tidy("---\ntitle: \"X\"\n---\n\n# A<br>B {#a-b}\n\nSee [one](ch1.xhtml#x), [two](https://two.example) and <a id=\"q\"></a>this.\n\n![](a.png)\n![A cat](a.png)")).toBe("# A B\n\nSee one, [two](https://two.example) and this.\n\n(Picture: A cat)");
  expect(tidy("```\n# not {#a} [x](y)\n```")).toBe("```\n# not {#a} [x](y)\n```");
  expect(tidy("One\n\n---\n\nTwo")).toBe("One\n\n---\n\nTwo");
});
