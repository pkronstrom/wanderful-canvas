import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderName } from "../src/canvas/names.ts";
import type { NewItem, Place } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base, undefined, undefined, "expanded");
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const RESEARCH = "aaaaaaaa-research";
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const add = async (item: Omit<NewItem, "id">) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, ...item });
  return id;
};
const note = (text: string, tab?: string) => add({ kind: "note", text, tab });
const file = (name: string, tab?: string) => add({ kind: "file", name, tab, file: { ...p.project.addFile(new TextEncoder().encode(name)), mime: "" } });
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const paths = (...ids: string[]) => ids.map((id) => item(id).path);
const there = (path: string) => existsSync(join(root, path));
const index = async (dir = root) => {
  await p.project.writeIndex();
  return readFileSync(join(dir, "Canvas.md"), "utf8");
};
const restart = async (between: () => void = () => {}, place: Place = "expanded") => {
  await p.project.close();
  between();
  p = await openProject(base, undefined, undefined, place);
};
/** Two looks: a file that is away is searched for at the second. */
const look = async () => {
  await p.project.checkFiles();
  await p.project.checkFiles();
};

test("with one tab everything is where it was", async () => {
  const [one, two] = [await note("Plan"), await file("a.txt")];
  expect(paths(one, two)).toEqual(["Plan.md", "files/a.txt"]);
  expect(await index()).toContain("\n# project\n\n## Notes and files\n\n- [Plan](<Plan.md>)\n- [a.txt](<files/a.txt>)\n");
});

test("another tab gets a folder with its first file, and the first tab stays at the top in any order", async () => {
  await p.project.addTab(RESEARCH, "Research");
  expect(there("Research")).toBe(false);
  await p.project.orderTabs([RESEARCH]);
  const [one, two, three] = [await note("Plan", RESEARCH), await file("a.txt", RESEARCH), await note("Plan", p.map().tabs[1]!.id)];
  expect(paths(one, two, three)).toEqual(["Research/Plan.md", "Research/files/a.txt", "Plan.md"]);
});

test("the index has a heading for each tab, and counts what is hidden there", async () => {
  await note("Plan");
  await p.project.addTab(RESEARCH, "Research");
  await note("Eras", RESEARCH);
  await p.project.setPrivate(await note("Surprise", RESEARCH), true);
  const text = await index();
  expect(text).toContain("\n## Main\n\n### Notes and files\n\n- [Plan](<Plan.md>)\n");
  expect(text).toContain("\n## Research\n\n### Notes and files\n\n- [Eras](<Research/Eras.md>)\n\n1 hidden\n");
  expect(text).not.toContain("Surprise");
  await p.project.removeTab(RESEARCH, true);
  expect(await index()).toContain("\n# project\n\n## Notes and files\n\n- [Plan](<Plan.md>)\n");
});

test("renaming a tab renames its folder, also for what is in the bin", async () => {
  await p.project.addTab(RESEARCH, "Research");
  await p.project.renameTab(RESEARCH, "Early");
  expect(readdirSync(root)).toEqual([]);
  const [one, two, gone] = [await note("Plan", RESEARCH), await file("a.txt", RESEARCH), await note("Old", RESEARCH)];
  await p.project.removeItem(gone, true);
  await p.project.renameTab(RESEARCH, "Ideas");
  expect(paths(one, two)).toEqual(["Ideas/Plan.md", "Ideas/files/a.txt"]);
  expect([there("Early"), readFileSync(join(root, "Ideas/Plan.md"), "utf8")]).toEqual([false, "Plan"]);
  await p.project.editItem(one, "Plan two");
  await p.project.removeItem(gone, false);
  await p.project.renameTab(RESEARCH, "ideas");
  expect([paths(one, gone), readdirSync(root)]).toEqual([["ideas/Plan.md", "ideas/Old.md"], ["ideas"]]);
  const { version } = item(one);
  await restart();
  await look();
  // The note goes by its first line again, in the same folder.
  expect([paths(one, two), item(one).problem, item(one).version]).toEqual([["ideas/Plan two.md", "ideas/files/a.txt"], undefined, version]);
});

test("removing a tab leaves its files, and they are its own again when it comes back", async () => {
  await p.project.addTab(RESEARCH, "Research");
  await note("Plan", RESEARCH);
  await p.project.removeTab(RESEARCH, true);
  expect(there("Research/Plan.md")).toBe(true);
  await p.project.removeTab(RESEARCH, false);
  expect(paths(await note("Next", RESEARCH))).toEqual(["Research/Next.md"]);
});

test("a folder of the user's with the same name is never used", async () => {
  mkdirSync(join(root, "Research"));
  await p.project.addTab(RESEARCH, "Research");
  await p.project.addTab("bbbbbbbb-same", "research");
  await p.project.addTab("cccccccc-files", "files");
  expect(paths(await note("Plan", RESEARCH), await note("Plan", "bbbbbbbb-same"), await note("Plan", "cccccccc-files"))).toEqual(["Research 2/Plan.md", "research 3/Plan.md", "files 2/Plan.md"]);
  mkdirSync(join(root, "Ideas"));
  await p.project.renameTab(RESEARCH, "Ideas");
  expect([there("Ideas 2/Plan.md"), readdirSync(join(root, "Ideas"))]).toEqual([true, []]);
  expect([folderName("v1.2", (name) => name === "v1.2"), folderName("build", () => false), folderName("../a/b", () => false)]).toEqual(["v1.2 2", "build 2", "a b"]);
});

test("a file that the user moved stays there, also when its tab is renamed", async () => {
  await p.project.addTab(RESEARCH, "Research");
  const [one, two] = [await note("Plan", RESEARCH), await note("Eras", RESEARCH)];
  mkdirSync(join(root, "Mine"));
  renameSync(join(root, "Research/Plan.md"), join(root, "Mine/Plan.md"));
  await look();
  await p.project.renameTab(RESEARCH, "Ideas");
  await look();
  expect(paths(one, two)).toEqual(["Mine/Plan.md", "Ideas/Eras.md"]);
});

test("a folder that the user moved is followed, by new files, a rename and what comes out of the bin", async () => {
  await p.project.addTab(RESEARCH, "Research");
  const [one, gone] = [await note("Plan", RESEARCH), await note("Old", RESEARCH)];
  await p.project.removeItem(gone, true);
  mkdirSync(join(root, "Archive"));
  renameSync(join(root, "Research"), join(root, "Archive/Books"));
  await p.project.removeItem(gone, false);
  const two = await note("Next", RESEARCH);
  expect(paths(one, gone, two)).toEqual(["Archive/Books/Plan.md", "Archive/Books/Old.md", "Archive/Books/Next.md"]);
  await p.project.renameTab(RESEARCH, "Ideas");
  expect([paths(one), there("Research")]).toEqual([["Archive/Ideas/Plan.md"], false]);
});

test("cut off between renaming the folder and storing it, the files are found and new ones go there too", async () => {
  await p.project.addTab(RESEARCH, "Research");
  const one = await note("Plan", RESEARCH);
  await restart(() => renameSync(join(root, "Research"), join(root, "Ideas")));
  await look();
  expect(paths(one, await note("Next", RESEARCH))).toEqual(["Ideas/Plan.md", "Ideas/Next.md"]);
});

test("a copy on another computer, where the numbers of files are others, keeps its folders", async () => {
  await p.project.addTab(RESEARCH, "Research");
  await note("Plan", RESEARCH);
  await restart(() => {
    mkdirSync(join(root, "Else"));
    const db = new Database(join(base, "home/projects/p/project.db"));
    db.run("UPDATE map SET folder_ino = ? WHERE folder IS NOT NULL", [statSync(join(root, "Else")).ino]);
    db.close();
  });
  expect([paths(await note("Next", RESEARCH)), readdirSync(join(root, "Else"))]).toEqual([["Research/Next.md"], []]);
});

test("moving the canvas takes the folders along, and never into one of the project", async () => {
  await p.project.setPlace("contained", async () => {});
  await p.project.addTab(RESEARCH, "src");
  const [one, two, top] = [await note("Plan", RESEARCH), await file("a.txt", RESEARCH), await note("Top")];
  expect(paths(one)).toEqual(["src/Plan.md"]);
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/main.ts"), "code");
  await p.project.setPlace("expanded", async () => {});
  expect(paths(one, two, top)).toEqual(["src 2/Plan.md", "src 2/files/a.txt", "Top.md"]);
  expect([readdirSync(join(root, "src")), there(".wanderful")]).toEqual([["main.ts"], false]);
  await p.project.setPlace("contained", async () => {});
  expect(readdirSync(root).sort()).toEqual([".wanderful", "src"]);
  expect(paths(await note("Next", RESEARCH))).toEqual(["src 2/Next.md"]);
});

test("the canvases can stand together in a folder that the user named", async () => {
  await p.project.addTab(RESEARCH, "Research");
  const [one, two, top] = [await note("Plan", RESEARCH), await file("a.txt", RESEARCH), await note("Top")];
  writeFileSync(join(root, "own.md"), "the user's");
  await p.project.setPlace("in/Canvases", async () => {});
  expect(paths(one, two, top)).toEqual(["Research/Plan.md", "Research/files/a.txt", "Top.md"]);
  expect(readdirSync(root).sort()).toEqual(["Canvases", "own.md"]);
  await p.until("the index", () => there("Canvases/Canvas.md"));
  expect([there("Canvases/Research/Plan.md"), there("Canvases/.gitignore")]).toEqual([true, false]);
  // Only what has no box is offered, also from in there.
  writeFileSync(join(root, "Canvases/Research/found.md"), "from Obsidian");
  expect(p.project.others()).toEqual(["Canvases/Research/found.md", "own.md"]);
  rmSync(join(root, "Canvases/Research/found.md"));
  await restart(() => {}, "in/Canvases");
  expect(paths(await note("Next", RESEARCH), one)).toEqual(["Research/Next.md", "Research/Plan.md"]);
  // From one named folder to another, and back in the open.
  await p.project.setPlace("in/Boards", async () => {});
  expect(readdirSync(root).sort()).toEqual(["Boards", "own.md"]);
  await p.project.setPlace("expanded", async () => {});
  expect(readdirSync(root).filter((name) => name !== "Canvas.md").sort()).toEqual(["Research", "Top.md", "own.md"]);
  expect(paths(one, two, top)).toEqual(["Research/Plan.md", "Research/files/a.txt", "Top.md"]);
});

test("the folder is never one that a canvas has, and keeps what is in it already", async () => {
  await p.project.addTab(RESEARCH, "Research");
  const one = await note("Plan", RESEARCH);
  await expect(p.project.setPlace("in/research", async () => {})).rejects.toThrow("A canvas has its files in");
  expect([paths(one), p.map().project.place]).toEqual([["Research/Plan.md"], "expanded"]);
  mkdirSync(join(root, "Canvases/Research"), { recursive: true });
  writeFileSync(join(root, "Canvases/Research/Plan.md"), "the user's");
  await p.project.setPlace("in/Canvases", async () => {});
  expect(paths(one)).toEqual(["Research 2/Plan.md"]);
  await p.project.setPlace("expanded", async () => {});
  expect(readFileSync(join(root, "Canvases/Research/Plan.md"), "utf8")).toBe("the user's");
});

test("a move between two named folders that was cut off is finished at the next start", async () => {
  await p.project.setPlace("in/One", async () => {});
  const [a, b] = [await note("Plan"), await note("Other")];
  await restart(() => {
    const db = new Database(join(base, "home/projects/p/project.db"));
    db.exec("INSERT OR REPLACE INTO meta VALUES ('moving', 'in/Two'), ('moved-from', 'in/One')");
    db.close();
    mkdirSync(join(root, "Two"));
    renameSync(join(root, "One/Plan.md"), join(root, "Two/Plan.md"));
  }, "in/Two");
  expect([paths(a, b), there("One"), readdirSync(join(root, "Two")).includes("Other.md")]).toEqual([["Plan.md", "Other.md"], false, true]);
});

test("a gallery is beside its note, and its pictures are found after a rename and a move", async () => {
  p.project.webPicture = async () => PNG;
  await p.project.addTab(RESEARCH, "Research");
  const chat = await p.project.conversation(p.fake.model, RESEARCH);
  await p.project.ask(chat, crypto.randomUUID(), `DO ${JSON.stringify([["canvas_put", { text: "# Shots", pictures: [{ address: "https://a.example/1.png", name: "One" }] }]])}`);
  const ask = await p.until("the question", () => p.view(chat).exchanges.at(-1)?.parts.flatMap((part) => (part.type === "tool" && part.ask ? [part.ask] : []))[0]);
  await p.project.decide(chat, ask.action, ask.key, true, false);
  await p.until("the end", () => p.view(chat).exchanges.at(-1)?.closed);
  const box = p.map().items.find((one) => one.title === "Shots")!;
  const place = decodeURI(/\]\((files\/[^)]+)\)/.exec(box.text)![1]!);
  expect([box.path, there(`Research/${place}`)]).toEqual(["Research/Shots.md", true]);
  await p.project.renameTab(RESEARCH, "Ideas");
  expect(await p.project.picture(place)).toEqual(PNG);
  await p.project.setPlace("contained", async () => {});
  expect(await p.project.picture(place)).toEqual(PNG);
});

test("a tab is not renamed under an agent that is changing files", async () => {
  await p.project.addTab(RESEARCH, "Research");
  await note("Plan", RESEARCH);
  (p.project as unknown as { turn: { restore(id: number): void } }).turn.restore(99);
  await expect(p.project.renameTab(RESEARCH, "Ideas")).rejects.toThrow("An agent is changing files");
  expect([p.map().tabs[1]!.name, there("Research/Plan.md")]).toEqual(["Research", true]);
});
