import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readManifest } from "../src/manifest.ts";
import { Plugins } from "../src/plugins.ts";
import { canSeal } from "../src/sealed.ts";
import { isTextFile, wordsRef } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

const sealed = test.if(canSeal());
let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base, undefined, undefined, "expanded");
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const manifest = (read: object = {}, more: object = {}) => ({ api: 2, id: "books", name: "Books", version: "1", description: "Reads", attaches: [{ to: "file.read", run: "read.js", for: [".book", ".trip"], ...read }], ...more });
const tried = (read: object, more?: object) => { try { return readManifest(JSON.stringify(manifest(read, more))); } catch (error) { return (error as Error).message; } };
/** Installs a plugin whose script is this, and switches it on. */
const on = (script: string, read: object = {}, more: object = {}) => {
  const dir = join(base, "books");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "plugin.json"), JSON.stringify(manifest(read, more)));
  writeFileSync(join(dir, "read.js"), script);
  const plugins = new Plugins();
  plugins.add(dir);
  plugins.choose("books", { enabled: true });
  p.project.skillsChanged();
};
const COUNTS = `export default ({ name, bytes }) => ({ text: "# " + name + "\\n\\n" + bytes.length + " bytes, the first is " + bytes[0] });`;
const file = async (name: string, content: Uint8Array) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "file", name, file: { ...p.project.addFile(content), mime: "" } });
  return id;
};
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const textOf = async (id: string) => { const ref = wordsRef(item(id)); return ref && new TextDecoder().decode(await p.project.file(ref.hash)); };
const made = (id: string) => p.until("its text", () => item(id).small && !item(id).reading);
const BINARY = new Uint8Array([7, 0, 1, 2]);

test("a manifest says which files it reads, and not those that Wanderful reads itself", () => {
  expect(tried({})).toMatchObject({ attaches: [{ to: "file.read", run: "read.js", for: [".book", ".trip"] }] });
  for (const end of [".md", ".pdf", ".csv", ".png", ".mp3", ".env"]) expect([end, tried({ for: [end] })]).toEqual([end, "This plugin takes files that Wanderful reads itself."]);
  for (const wrong of [undefined, [], ["book"], "x"]) expect(tried({ for: wrong })).toContain("does not say which files it reads");
  expect(tried({}, { wants: { all: { web: "https://a.example/", why: "x", learns: "y" } } })).toContain("asks for nothing");
});

sealed("the text goes to agents, and the file stays what it is", async () => {
  on(COUNTS);
  const id = await file("War.book", BINARY);
  await made(id);
  expect(await textOf(id)).toBe("# War.book\n\n4 bytes, the first is 7");
  expect([isTextFile(item(id)), item(id).file!.size, item(id).title]).toEqual([false, 4, "War.book"]);
  await p.project.ask(p.id, crypto.randomUUID(), "What is it?", [id]);
  await p.ended();
  const said = JSON.stringify(p.fake.sent.at(-1));
  expect(said).toContain("4 bytes, the first is 7");
  expect(said).toContain("taken by a plugin from the file files/War.book");
  expect(said).not.toContain("changed with edit");
});

sealed("of a file that is text, agents hear that the file itself has to be read before a change", async () => {
  on(COUNTS);
  const id = await file("Alps.trip", new TextEncoder().encode("a b c"));
  await made(id);
  await p.do(["canvas_open", { id }]);
  await p.ended();
  const said = JSON.stringify(p.last());
  expect(said).toContain("This is what a plugin says of the file files/Alps.trip, and not what stands in it. Read the file itself before you change it.");
  expect(said).toContain("5 bytes");
});

sealed("files that were there before are read once the plugin is on, and a file is read again after a change", async () => {
  const id = await file("Alps.trip", new TextEncoder().encode("a b c"));
  expect(item(id).small).toBeUndefined();
  on(COUNTS);
  await made(id);
  expect(await textOf(id)).toContain("5 bytes");
  expect(isTextFile(item(id))).toBe(true);
  writeFileSync(join(root, item(id).path!), "longer words");
  await p.until("the new text", () => item(id).file!.size === 12 && item(id).small, 9000);
  expect(await textOf(id)).toContain("12 bytes");
}, 15_000);

sealed("a script that fails says so in the box, and one that knows nothing changes nothing", async () => {
  on(`export default ({ name }) => { if (name.startsWith("Bad")) throw new Error("No chapters."); };`);
  const [bad, other] = [await file("Bad.book", BINARY), await file("Other.book", BINARY)];
  await p.until("the problem", () => item(bad).reading?.problem);
  expect(item(bad).reading!.problem).toBe("Books could not read this file. No chapters.");
  await p.until("the end", () => !item(other).reading);
  expect([item(other).small, item(other).reading]).toEqual([undefined, undefined]);
});

sealed("a package that is not there is an error that the script can catch", async () => {
  on(`export default async () => { try { await import("no-such-package-here"); } catch { return { text: "caught" }; } };`);
  const id = await file("War.book", BINARY);
  await p.until("its text", () => item(id).small || item(id).reading?.problem);
  expect(await textOf(id)).toBe("caught");
});

sealed("a large file arrives whole, and the script reaches nothing", async () => {
  on(`export default async ({ bytes }) => { let sum = 0; for (const one of bytes) sum += one; const tried = await Promise.allSettled([fetch("https://example.com"), Bun.file("/etc/hosts").text()]); return { text: sum + " " + tried.map((one) => one.status).join(" ") }; };`);
  const id = await file("Big.book", new Uint8Array(19_000_000).fill(1));
  await p.until("its text", () => item(id).small || item(id).reading?.problem, 20_000);
  expect(await textOf(id)).toBe("19000000 rejected rejected");
  const more = await file("Bigger.book", new Uint8Array(20_000_001));
  await p.until("the problem", () => item(more).reading?.problem);
  expect(item(more).reading!.problem).toContain("up to 20 MB");
}, 30_000);

test("off or gone, the file is as before", async () => {
  on(COUNTS);
  new Plugins().choose("books", { enabled: false });
  const id = await file("War.book", BINARY);
  expect([item(id).small, item(id).reading]).toEqual([undefined, undefined]);
});
