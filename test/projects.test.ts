import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { Projects } from "../src/projects.ts";
import { UserError } from "../src/runs.ts";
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
