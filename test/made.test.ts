import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { madeBy, zippedBy } from "../src/made.ts";
import type { Board, Format } from "../src/plugin-api.ts";
import { zipOf } from "../src/zip.ts";
import { folders, openProject } from "./helpers.ts";

let base: string;
beforeAll(() => void ({ base } = folders()));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const box = (id: string) => ({ id, kind: "image", title: id, x: 0, y: 0, w: 9, h: 9 });
const board: Board = { project: "P", name: "Main", boxes: [box("pic"), box("gone"), box("words")], frames: [], lines: [] };
const page: Format = { id: "page", name: "Page", end: ".html" };
const contents: Record<string, Uint8Array> = { pic: png, words: Buffer.from("<script>") };
const contentOf = async (id: string) => contents[id];
/** What another program finds in the archive. */
const unzipped = async (zip: Uint8Array, name: string) => {
  const [file, to] = [join(base, `${name}.zip`), join(base, name)];
  writeFileSync(file, zip);
  mkdirSync(to);
  const python = `import sys, zipfile, json\nz = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2]); print(json.dumps(z.namelist()))`;
  const child = Bun.spawn(["python3", "-I", "-c", python, file, to], { stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  if (err) throw new Error(err);
  return { names: JSON.parse(out) as string[], read: (path: string) => readFileSync(join(to, path)) };
};

test("another program reads the archive: folders, names in any language, long and empty files", async () => {
  const long = Buffer.from("words ".repeat(50_000));
  const zip = await zipOf([{ name: "Main.md", bytes: long }, { name: "files/池 & é.png", bytes: png }, { name: "empty.txt", bytes: new Uint8Array() }]);
  expect(zip.length).toBeLessThan(5000);
  const { names, read } = await unzipped(zip, "all");
  expect(names).toEqual(["Main.md", "files/池 & é.png", "empty.txt"]);
  expect([read("Main.md").equals(long), read("files/池 & é.png").equals(png), read("empty.txt").length]).toEqual([true, true, 0]);
});

test("a picture goes where the plugin says, and what is no picture or gone does not", async () => {
  const text = [`<img src="`, { box: "pic" }, `"><img src="`, { box: "gone" }, `"><img src="`, { box: "words" }, `">`];
  expect(await madeBy({ files: [{ name: "a.html", text }] }, page, board, contentOf)).toEqual([{ name: "a.html", text: `<img src="data:image/png;base64,${png.toString("base64")}"><img src="data:,"><img src="data:,">` }]);
  for (const wrong of [[{ box: "secret" }], [{ box: 1 }], [null], [1], {}, 1]) await expect(madeBy({ files: [{ name: "a.html", text: wrong }] }, page, board, contentOf)).rejects.toThrow("It ");
});

test("pictures and files of boxes have a limit together", async () => {
  const large = Buffer.concat([png, Buffer.alloc(35_000_000)]);
  await expect(madeBy({ files: [{ name: "a.html", text: [{ box: "pic" }, { box: "pic" }] }] }, page, board, async () => large)).rejects.toThrow("too much");
});

test("an archive has files of boxes as they are, only of those that were given, and no name that leads out", async () => {
  const { names, read } = await unzipped(await zippedBy({ files: [{ name: "Main.md", text: "hi" }, { name: "files/a.png", box: "pic" }, { name: "files/b.png", box: "gone" }] }, board, contentOf), "boxes");
  expect(names).toEqual(["Main.md", "files/a.png"]);
  expect(read("files/a.png").equals(png)).toBe(true);
  for (const name of ["../a", "/a", "a/../../b", "a//b", "", "a\\b", "a/.", "a\n", "x".repeat(501)]) await expect(zippedBy({ files: [{ name, text: "" }] }, board, contentOf)).rejects.toThrow("cannot be in");
  for (const files of [[{ name: "a", box: "secret" }], [{ name: "a" }], [{ name: "a", box: "pic", text: "" }], [{ name: "a", text: "" }, { name: "A", text: "" }], []]) await expect(zippedBy({ files }, board, contentOf)).rejects.toThrow("It ");
});

test("a project gives the file of a box, also when it changed or is gone", async () => {
  const p = await openProject(base, undefined, undefined, "expanded");
  const { hash } = p.project.addFile(png);
  await p.project.addItem({ id: "pic-00001", kind: "image", name: "dot.png", file: { hash, mime: "image/png" } });
  await p.project.addItem({ id: "note-0001", kind: "note", text: "words" });
  expect([Buffer.from((await p.project.contentOf("pic-00001"))!).equals(png), await p.project.contentOf("note-0001"), await p.project.contentOf("nobody")]).toEqual([true, undefined, undefined]);
  await p.project.removeItem("pic-00001", true);
  expect(await p.project.contentOf("pic-00001")).toBeUndefined();
  await p.project.close();
});
