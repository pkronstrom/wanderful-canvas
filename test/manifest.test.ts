import { expect, test } from "bun:test";
import { doesOf, filesOf, readManifest } from "../src/manifest.ts";
import { isMarked, viewOf } from "../src/shared.ts";

const view = { to: "file.view", run: "dist/view.js", for: [".demo"] };
const link = { to: "link.read", run: "dist/read.js", for: ["video.example"] };
const asks = { why: "Helps", learns: "which video" };
const read = (more: object = {}, installed = false) => readManifest(JSON.stringify({ api: 2, id: "demo", name: "Demo", version: "1", description: "Shows", attaches: [view, link], ...more }), installed);
const want = (more: object) => read({ wants: { it: { ...asks, ...more } } });
const program = (more: object = {}) => want({ program: "get-it", words: ["-J", "--", "{address}"], ...more });

test("one package can attach to several places and ask for addresses and programs", () => {
  const made = read({ attaches: [{ ...view, style: "dist/a/view.css", new: { label: "New", name: "A.demo", text: "" } }, link], wants: { page: { ...asks, web: "https://video.example/{id}" }, mine: { ...asks, web: true }, get: { ...asks, program: "yt-dlp", words: ["--lang={lang}", "{address}"] } } });
  expect(filesOf(made)).toEqual(["dist/view.js", "dist/a/view.css", "dist/read.js"]);
  expect(Object.keys(made.wants)).toEqual(["page", "mine", "get"]);
});

test("files to run stay in the folder of the plugin", () => {
  for (const run of ["../view.js", "dist/../../view.js", "/etc/view.js", "dist//view.js", "./view.js", ".hidden/view.js", "dist/..", "dist\\..\\view.js", "~/view.js", "dist/view.js\0", "dist/%2e%2e/view.js", "view.css", "", 7, null, ["dist/view.js"]])
    expect([run, tried(() => read({ attaches: [{ ...view, run }] }))]).toEqual([run, "refused"]);
  for (const style of ["../view.css", "dist/view.js", 1]) expect(tried(() => read({ attaches: [{ ...view, style }] }))).toBe("refused");
});

test("a place that is not known needs a newer Wanderful, and so does a newer manifest", () => {
  for (const to of ["look", "constructor", "__proto__", "toString", "file.view "]) expect(() => read({ attaches: [view, { ...link, to }] })).toThrow("newer Wanderful");
  expect(() => read({ api: 3 })).toThrow("newer Wanderful");
  for (const more of [{ attaches: undefined }, { attaches: [] }, { attaches: [null] }, { attaches: { ...view } }, { attaches: [view, view] }, { attaches: [{ ...view, for: [] }] }, { api: "2" }]) expect(tried(() => read(more))).toBe("refused");
});

test("a viewer says which of its files it only reads, and only of those that it opens", () => {
  const viewer = (more: object) => read({ attaches: [{ ...view, for: [".demo", ".log"], ...more }] });
  expect(viewer({ readOnly: [".log"] }).attaches[0]).toMatchObject({ for: [".demo", ".log"], readOnly: [".log"] });
  expect("readOnly" in viewer({}).attaches[0]!).toBe(false);
  for (const readOnly of [true, false, null, "", ".log", [], [".other"], [".LOG"], ["log"], [".log", 7], [[".log"]], { ".log": true }]) expect([readOnly, tried(() => viewer({ readOnly }))]).toEqual([readOnly, "refused"]);
  const fresh = (name: string) => tried(() => viewer({ readOnly: [".log"], new: { label: "New", name, text: "" } }));
  expect([fresh("A.demo"), fresh("A.log"), fresh("A.LOG")]).toEqual(["fine", "refused", "refused"]);
});

test("what is shown to the user says what is only read", () => {
  const says = (more: object) => doesOf(read({ attaches: [{ ...view, for: [".demo", ".log"], ...more }] })).slice(1);
  expect([says({}), says({ readOnly: [".log"] })]).toEqual([[], ["Only reads .log, and never changes these files. Gets them up to 20 MB"]]);
});

test("a file is only read when any end of its name says so, and only then may it be large", () => {
  const plugin = { opens: [".json", ".demo.json", ".txt2"], readOnly: [".demo.json"] };
  expect(["a.json", "A.Demo.JSON", "a.txt2", "a.md"].map((name) => viewOf(plugin, name))).toEqual([{ readOnly: false, most: 1_500_000 }, { readOnly: true, most: 20_000_000 }, { readOnly: false, most: 1_500_000 }, undefined]);
  expect(viewOf({ opens: [".json", ".demo.json"], readOnly: [".json"] }, "a.demo.json")?.readOnly).toBe(true);
});

test("a link reader names whole sites on the public web", () => {
  for (const site of ["com", "localhost", "127.0.0.1", "*.example.com", "https://video.example", "video.example/path", "Video.Example", ".example.com", "a..example", "video.example:8080", ""]) expect([site, tried(() => read({ attaches: [{ ...link, for: [site] }] }))]).toEqual([site, "refused"]);
});

test("each want is one address or one program, with nothing hidden in it", () => {
  for (const more of [{}, { web: "https://a.example/", program: "get-it", words: [] }, { web: "http://a.example/" }, { web: "https://{x}.example/" }, { web: "https://a.example{x}/" }, { web: "file:///etc/passwd" }, { web: false }, { web: "" }, { web: true, why: "" }, { web: true, learns: "nothing\u202Egnihtyreve" }, { web: true, why: "a\nb" }])
    expect([more, tried(() => want(more))]).toEqual([more, "refused"]);
  for (const wants of [[], "x", { constructor2: {} }, { constructor: { ...asks, web: true } }, { valueOf: { ...asks, web: true } }, { "a b": { ...asks, web: true } }, { it: null }, Object.fromEntries([..."abcdefghijk"].map((name) => [name, { ...asks, web: true }]))]) expect(tried(() => read({ wants }))).toBe("refused");
});

test("a program is a plain name with fixed words, and never one that runs anything it is given", () => {
  expect(tried(() => program())).toBe("fine");
  for (const name of ["/bin/ls", "../get", "./get", "get it", "get;it", "$(get)", "-get", "sh", "bash", "zsh", "Bash", "env", "sudo", "python3", "python3.12", "node", "bun", "osascript", "awk", "git", "make", "node22", "bash3", "ruby3.3", "lua-5.4", "nohup", "", 3]) expect([name, tried(() => program({ program: name }))]).toEqual([name, "refused"]);
  for (const words of [undefined, "-J", [1], ["{"], ["{a b}"], ["{{address}"], ["a\nb"], [""], ["-o", "../../../allowed.toml"], [".."], ["--out=../x"], ["x:..\\y"], Array(41).fill("x")]) expect([words, tried(() => program({ words }))]).toEqual([words, "refused"]);
  // A frame on the page never gets one.
  expect(() => read({ attaches: [view], wants: { it: { ...asks, program: "get-it", words: [] } } })).toThrow("reads links");
});

test("the first form is only read when it is installed already", () => {
  const first = { api: 1, attaches: undefined, opens: [".demo"], create: { label: "New", name: "A.demo", text: "{}\n" }, wants: { find: { ...asks, address: "https://a.example/{q}", every: 5 }, way: asks } };
  expect(() => read(first)).toThrow("older Wanderful");
  expect(read(first, true)).toMatchObject({ attaches: [{ to: "file.view", run: "main.js", style: "main.css", for: [".demo"], new: { name: "A.demo", text: "{}\n" } }], wants: { find: { web: "https://a.example/{q}", every: 5 }, way: { web: true } } });
});

test("what is no manifest at all is refused in words", () => {
  for (const text of ["", "null", "[]", "3", "{", '"x"']) expect(() => readManifest(text)).toThrow("could not be read");
});

function tried(work: () => unknown): string {
  try {
    work();
    return "fine";
  } catch (error) {
    return (error as Error).name === "TypeError" ? String(error) : "refused";
  }
}

test("a plugin can bring an icon, which is a path and nothing else", () => {
  const icon = (icon: unknown) => read({ attaches: [{ ...view, new: { label: "New", name: "A.demo", text: "", icon } }] });
  expect(icon("M2 4l4-1.5 4 1.5z")).toMatchObject({ attaches: [{ new: { icon: "M2 4l4-1.5 4 1.5z" } }] });
  for (const bad of ["", 7, "x", "url(https://a.example/)", 'M0 0"><script>', `M${"1 ".repeat(400)}`]) expect(() => icon(bad)).toThrow("icon");
});

test("an export names its formats, and asks for nothing", () => {
  const one = { id: "map", name: "Map", end: ".svg" };
  const out = (more: object = {}, rest: object = {}) => read({ attaches: [{ to: "export", run: "dist/export.js", formats: [{ ...one, ...more }] }], ...rest });
  expect(out({ root: ".git", other: 1 }).attaches).toEqual([{ to: "export", run: "dist/export.js", formats: [{ ...one, root: ".git" }] }]);
  expect(filesOf(out())).toEqual(["dist/export.js"]);
  expect(out({ end: ".html", print: true }).attaches[0]).toMatchObject({ formats: [{ print: true }] });
  for (const more of [{ id: "" }, { id: "constructor" }, { name: "" }, { name: "a\nb" }, { end: "svg" }, { end: "" }, { end: ".a/b" }, { end: ".SVG" }, { root: ".." }, { root: "." }, { root: "a/b" }, { root: "" }, { root: 1 }, { print: true }, { end: ".html", print: "yes" }, { zip: true }, { end: ".zip" }, { end: ".zip", zip: true, updates: true }, { end: ".html", png: true }, { png: true, updates: true }]) expect([more, tried(() => out(more))]).toEqual([more, "refused"]);
  expect(out({ end: ".zip", zip: true }).attaches[0]).toMatchObject({ formats: [{ zip: true }] });
  expect(doesOf(out({ png: true }))).toEqual(["Exports canvases and boxes as Map (.png)"]);
  expect(doesOf(out({ updates: true }))[1]).toBe("Can write to the project folder automatically: Map");
  for (const more of [{ updates: "yes" }, { updates: true, end: ".html", print: true }]) expect(tried(() => out(more))).toBe("refused");
  for (const formats of [undefined, [], {}, [null], [one, one], Array.from({ length: 13 }, (_, n) => ({ ...one, id: `map${n}` }))]) expect(tried(() => read({ attaches: [{ to: "export", run: "dist/export.js", formats }] }))).toBe("refused");
  expect(() => out({}, { wants: { it: { ...asks, web: true } } })).toThrow("asks for nothing");
});

const MARK = { key: "recipe-view", values: ["board", "a list"] };
test("a viewer can show notes with a mark, alone or beside files, and can change them in the small box", () => {
  const viewer = (more: object) => read({ attaches: [{ to: "file.view", run: "dist/view.js", ...more }] });
  const marked = "---\nrecipe-view: board\n---\n";
  expect(viewer({ notes: MARK, small: true, agents: "Recipes.", new: { label: "New", text: marked } }).attaches[0]).toMatchObject({ for: [], notes: MARK, small: true, new: { label: "New", text: marked } });
  expect(viewer({ notes: MARK, for: [".demo"] }).attaches[0]).toMatchObject({ for: [".demo"], notes: MARK });
  expect(doesOf(viewer({ notes: MARK, small: true }))).toEqual(["Shows and changes notes that have “recipe-view: board” or “recipe-view: a list” at the top", "Can be changed right on the canvas, without opening it"]);
  for (const notes of [true, {}, { key: "a" }, { key: "a", values: [] }, { key: "a:b", values: ["c"] }, { key: "a", values: ["b\nc"] }, { key: "a", values: [" b"] }, { key: "", values: ["b"] }, { key: "a", values: "b" }, { key: "a", values: ["”"] }]) expect([notes, tried(() => viewer({ notes }))]).toEqual([notes, "refused"]);
  for (const more of [{}, { for: [".demo"], small: false }, { for: [".demo"], readOnly: [".demo"], small: true }, { notes: MARK, new: { label: "New", text: "no mark" } }, { for: [".demo"], new: { label: "New", text: marked } }]) expect([more, tried(() => viewer(more))]).toEqual([more, "refused"]);
});

test("a mark counts only in the lines at the start of a note, and with exactly this value", () => {
  for (const text of ["---\nrecipe-view: board\n---\n# Pie", "---\na: 1\nrecipe-view:  \"a list\" \n---", "---\r\nrecipe-view: 'board'\r\n---\r\n"]) expect([text, isMarked(MARK, text)]).toEqual([text, true]);
  for (const text of ["", "recipe-view: board", "---\nrecipe-view: board", "---\nrecipe-view: boards\n---", "---\n  recipe-view: board\n---", "---\nmy-recipe-view: board\n---", "---\na: 1\n---\nrecipe-view: board\n---", "x\n---\nrecipe-view: board\n---"]) expect([text, isMarked(MARK, text)]).toEqual([text, false]);
});
