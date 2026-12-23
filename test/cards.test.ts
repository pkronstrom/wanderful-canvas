import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CARD, readCard } from "../src/cards.ts";
import { Plugins } from "../src/plugins.ts";
import { Project } from "../src/runs.ts";
import { folders, openProject } from "./helpers.ts";

const mac = test.if(process.platform === "darwin");
const [load, reader] = [Plugins.load, Project.reader];
let base: string, plugins: Plugins;
beforeEach(() => {
  ({ base } = folders());
  plugins = new Plugins();
});
afterEach(() => {
  Plugins.load = load;
  Project.reader = reader;
  rmSync(base, { recursive: true, force: true });
});

test("a card is cut to size, and what does not work is left out", () => {
  const many = Array.from({ length: 50 }, (_, at) => ({ label: `Fact ${at} ${"x".repeat(100)}`, value: "y".repeat(500), address: `https://a.example/${at}` }));
  const card = readCard({ title: "t".repeat(5000), subtitle: "s".repeat(5000), summary: "u".repeat(5_000_000), facts: many, links: many, html: "<b>" })!;
  expect([card.title.length, card.subtitle!.length, card.summary!.length, card.facts.length, card.links.length]).toEqual([CARD.title, CARD.subtitle, CARD.summary, CARD.facts, CARD.links]);
  expect([card.facts[0]!.label.length, card.facts[0]!.value.length, card.links[0]!.label.length]).toEqual([CARD.label, CARD.value, CARD.name]);
  expect(card.title.endsWith("…")).toBe(true);
  expect(Object.keys(card).sort()).toEqual(["facts", "links", "subtitle", "summary", "title"]);
  // One bad part does not cost the others.
  expect(readCard({ title: " A\n\u202eB\u0000 ", subtitle: 3, summary: null, facts: [null, "x", {}, { label: "Year", value: 1937 }, { label: "Year", value: "1937" }], links: "x", picture: "https://evil.example/p.png" })).toEqual({ title: "A B", facts: [{ label: "Year", value: "1937" }], links: [] });
  for (const none of [undefined, null, 3, "x", [], {}, { title: "" }, { title: " \u200b" }, { title: {} }]) expect(readCard(none)).toBeUndefined();
});

test("only plain https addresses are links in a card", () => {
  const links = ["http://a.example/", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "//a.example", "https://good.example@evil.example/", "https://u:p@a.example/", "", 3, `https://a.example/${"x".repeat(3000)}`].map((address) => ({ label: "x", address }));
  // Among so many bad ones, a good one behind them is found as long as it is near the start.
  expect(readCard({ title: "x", links: [...links, { label: "Fine", address: "https://bücher.example/a b" }] })!.links).toEqual([{ label: "Fine", address: "https://xn--bcher-kva.example/a%20b" }]);
});

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const about = { why: "Helps", learns: "which page" };
const wants = { page: { ...about, web: "https://api.example/{id}" }, cover: { ...about, web: "https://covers.example/{id}.png" }, other: { ...about, web: "https://other.example/{id}" } };
const types = [{ id: "book", name: "Book", shows: "The writer", uses: ["page", "cover"] }, { id: "film", name: "Film", shows: "The director", uses: ["page", "other"] }];
const add = (code: string, more: object = {}, manifest: object = {}) => {
  const from = join(base, "reader");
  mkdirSync(join(from, "dist"), { recursive: true });
  writeFileSync(join(from, "plugin.json"), JSON.stringify({ api: 2, id: "reader", name: "Reader", version: "1", description: "Reads", attaches: [{ to: "link.read", run: "dist/read.js", for: ["site.example"], ...more }], wants, ...manifest }));
  writeFileSync(join(from, "dist/read.js"), code);
  plugins.add(from);
  plugins.choose("reader", { enabled: true });
};
const allow = (...names: string[]) => names.forEach((name) => plugins.choose("reader", { want: { name, on: true } }));
const at = "https://site.example/1";
const withPicture = (picture: unknown) => `export default async () => ({ title: "T", text: "words", card: { title: "T", picture: ${JSON.stringify(picture)} } })`;

mac("the picture of a card comes only from what the plugin asked for and the user allowed", async () => {
  const asked: string[] = [];
  Plugins.load = async (url) => { asked.push(url); return url.startsWith("https://covers") ? new Response(png) : Response.json({ not: "a picture" }); };
  add(withPicture({ want: "cover", values: { id: "../7", address: "https://evil.example/" } }));
  allow("page");
  expect((await plugins.reader(at)!.read())!.card).toEqual({ title: "T", facts: [], links: [] });
  expect(asked).toEqual([]);
  allow("cover");
  expect(Buffer.from((await plugins.reader(at)!.read())!.card!.picture!).equals(png)).toBe(true);
  expect(asked).toEqual(["https://covers.example/..%2F7.png"]);
  // No picture, not named in the manifest, or an address: the rest of the card stays.
  for (const picture of [{ want: "page", values: { id: "1" } }, { want: "constructor" }, { want: "nope" }, { want: "cover" }, "https://evil.example/x.png", { address: "https://evil.example/x.png" }, { want: "https://evil.example/x.png" }]) {
    add(withPicture(picture));
    expect((await plugins.reader(at)!.read())!.card).toEqual({ title: "T", facts: [], links: [] });
  }
  expect(asked.filter((url) => url.includes("evil"))).toEqual([]);
}, 30_000);

const echo = `export default async ({ types, may, ask }) => ({ title: "T", text: JSON.stringify([types, may, await Promise.all(["page", "cover", "other"].map((one) => ask(one, { id: "1" }).then(() => "got", (error) => error.message)))]) })`;
mac("what only types use that are off is refused, whatever was allowed", async () => {
  Plugins.load = async () => Response.json({});
  add(echo, { types });
  // After installing, the types are on, and still nothing is asked before the user allows it.
  expect(plugins.list()[0]!.types.map(({ on }) => on)).toEqual([true, true]);
  expect(plugins.reader(at)).toBeUndefined();
  allow("page", "cover", "other");
  const say = async () => JSON.parse((await plugins.reader(at)!.read())!.text);
  expect(await say()).toEqual([["book", "film"], ["page", "cover", "other"], ["got", "got", "got"]]);
  plugins.choose("reader", { type: { id: "film", on: false } });
  const off = "This type of link is switched off. See Settings, Plugins.";
  expect(await say()).toEqual([["book"], ["page", "cover"], ["got", "got", off]]);
  await expect(plugins.ask("reader", "other", { id: "1" })).rejects.toThrow("switched off");
  // Of the types that are on, nothing is allowed.
  plugins.choose("reader", { want: { name: "page", on: false } });
  plugins.choose("reader", { want: { name: "cover", on: false } });
  expect(plugins.reader(at)).toBeUndefined();
  plugins.choose("reader", { type: { id: "book", on: false } });
  expect(plugins.reader(at)).toBeUndefined();
  expect(() => plugins.choose("reader", { type: { id: "nope", on: true } })).toThrow("does not have this type");
  // What was switched off stays off in a newer version, and a new type is announced.
  add(echo, { types: [...types, { id: "play", name: "Play", shows: "The stage", uses: ["page"] }] }, { version: "2" });
  expect(plugins.list()[0]!.types.map(({ id, on }) => [id, on])).toEqual([["book", false], ["film", false], ["play", true]]);
}, 30_000);

mac("a program that only a type uses that is off does not run", async () => {
  add(`export default async ({ ask, may }) => ({ title: "T", text: may.join() + await ask("run").then(() => "ran", (error) => error.message) })`, { types: [{ id: "book", name: "Book", shows: "x", uses: ["run"] }, { id: "film", name: "Film", shows: "x", uses: [] }] }, { wants: { run: { ...about, program: "ls", words: [] } } });
  allow("run");
  plugins.choose("reader", { type: { id: "book", on: false } });
  expect((await plugins.reader(at)!.read())!.text).toBe("This plugin may not do that. See Settings, Plugins.");
}, 20_000);

test("types in a manifest are checked", () => {
  const bad = [[], "x", [null], [{ ...types[0], id: "A b" }], [{ ...types[0], id: "constructor" }], [types[0], types[0]], [{ ...types[0], uses: ["nope"] }], [{ ...types[0], uses: ["constructor"] }], [{ ...types[0], uses: "page" }], [{ ...types[0], name: "\u202ex" }], [{ ...types[0], shows: "" }], Array.from({ length: 13 }, (_, at) => ({ ...types[0], id: `t${at}x` }))];
  for (const types of bad) expect(() => add("1", { types })).toThrow("plugin");
  add("1", { types });
  expect(plugins.list()[0]!.details.map(({ name }) => name)).toContain("Type Book");
});

test("a card and its picture are kept with the box, agents get the text, and reading again takes an old card away", async () => {
  let p = await openProject(base);
  const card = { title: "Card title", facts: [{ label: "Year", value: "1937" }], links: [] };
  Project.reader = async () => ({ title: "Ponds", text: "# Ponds\n\nonly text", card: { ...card, picture: new Uint8Array(png) } });
  await p.project.close();
  p = await openProject(base);
  try {
    const id = crypto.randomUUID();
    const item = () => p.map().items.find((one) => one.id === id)!;
    const read = () => p.until("the end of reading", () => !item().reading);
    await p.project.addItem({ id, kind: "link", text: at, attach: p.id });
    await read();
    expect(item().card).toMatchObject({ ...card, picture: { mime: "image/png", size: png.length } });
    await p.project.ask(p.id, crypto.randomUUID(), "What is this?", [id]);
    await p.ended();
    expect(p.fake.sent.at(-1)).toContain("only text");
    expect(p.fake.sent.at(-1)).not.toContain("Card title");
    await p.project.close();
    p = await openProject(base);
    expect(item().card).toMatchObject({ ...card, picture: { mime: "image/png" } });
    expect(Buffer.from((await p.project.file(item().card!.picture!.hash))!).equals(png)).toBe(true);
    // An older database has no place for cards, and opens as before.
    await p.project.close();
    const db = new Database(join(base, "home/projects/p/project.db"));
    const { value } = db.query("SELECT value FROM meta WHERE key = 'schema'").get() as { value: string };
    db.exec("ALTER TABLE conversation DROP COLUMN trashed; ALTER TABLE item_version DROP COLUMN sound; ALTER TABLE item_version DROP COLUMN card");
    db.query("UPDATE meta SET value = ? WHERE key = 'schema'").run(String(Number(value) - 3));
    db.close();
    p = await openProject(base);
    expect(item()).toMatchObject({ title: "Ponds", text: at });
    expect(item().card).toBeUndefined();
    p.project.readItem(id);
    await p.until("a card again", () => !!item().card);
    await read();
    const version = item().version;
    Project.reader = async () => ({ title: "Ponds", text: "# Ponds\n\nother" });
    await p.project.close();
    p = await openProject(base);
    p.project.readItem(id);
    await p.until("no card", () => item().version > version);
    expect(item().card).toBeUndefined();
  } finally {
    await p.project.close();
  }
});
