import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { Projects } from "../src/projects.ts";
import { Project, UserError } from "../src/runs.ts";
import { AppDb } from "../src/store/app-db.ts";
import { fakeModels } from "./fake.ts";
import { folders } from "./helpers.ts";

let base: string, home: string, db: AppDb, projects: Projects;
beforeEach(async () => {
  ({ base } = folders());
  home = join(base, "home");
  db = await AppDb.open(home);
  projects = new Projects(home, db, fakeModels().models);
});
afterEach(async () => {
  await projects.close();
  await db.close();
  rmSync(base, { recursive: true, force: true });
});
const folder = (name: string, ...files: string[]) => {
  const path = join(base, name);
  mkdirSync(path, { recursive: true });
  for (const file of files) {
    mkdirSync(join(path, file, ".."), { recursive: true });
    writeFileSync(join(path, file), "x");
  }
  return path;
};

test("what is suggested for a folder", async () => {
  const seen = async (path: string) => {
    const found = await projects.look(path);
    return "choose" in found && [found.suggested, found.git];
  };
  expect(await seen(folder("empty"))).toEqual(["expanded", false]);
  expect(await seen(folder("mac", ".DS_Store"))).toEqual(["expanded", false]);
  expect(await seen(folder("used", "thesis.docx"))).toEqual(["contained", false]);
  expect(await seen(folder("repo", ".git/HEAD"))).toEqual(["contained", true]);
  expect(await seen(folder("repo/packages/new"))).toEqual(["contained", true]);
});

test("a quick canvas gets its own folder, named after the question", async () => {
  const one = await projects.newCanvas("Heat pumps?\nand more");
  expect(one).toMatchObject({ name: "Heat pumps", place: "expanded", path: join(base, "canvases/Heat pumps") });
  expect((await projects.newCanvas("Heat pumps?")).name).toBe("Heat pumps 2");
  expect((await projects.newCanvas()).name).toMatch(/^Canvas \d{4}-\d\d-\d\d$/);
  expect((await projects.newCanvas("../../out")).path).toStartWith(join(base, "canvases/"));
  expect((await projects.newCanvas(`${"word ".repeat(40)}`)).name.length).toBeLessThan(61);
});

test("the default place can be changed, but not to somewhere unsafe", async () => {
  for (const path of ["relative", "/", "~", homedir(), home, join(home, "projects")]) await expect(projects.setCanvases(path)).rejects.toThrow(UserError);
  writeFileSync(join(base, "file"), "");
  await expect(projects.setCanvases(join(base, "file"))).rejects.toThrow(UserError);
  await projects.setCanvases(join(base, "notes"));
  expect((await projects.newCanvas("x")).path).toBe(join(base, "notes/x"));
});

test("projects from before are contained, and stay as they were chosen", async () => {
  const old = join(base, "old-home");
  mkdirSync(old);
  const raw = new Database(join(old, "app.db"));
  raw.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT; INSERT INTO meta VALUES ('schema', '1');
    CREATE TABLE project (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, opened_at INTEGER NOT NULL) STRICT;
    CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT; INSERT INTO project VALUES ('p', '/x', 'x', 1);`);
  raw.close();
  const opened = await AppDb.open(old);
  expect(await opened.projects()).toEqual([{ id: "p", name: "x", path: "/x", openedAt: 1, place: "contained" }]);
  await opened.close();

  const path = folder("chosen");
  expect((await projects.add(path, "contained")).place).toBe("contained");
  expect((await projects.add(path)).place).toBe("contained");
  expect(basename((await projects.look(path) as { path: string }).path)).toBe("chosen");
});

test("a project can be called something else, and its folder keeps its name", async () => {
  const path = folder("Canvas 2026-12-23");
  const { id } = await projects.add(path, "contained");
  await projects.rename(id, "  Lapland   in winter ");
  expect((await projects.get(id)).info.name).toBe("Lapland in winter");
  expect((await projects.list()).find((one) => one.id === id)?.name).toBe("Lapland in winter");
  // Opening the folder again does not bring the old name back.
  expect((await projects.add(path)).name).toBe("Lapland in winter");
  expect(basename((await projects.get(id)).info.path)).toBe("Canvas 2026-12-23");
  await expect(projects.rename(id, "  ")).rejects.toThrow(UserError);
});

test("the list says how many canvases a project has, without opening it", async () => {
  const { id } = await projects.add(folder("garden"));
  const count = async () => (await projects.list())[0]!.canvases;
  expect(await count()).toBe(0);
  const project = await projects.get(id);
  expect(await count()).toBe(1);
  const second = crypto.randomUUID();
  await project.addTab(second, "Research");
  expect(await count()).toBe(2);
  await project.removeTab(second, true);
  expect(await count()).toBe(1);
  await projects.close();
  projects = new Projects(home, db, fakeModels().models);
  expect((await projects.list())[0]).toMatchObject({ canvases: 1, status: undefined });
  writeFileSync(join(home, "projects", id, "project.db"), "not a database");
  expect((await projects.list())[0]).toMatchObject({ id, canvases: undefined });
});

test("deleting a project takes its canvases and leaves the folder", async () => {
  const path = folder("garden", "mine.txt");
  const { id } = await projects.add(path);
  await projects.get(id);
  const data = join(home, "projects", id);
  await expect(projects.remove(id)).rejects.toThrow("Not in tests.");
  expect((await projects.list()).map((one) => one.id)).toEqual([id]);
  await projects.get(id);
  const { trash } = Project;
  const gone: string[] = [];
  Project.trash = async (path) => { gone.push(path); rmSync(path, { recursive: true }); };
  try {
    await projects.remove(id);
  } finally {
    Project.trash = trash;
  }
  expect(gone).toEqual([data]);
  expect(await projects.list()).toEqual([]);
  expect([existsSync(join(path, "mine.txt")), existsSync(data)]).toEqual([true, false]);
  await expect(projects.get(id)).rejects.toThrow("not in the list");
  expect((await projects.add(path)).id).not.toBe(id);
});

test("a project whose folder is gone can still be deleted", async () => {
  const path = folder("garden");
  const { id } = await projects.add(path);
  rmSync(path, { recursive: true });
  await projects.remove(id);
  expect(await projects.list()).toEqual([]);
});
