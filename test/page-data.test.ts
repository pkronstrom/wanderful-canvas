import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseHTML } from "linkedom";
import { asksOf, linesOf, previewsBy, saysOf } from "../src/consent.ts";
import { dataOf, isIn, PAGE_DATA } from "../src/page-data.ts";
import { isBareLink, showsFirst, startsOpen, unreadWith } from "../src/page/links.ts";
import { UserError } from "../src/errors.ts";
import { Plugins } from "../src/plugins.ts";
import { readLink } from "../src/readable.ts";
import { Project } from "../src/runs.ts";
import type { Item } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

const mac = test.if(process.platform === "darwin");
const [reader, previewed] = [Project.reader, Project.previewed];
let base: string, plugins: Plugins;
beforeEach(() => {
  ({ base } = folders());
  plugins = new Plugins();
});
afterEach(() => {
  Project.reader = reader;
  Project.previewed = previewed;
  rmSync(base, { recursive: true, force: true });
});

const read = (html: string) => dataOf(parseHTML(html).document as unknown as Document);
const block = (text: string) => `<script type="application/ld+json">${text}</script>`;

test("a page gives its title, its meta and its data, and nothing that stands for a visit", () => {
  expect(read(`<html><head><title> Ponds </title><meta property="og:title" content="Ponds &amp; lakes"><meta property="og:title" content="second"><meta name="Description" content="About"><meta itemprop="image" content="/a.png">
    <meta name="csrf-token" content="abc"><meta name="session-id" content="abc"><meta name="empty" content=""><meta name="a b" content="x"><meta http-equiv="set-cookie" content="a=b"><meta charset="utf-8">${block('{"@type":"Article"}')}${block("{broken")}${block("[1]")}<script>let secret</script></head></html>`))
    .toEqual({ title: "Ponds", meta: { "og:title": "Ponds & lakes", description: "About", image: "/a.png" }, data: [{ "@type": "Article" }, [1]] });
  expect(read("")).toEqual({ title: "", meta: {}, data: [] });
});

test("a hostile page gives no more than the limits", () => {
  const many = read(`<html><head>${Array.from({ length: 500 }, (_, at) => `<meta name="n${at}" content="x">`).join("")}<meta name="long" content="${"x".repeat(5000)}">${block("[1]").repeat(50)}</head></html>`);
  expect([Object.keys(many.meta).length, many.data.length]).toEqual([PAGE_DATA.names, PAGE_DATA.blocks]);
  expect(read(`<html><head>${block(JSON.stringify("x".repeat(PAGE_DATA.text)))}${block("[2]")}</head></html>`).data).toEqual([[2]]);
  // So deep that writing it out again could end the process.
  expect(read(`<html><head>${block("[".repeat(20_000) + "]".repeat(20_000))}${block("[3]")}</head></html>`).data).toEqual([[3]]);
  expect(Object.getPrototypeOf(read('<html><head><meta name="constructor" content="x"></head></html>').meta)).toBe(Object.prototype);
});

test("a picture is only one that the page names, letter by letter", () => {
  const data = { title: "", meta: { "og:image": "https://a.example/p.png?a=1" }, data: [{ image: ["/b.png"] }] };
  expect(["https://a.example/p.png?a=1", "/b.png", "https://a.example/p.png", "https://a.example/p.png?a=1&more", "", "https://evil.example/"].map((one) => isIn(data, one))).toEqual([true, true, false, false, false, false]);
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const LONG = "Ponds need sun for some hours each day, and shade in the afternoon keeps the water cool. ".repeat(6);
const head = (more = "") => `<html><head><title>Ponds</title><meta property="og:image" content="/p.png">${more}</head>`;
const PAGE = `${head()}<body><article><h1>Ponds</h1><p>${LONG}</p><p>${LONG}</p></article></body></html>`;
/** A pretend web. `places`: what stands at an address: a page, a picture, or where it leads. */
const web = (places: Record<string, string | Uint8Array | { to: string }>, inside: string[] = []) => {
  const asked: string[] = [];
  return { asked, names: async (host: string) => [inside.includes(host) ? "192.168.1.1" : "93.184.216.34"], get: async (url: URL) => {
    asked.push(url.href);
    const got = places[url.href];
    if (got === undefined) return new Response("no", { status: 404 });
    if (typeof got === "string") return new Response(got, { headers: { "content-type": "text/html" } });
    return got instanceof Uint8Array ? new Response(got as never, { headers: { "content-type": "image/png" } }) : new Response(null, { status: 302, headers: { location: got.to } });
  } };
};
const wants = { page: { gives: "page-data", web: "{address}", why: "Show a preview", learns: "that it was opened" }, other: { web: "https://api.example/{q}", why: "Other", learns: "words" } };
const CODE = `export default async ({ ask, may }) => {
  const { json } = await ask("page");
  const other = await ask("other", { q: "x" }).then(() => "got", (error) => error.message);
  return { title: json.title, text: "", card: { title: json.title, subtitle: may.join() + " " + other, picture: { want: "page", values: { address: json.meta["og:image"] } } } };
};`;
const add = (code = CODE, sites = ["*"], more: object = {}) => {
  const from = join(base, "any");
  mkdirSync(join(from, "dist"), { recursive: true });
  writeFileSync(join(from, "plugin.json"), JSON.stringify({ api: 2, id: "any", name: "Any", version: "1", description: "Reads", attaches: [{ to: "link.read", run: "dist/read.js", for: sites }], wants, ...more }));
  writeFileSync(join(from, "dist/read.js"), code);
  plugins.add(from);
};
const allow = (...names: string[]) => { plugins.choose("any", { enabled: true }); for (const name of names) plugins.choose("any", { want: { name, on: true } }); };
const go = (address: string, places: ReturnType<typeof web>) => readLink(address, { ...places, reader: (at) => plugins.reader(at), previewer: (at) => plugins.previewer(at) });

test("a manifest: the page is always the one of the link, and any site only for that", () => {
  for (const page of [{ ...wants.page, web: "https://a.example/{address}" }, { ...wants.page, web: "any" }, { ...wants.page, web: undefined }, { ...wants.page, gives: undefined }, { ...wants.page, learns: "" }]) expect(() => add(CODE, ["*"], { wants: { page } })).toThrow();
  expect(() => add(CODE, ["*"], { wants: { other: wants.other } })).toThrow("any site");
  expect(() => add(CODE, ["*.example"])).toThrow("which sites");
  expect(() => add(CODE, [], { attaches: [{ to: "file.view", run: "dist/read.js", for: [".any"] }] })).toThrow("reads links");
  add();
  const [one] = plugins.list();
  expect(one!.does).toEqual(["Reads links to any web page"]);
  expect(one!.wants[0]).toEqual({ name: "page", why: "Show a preview", learns: "that it was opened", needsKey: false, hasKey: false, on: false, page: { agents: false } });
});

test("the question says that any site is visited, and never allows links of agents", () => {
  add();
  const [one] = plugins.list();
  const lines = () => linesOf(asksOf(plugins.list()[0]!).wants).map(({ who, does, learns }) => `${who} ${does} ${learns}`);
  expect(lines()[0]).toBe("Any site that a link leads to is visited, and so is the place of the picture. They learn that it was opened");
  expect(saysOf(one!.wants[0]!)).toContain("The site of the link");
  expect(() => plugins.choose("any", { want: { name: "page", agents: true } })).toThrow("Allow previews first");
  const yes = () => plugins.allow("any", { stamp: plugins.list()[0]!.stamp, yes: ["page"], no: [] });
  const agents = () => previewsBy(plugins.list()[0]!)?.page!.agents;
  yes();
  expect(agents()).toBe(false);
  plugins.choose("any", { want: { name: "page", agents: true } });
  expect([agents(), plugins.previewed("https://a.example/")]).toEqual([true, { quiet: true, agents: true }]);
  // After a no, a later yes to the plugin does not bring it back.
  plugins.choose("any", { want: { name: "page", on: false } });
  expect([agents(), plugins.previewed("https://a.example/")]).toEqual([undefined, undefined]);
  plugins.choose("any", { want: { name: "page", on: true } });
  expect(agents()).toBe(false);
  add(CODE, ["cakes.example", "pies.example"]);
  plugins.choose("any", { want: { name: "page", on: false } });
  expect(linesOf(plugins.list()[0]!.wants)[0]!.who).toBe("cakes.example and pies.example");
  plugins.choose("any", { want: { name: "page", on: true } });
  expect(() => plugins.choose("any", { want: { name: "page", agents: true } })).toThrow("Allow previews first");
});

mac("one visit gives the card and the same text as before, and the plugin gets nothing else there", async () => {
  const before = web({ "https://site.example/ponds": PAGE });
  const plain = await go("https://site.example/ponds", before);
  expect(plain).not.toHaveProperty("card");
  add();
  allow("page", "other");
  const places = web({ "https://site.example/ponds": PAGE, "https://site.example/p.png": PNG });
  const { card, text } = await go("http://site.example/ponds", places);
  expect(text).toBe(plain.text);
  expect(card).toEqual({ title: "Ponds", subtitle: "page Here the plugin may only ask for what the page says about itself.", facts: [], links: [], page: "site.example", picture: new Uint8Array(PNG) });
  expect(places.asked).toEqual(["https://site.example/ponds", "https://site.example/p.png"]);
  // Not from the page of the app either.
  await expect(plugins.ask("any", "page", { address: "https://site.example/" })).rejects.toThrow("may not");
  // Forbidden, all is as before.
  plugins.choose("any", { want: { name: "page", on: false } });
  expect(await go("https://site.example/ponds", web({ "https://site.example/ponds": PAGE }))).toEqual(plain);
}, 30_000);

mac("where it led to is known, pictures come only from the public web, and a page without an article still has a card", async () => {
  add();
  allow("page");
  const EMPTY = (image: string) => `<html><head><title>*App*</title><meta property="og:image" content="${image}"></head><body><div id="app"></div></body></html>`;
  const inner = web({ "https://short.example/x": { to: "https://www.far.example/app" }, "https://www.far.example/app": EMPTY("https://router.example/p.png") }, ["router.example"]);
  const { card, text } = await go("https://short.example/x", inner);
  expect(card).toMatchObject({ title: "*App*", page: "far.example" });
  expect(card).not.toHaveProperty("picture");
  expect(inner.asked).not.toContain("https://router.example/p.png");
  expect(text).toStartWith("# \\*App\\*\n\nwww.far.example\nhttps://www.far.example/app\n\n");
  for (const image of ["data:image/png;base64,AAAA", "javascript:x", "file:///etc/passwd", "https://far.example/led"]) {
    const places = web({ "https://far.example/": EMPTY(image), "https://far.example/led": { to: "http://127.0.0.1/p.png" } });
    expect((await go("https://far.example/", places)).card).not.toHaveProperty("picture");
  }
  // Nothing is asked of a page that is not public.
  await expect(go("https://router.example/", inner)).rejects.toThrow("not on the public web");
}, 30_000);

mac("a script that fails or gives nothing leaves an ordinary link, and videos and PDFs are not its business", async () => {
  for (const code of ["export default async () => undefined", "export default async () => { throw new Error('Oh no'); }", `export default async () => ({ title: "x", text: "", card: { title: "" } })`]) {
    add(code);
    allow("page");
    const found = await go("https://site.example/ponds", web({ "https://site.example/ponds": PAGE }));
    expect(found).toMatchObject({ title: "Ponds", plain: true });
    expect([found.problem, found.card]).toEqual([undefined, undefined]);
  }
  expect([plugins.previewer("https://youtu.be/abcdefghijk"), plugins.previewed("https://youtu.be/abcdefghijk"), plugins.previewer("https://site.example:8443/"), plugins.previewer("https://a:b@site.example/")]).toEqual([undefined, undefined, undefined, undefined]);
}, 30_000);

const png = new Uint8Array(PNG);
const card = { title: "Ponds", facts: [], links: [], page: "site.example", picture: png };
test("a link of an agent waits for a click, unless the user chose otherwise", async () => {
  const p = await openProject(base);
  await p.project.close();
  const asked: string[] = [];
  Project.reader = async (address) => (asked.push(address), { title: "Ponds", text: "# Ponds", card });
  Project.previewed = () => ({ quiet: true, agents: false });
  const q = await openProject(base);
  try {
    const put = async (link: string) => { await q.do(["canvas_put", { link }]); await q.ended(); };
    const item = (address: string) => q.map().items.find((one) => one.text === address)!;
    await put("https://site.example/one");
    await Bun.sleep(50);
    expect([asked, isBareLink(item("https://site.example/one"))]).toEqual([[], true]);
    // The button does the same as the menu.
    q.project.readItem(item("https://site.example/one").id);
    expect(item("https://site.example/one").reading).toEqual({ quiet: true });
    await q.until("the card", () => item("https://site.example/one").card);
    Project.previewed = () => ({ quiet: true, agents: true });
    await put("https://site.example/two");
    await q.until("the card", () => item("https://site.example/two").card);
    expect(asked).toEqual(["https://site.example/one", "https://site.example/two"]);
    // A page that says nothing is one row that opens, also after a restart. One that fails stays the row that it was.
    Project.previewed = () => ({ quiet: true, agents: false });
    await put("https://site.example/three");
    await put("https://site.example/four");
  } finally {
    await q.project.close();
  }
  Project.reader = async (address) => { if (address.endsWith("four")) throw new UserError("Not there."); return { title: "Plain", text: "# Plain", plain: true }; };
  let r = await openProject(base);
  const at = (address: string) => r.map().items.find((one) => one.text === address)!;
  for (const name of ["three", "four"]) r.project.readItem(at(`https://site.example/${name}`).id);
  await r.until("both", () => at("https://site.example/three").file && at("https://site.example/four").reading?.problem);
  expect([startsOpen(at("https://site.example/three")), startsOpen(at("https://site.example/one")), isBareLink(at("https://site.example/four"))]).toEqual([false, true, true]);
  await r.project.close();
  r = await openProject(base);
  expect([startsOpen(at("https://site.example/three")), at("https://site.example/one").card!.page]).toEqual([false, "site.example"]);
  await r.project.close();
}, 30_000);

test("one press loads what the same answer added, after the whole addresses were shown", () => {
  const link = (id: string, more: Partial<Item> = {}): Item => ({ id, tab: "t", kind: "link", title: id, text: `https://a.example/${id}`, version: 1, gives: "name", attached: [], removed: false, private: false, pinned: false, madeBy: "answer", ...more });
  const first = link("first");
  const all = [link("read", { file: { hash: "x", mime: "text/markdown", size: 1 } }), link("other", { madeBy: "else" }), link("gone", { removed: true }), link("away", { tab: "u" }), link("video", { text: "https://youtu.be/abcdefghijk" }), link("going", { reading: { quiet: true } }), first, link("failed", { reading: { problem: "x", quiet: true } }), link("second")];
  expect(unreadWith(first, all).map(({ id }) => id)).toEqual(["first", "failed", "second"]);
  expect(unreadWith(link("mine", { madeBy: undefined }), [...all, link("also", { madeBy: undefined })]).map(({ id }) => id)).toEqual(["mine"]);
  expect([showsFirst([first]), showsFirst([first, link("second")]), showsFirst([link("long", { text: `https://a.example/?q=${"x".repeat(60)}` })])]).toEqual([false, true, true]);
});
