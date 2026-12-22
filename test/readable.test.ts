import { afterEach, beforeEach, expect, test } from "bun:test";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Project } from "../src/runs.ts";
import { article, type Readable } from "../src/parse.ts";
import { chaptersIn, readLink } from "../src/readable.ts";
import { folders, openProject } from "./helpers.ts";

const names = async () => ["93.184.216.34"];
const answer = (body: string | Uint8Array, type = "text/html; charset=utf-8") => async () => new Response(body as never, { headers: { "content-type": type } });
const LONG = "Ponds need sun for some hours each day, and shade in the afternoon keeps the water cool. ".repeat(6);
const PAGE = `<html><head><title>Ponds | Site</title><meta property="og:title" content="Ponds"></head><body><nav><a href="/x">Menu</a></nav>
  <article><h1>Ponds</h1><p>${LONG}</p><h2>Plants</h2><p>${LONG} See <a href="/lilies(1)">lilies</a>, <a href="javascript:alert(1)">bad</a>.</p><img src="https://t.example/p.gif?x=1"><script>alert(1)</script></article></body></html>`;
/** A small PDF with these words on its pages. */
const pdf = (...pages: string[]) => {
  const parts = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, at) => `${4 + at * 2} 0 R`).join(" ")}]>>`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  pages.forEach((words, at) => {
    const draw = `BT /F1 12 Tf 50 700 Td (${words}) Tj ET`;
    parts.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + at * 2} 0 R>>`, `<</Length ${draw.length}>>stream\n${draw}\nendstream`);
  });
  let text = "%PDF-1.4\n";
  const at = parts.map((part, index) => { const start = text.length; text += `${index + 1} 0 obj${part}endobj\n`; return start; });
  const xref = text.length;
  text += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((one) => `${String(one).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${parts.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(text);
};

test("a page becomes its article, without menus, pictures and scripts", async () => {
  const { title, text } = await readLink("http://site.example/ponds", { get: answer(PAGE), names });
  expect(title).toBe("Ponds");
  expect(text).toStartWith("# Ponds\n\nsite.example\nhttps://site.example/ponds\n\n");
  expect(text).toContain("## Plants");
  expect(text).toContain("[lilies](https://site.example/lilies%281%29)");
  for (const bad of ["Menu", "alert", "p.gif", "javascript"]) expect([bad, text.includes(bad)]).toEqual([bad, false]);
  expect(() => article("<html><body><div id=app></div></body></html>", new URL("https://a.example"))).toThrow("No text was found");
});

test("other addresses: a PDF, plain words, something else, and the user's own network", async () => {
  const read = (body: string | Uint8Array, type: string) => readLink("https://site.example/a%20plan.pdf", { get: answer(body, type), names });
  const { title, text } = await read(pdf("Dig in April", "Then plant"), "application/octet-stream");
  expect([title, text]).toEqual(["a plan", "# a plan\n\n## Page 1\n\nDig in April\n\n## Page 2\n\nThen plant\n"]);
  expect((await read("a,b", "text/csv")).text).toBe("a,b");
  await expect(read(new Uint8Array([0, 1]), "video/mp4")).rejects.toThrow("no text at this address, but video/mp4");
  await expect(read(pdf(""), "application/pdf")).rejects.toThrow("may be scanned");
  await expect(read("%PDF-1.4 broken", "application/pdf")).rejects.toThrow("could not be read");
  await expect(readLink("http://router.example/", { get: answer(PAGE), names: async () => ["192.168.1.1"] })).rejects.toThrow("not on the public web");
});

test("a video becomes its transcript, from the captions in its own language", async () => {
  const asked: string[] = [];
  const get = async (url: URL) => {
    asked.push(url.href);
    return Response.json({ events: [{ tStartMs: 0 }, { tStartMs: 1000, segs: [{ utf8: "Hello\n" }, { utf8: "there" }] }, { tStartMs: 20_000, segs: [{ utf8: "still *here*" }] }, { tStartMs: 65_000, segs: [{ utf8: "the end" }] }] });
  };
  const track = (language: string, spoken = false) => ({ language, spoken, url: `https://www.youtube.com/api/timedtext?lang=${language}${spoken}` });
  const read = (tracks: ReturnType<typeof track>[], language?: string) => readLink("https://youtu.be/abcdefghijk", { get, names, video: async () => ({ title: "Ponds", channel: "Garden", duration: 3700, language, chapters: [{ title: "Start", at: 0 }, { title: "End", at: 60 }], tracks }) });
  const { title, text } = await read([track("en"), track("fi"), track("fi", true)]);
  expect(asked[0]).toEndWith("lang=fifalse");
  expect(title).toBe("Ponds");
  expect(text).toBe("# Ponds\n\nGarden · 1:01:40\nhttps://www.youtube.com/watch?v=abcdefghijk\n\n## Start\n\n[0:01](https://youtu.be/abcdefghijk?t=1) Hello there still \\*here\\*\n\n## End\n\n[1:05](https://youtu.be/abcdefghijk?t=65) the end\n");
  await read([track("en"), track("fi", true)]);
  expect(asked[1]).toEndWith("lang=fitrue");
  // Dubbed by YouTube: automatic captions in every language, in the order of the alphabet.
  const dubbed = ["ar", "de-DE", "en", "fi"].map((one) => track(one, true));
  await read(dubbed, "fi-FI");
  expect(asked[2]).toEndWith("lang=fitrue");
  await read(dubbed);
  expect(asked[3]).toEndWith("lang=entrue");
  await read([track("ar"), track("en"), ...dubbed], "en-US");
  expect(asked[4]).toEndWith("lang=enfalse");
  await expect(read([])).rejects.toThrow("no captions");
  await expect(read([{ language: "en", spoken: false, url: "https://evil.example/" }])).rejects.toThrow("no captions");
});

test("chapters come from times in the description", () => {
  expect(chaptersIn("Hi\n0:00 Start\n1:30 - Middle\n(1:02:03) End\nmore")).toEqual([{ title: "Start", at: 0 }, { title: "Middle", at: 90 }, { title: "End", at: 3723 }]);
  expect(chaptersIn("See 1:30 for it\n0:00 Start\n9:00 End")).toEqual([]);
});

let base: string, p: Awaited<ReturnType<typeof openProject>>, let_: (found: Readable | Error) => void, asked: string[];
const before = Project.reader;
beforeEach(async () => {
  asked = [];
  Project.reader = (address) => new Promise((done, fail) => { asked.push(address); let_ = (found) => (found instanceof Error ? fail(found) : done(found)); });
  base = folders().base;
  p = await openProject(base);
});
afterEach(async () => {
  Project.reader = before;
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const link = async (text = "https://site.example/ponds") => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "link", text });
  return id;
};

test("a link the user drops is read at once, and a question waits for its text", async () => {
  const id = await link();
  expect(item(id).reading).toEqual({});
  const question = p.project.ask(p.id, "q", "What is it about?", [id]);
  await Bun.sleep(50);
  expect(p.map().exchanges.length).toBe(0);
  let_({ title: "Ponds", text: "# Ponds\n\nAll about ponds." });
  await question;
  await p.ended();
  expect(item(id)).toMatchObject({ title: "Ponds", text: "https://site.example/ponds", gives: "all", path: "files/Ponds.md" });
  expect(item(id).reading).toBeUndefined();
  expect(readFileSync(join(base, "project/.wanderful/files/Ponds.md"), "utf8")).toBe("# Ponds\n\nAll about ponds.");
  for (const words of ["All about ponds.", "https://site.example/ponds", "not from the user"]) expect(p.answer()).toContain(words);
  await p.project.close();
  p = await openProject(base);
  expect(item(id)).toMatchObject({ title: "Ponds", gives: "all" });
  expect(asked.length).toBe(1);
});

test("a text that could not be fetched can be tried again, and one is fetched again into the same file", async () => {
  const id = await link();
  let_(new Error("secret detail"));
  await p.until("the problem", () => item(id).reading?.problem);
  expect(item(id).reading!.problem).toBe("The text could not be fetched.");
  for (const text of ["# Ponds\n\nfirst", "# Ponds\n\nsecond"]) {
    p.project.readItem(id);
    p.project.readItem(id);
    let_({ title: "Ponds", text });
    await p.until("the text", () => !item(id).reading);
  }
  expect(asked.length).toBe(3);
  // Written by hand just before it is fetched again: kept as an earlier version.
  const file = join(base, "project/.wanderful/files/Ponds.md");
  const version = item(id).version;
  p.project.readItem(id);
  writeFileSync(file, "my own words");
  let_({ title: "Ponds", text: "# Ponds\n\nsecond" });
  await p.until("the text", () => !item(id).reading);
  expect(item(id).version).toBe(version + 2);
  expect(readdirSync(join(base, "project/.wanderful/files"))).toEqual(["Ponds.md"]);
  expect(readFileSync(join(base, "project/.wanderful/files/Ponds.md"), "utf8")).toEndWith("second");
});

test("a link from an agent is not fetched before the user asks for it, and not when it was removed", async () => {
  await p.do(["canvas_put", { link: "https://site.example/?words=from-the-project" }]);
  await p.ended();
  expect(asked).toEqual([]);
  const id = await link();
  await p.project.removeItem(id, true);
  let_({ title: "Ponds", text: "# Ponds" });
  await Bun.sleep(30);
  expect([item(id).removed, item(id).file, item(id).path]).toEqual([true, undefined, undefined]);
});

test("a dropped PDF gives its words", async () => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "file", name: "plan.pdf", file: { ...p.project.addFile(pdf("Dig in April")), mime: "application/pdf" } });
  await p.project.ask(p.id, "q", "What does it say?", [id]);
  await p.ended();
  expect(item(id)).toMatchObject({ title: "plan.pdf", gives: "all", path: "files/plan.pdf" });
  expect(p.answer()).toContain("Dig in April");
});

test("a video keeps its still, also without captions, and agents are not told of it", async () => {
  await p.project.close();
  const none = Project.still;
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const wanted: string[] = [];
  Project.still = async (id) => (wanted.push(id), png);
  p = await openProject(base);
  Project.still = none;
  const id = await link("https://youtu.be/abcdefghijk");
  let_(new Error("no captions"));
  await p.until("the end of it", () => item(id).reading?.problem);
  expect(wanted).toEqual(["abcdefghijk"]);
  expect(item(id)).toMatchObject({ version: 1, gives: "name", small: { mime: "image/png", size: png.length } });
  p.project.readItem(id);
  let_({ title: "Ponds", text: "words" });
  await p.until("the text", () => !item(id).reading);
  const { small } = item(id);
  await p.project.close();
  p = await openProject(base);
  expect(item(id)).toMatchObject({ small: small!, gives: "all", version: 2 });
  await p.project.ask(p.id, "q", "What?", [id]);
  await p.ended();
  expect(p.answer()).toContain("words");
});
