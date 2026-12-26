import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { give, MAX_SENT } from "../src/items.ts";
import type { NewItem } from "../src/shared.ts";
import { titleOf } from "../src/items.ts";
import { folders, openProject } from "./helpers.ts";

let base: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});

const png = (size = 40) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
};
const add = async (item: Omit<NewItem, "id">) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, ...item });
  return id;
};
const file = (bytes: Uint8Array | string, name: string, mime = "") => add({ kind: "file", name, file: { ...p.project.addFile(typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes), mime } });
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const ask = async (question: string, items: string[] = [], of = p.id) => {
  await p.project.ask(of, crypto.randomUUID(), question, items);
  return p.until("the end", () => p.view(of).exchanges.at(-1)?.closed && p.view(of).exchanges.at(-1));
};
const heard = (of = p.id) => p.view(of).exchanges.at(-1)!.parts.findLast((part) => part.type === "text")!.text;

test("a question is sent with exactly what was attached, once", async () => {
  const note = await add({ kind: "note", text: "Ferns like shade.\nHostas too.", attach: p.id });
  const picture = await add({ kind: "image", name: "bed.png", file: { ...p.project.addFile(png()), mime: "image/png" } });
  const text = await file("a,b\n1,2", "plants.csv", "text/csv");
  const pdf = await file(new Uint8Array([37, 80, 68, 70, 0, 1]), "guide.pdf", "application/pdf");
  const link = await add({ kind: "link", text: "https://example.com/ferns" });
  expect(item(note)).toMatchObject({ title: "Ferns like shade.", attached: [p.id], gives: "all", version: 1 });
  expect([item(pdf).gives, item(link).gives, item(text).gives]).toEqual(["name", "name", "all"]);

  const done = await ask("What grows here?", [note, picture, text, pdf, link]);
  for (const words of ["Ferns like shade.\nHostas too.", "<picture of 40 bytes>", "a,b\n1,2", "guide.pdf", "Only the name", "https://example.com/ferns", "What grows here?"]) expect(heard()).toContain(words);
  expect(done.question).toBe("What grows here?");
  expect(done.used!.map((one) => one.title)).toEqual(["Ferns like shade.", "bed.png", "plants.csv", "guide.pdf", "example.com/ferns"]);
  // A note stays connected. The rest has been given for good.
  expect([item(note).attached, item(text).attached]).toEqual([[p.id], []]);

  // Nothing has changed, so the next question carries nothing.
  expect((await ask("And now?", item(note).attached.includes(p.id) ? [note] : [])).used).toBeUndefined();
  expect(heard().split("Ferns like shade.\nHostas").length).toBe(2);
});

test("editing a note never changes what an agent was given, also after a restart", async () => {
  const note = await add({ kind: "note", text: "first" });
  await p.project.editItem(note, "second");
  expect(item(note)).toMatchObject({ version: 1, text: "second" });
  const one = await ask("q", [note]);
  await p.project.editItem(note, "third");
  expect(item(note)).toMatchObject({ version: 2, text: "third", title: "third" });
  await p.project.attach(note, p.id, true);
  await p.project.close();
  p = await openProject(base);
  expect(item(note)).toMatchObject({ version: 2, text: "third", attached: [p.id] });
  expect(p.view().exchanges.find((exchange) => exchange.id === one.id)!.used).toEqual([{ id: note, kind: "note", title: "second", version: 1 }]);
  await ask("again", [note]);
  expect(heard()).toContain("second");
  expect(heard()).toContain("third");
});

test("a conversation can start from a box, and a refused question leaves nothing behind", async () => {
  const note = await add({ kind: "note", text: "A plan" });
  const id = crypto.randomUUID();
  await p.project.branch({ id, questionId: "q", question: "Is it good?", items: [note] });
  await p.until("the answer", () => p.view(id).exchanges[0]?.closed);
  expect(heard(id)).toContain("A plan");

  await p.project.removeItem(note, true);
  const before = p.map().conversations.length;
  await expect(p.project.branch({ id: "x", questionId: "y", question: "Is it good?", items: [note] })).rejects.toThrow("removed");
  await expect(p.project.ask(p.id, "z", "q", [note])).rejects.toThrow("removed");
  expect(p.map().conversations.length).toBe(before);
  expect(p.view().exchanges.length).toBe(0);
  await p.project.removeItem(note, false);
  await ask("q", [note]);
});

test("a picture is refused for a model that cannot see", async () => {
  const picture = await add({ kind: "image", name: "a.png", file: { ...p.project.addFile(png()), mime: "" } });
  const known = p.fake.models.getModel("faux", "faux-1")!;
  const input = known.input;
  known.input = ["text"];
  await expect(p.project.ask(p.id, "q", "What is this?", [picture])).rejects.toThrow("cannot see pictures");
  known.input = input;
  expect(p.view().exchanges.length).toBe(0);
});

test("long text is cut, and says so; wrong things are refused", async () => {
  const long = await file("x".repeat(MAX_SENT + 5), "log.txt");
  expect(item(long).gives).toBe("part");
  expect(give(item(long), "x".repeat(MAX_SENT + 5)).sent).toContain(`only the first ${MAX_SENT} of ${MAX_SENT + 5} characters`);
  await expect(add({ kind: "link", text: "javascript:alert(1)" })).rejects.toThrow("web address");
  await expect(add({ kind: "image", name: "a.png", file: { ...p.project.addFile(new TextEncoder().encode("<svg/>")), mime: "image/png" } })).rejects.toThrow("not supported");
  await expect(add({ kind: "file", name: "a", file: { hash: "../project.db", mime: "" } })).rejects.toThrow("did not arrive");
  expect(await p.project.file("../project.db")).toBeUndefined();
});

test("files are stored once and only for this user", async () => {
  const { hash } = p.project.addFile(png(50));
  expect(p.project.addFile(png(50)).hash).toBe(hash);
  const path = join(base, "home/projects/p/files", hash);
  expect(existsSync(path)).toBe(true);
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect((await p.project.file(hash))!.length).toBe(50);
});

test("a question that was never sent gives its attachments back", async () => {
  const note = await add({ kind: "note", text: "A plan" });
  const link = await add({ kind: "link", text: "https://example.com/" });
  await p.project.ask(p.id, "first", "LONG one");
  await p.project.ask(p.id, "second", "and this?", [note, link]);
  expect(item(link).attached).toEqual([]);
  await p.project.stop(p.id);
  await p.until("both ended", () => p.view().exchanges.every((exchange) => exchange.closed) && item(link).attached.length);
  expect(p.view().exchanges[1]).toMatchObject({ sent: false, state: "stopped" });
  await p.project.close();
  p = await openProject(base);
  expect([item(note).attached, item(link).attached]).toEqual([[p.id], [p.id]]);
  expect((await ask("now", [note, link])).used).toHaveLength(2);
});

test("trying again checks that the model can see the picture", async () => {
  const picture = await add({ kind: "image", name: "a.png", file: { ...p.project.addFile(png()), mime: "" } });
  const known = p.fake.models.getModel("faux", "faux-1")!;
  p.fake.fail(true);
  await p.project.ask(p.id, "q", "What is this?", [picture]);
  await p.until("the failure", () => p.last()?.state === "failed");
  p.fake.fail(false);
  const input = known.input;
  known.input = ["text"];
  await expect(p.project.again(p.id)).rejects.toThrow("cannot see pictures");
  known.input = input;
  await p.project.again(p.id);
  await p.until("the answer", () => p.last().closed);
  expect(heard()).toContain("<picture of 40 bytes>");
  expect(item(picture).attached).toEqual([]);
});

test("a connected note goes again only when it has changed, and a branch keeps what it was given", async () => {
  const note = await add({ kind: "note", text: "first words", attach: p.id });
  const one = await ask("one", [note]);
  expect((await ask("two", [note])).used).toBeUndefined();
  await p.project.editItem(note, "second words");
  const three = await ask("three", [note]);
  expect(three.used).toEqual([{ id: note, kind: "note", title: "second words", version: 2 }]);
  expect(heard()).toContain("Changed since you were given it: note");

  // From before the change: it is not connected there, and knows only the first words.
  const branch = crypto.randomUUID();
  await p.project.branch({ id: branch, from: one.id, questionId: "b", question: "here?" });
  await p.until("the branch", () => p.view(branch).exchanges[0]?.closed);
  expect(heard(branch)).toContain("first words");
  expect(heard(branch)).not.toContain("second words");
  // Connected to a branch that already has these words, nothing goes twice.
  const later = crypto.randomUUID();
  await p.project.branch({ id: later, from: three.id, questionId: "c", question: "and here?", items: [note] });
  await p.until("the later branch", () => p.view(later).exchanges[0]?.closed);
  expect(p.view(later).exchanges[0]!.used).toBeUndefined();
  expect(item(note).attached).toContain(later);

  await p.project.attach(note, p.id, false);
  await p.project.close();
  p = await openProject(base);
  expect(item(note).attached).not.toContain(p.id);
});

test("a note is named after its first line, without the Markdown signs", () => {
  expect(["# Garden plan\nmore", "- first", "#tag", "   ", "# "].map((text) => titleOf("note", text))).toEqual(["Garden plan", "first", "#tag", "Empty note", "#"]);
  expect(["---\nkind: pie\n---\n\n# Pie\nmore", "---\ntitle: \"My pie\"\n---\n# Pie", "---\nkind: pie\n---", "---\nno end"].map((text) => titleOf("note", text))).toEqual(["Pie", "My pie", "Empty note", "---"]);
});

test("a box can go with only its name, and then the agent has not read it", async () => {
  const note = await add({ kind: "note", text: "Secret ferns\nunder the oak", attach: p.id });
  const text = await file("a,b\n1,2", "plants.csv", "text/csv");
  const named = async (question: string, items: string[], names: string[], of = p.id) => {
    await p.project.ask(of, crypto.randomUUID(), question, items, names);
    return p.until("the end", () => p.view(of).exchanges.at(-1)?.closed && p.view(of).exchanges.at(-1));
  };
  const first = await named("What is there?", [note, text], [note, text]);
  expect(first.used!.map((one) => [one.title, one.named])).toEqual([["Secret ferns", true], ["plants.csv", true]]);
  expect(heard()).toContain('[Note "Secret ferns"]');
  expect(heard()).toContain(`canvas_open "${note.slice(0, 8)}"`);
  for (const words of ["under the oak", "1,2"]) expect(heard()).not.toContain(words);
  // The note stays connected, and is still to be given, also after a restart. The file went.
  expect([item(note).attached, item(text).attached]).toEqual([[p.id], []]);
  await p.project.close();
  p = await openProject(base);
  expect(p.view().exchanges.at(-1)!.used!.map((one) => one.named)).toEqual([true, true]);
  const second = await named("And in it?", [note], []);
  expect(second.used!.map((one) => one.named)).toEqual([undefined]);
  expect(heard()).toContain("under the oak");
  await p.project.editItem(note, "Secret ferns\nin a pot");
  await named("Still?", [note], [note]);
  expect(heard()).toContain("It has changed since you last read it.");
  await named("Now?", [note], []);
  // A name for something that does not go along changes nothing.
  expect((await named("More?", [note], [note])).used).toBeUndefined();
  // A new conversation starts the same way.
  const id = crypto.randomUUID();
  await p.project.branch({ id, questionId: crypto.randomUUID(), question: "Fresh", items: [note], named: [note] });
  await p.until("the end", () => p.view(id).exchanges.at(-1)?.closed);
  expect(heard(id)).not.toContain("under the oak");
});
