import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MARK } from "../src/canvas/index-file.ts";
import type { Place } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

const IN: Place = "in/Canvases";
let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  mkdirSync(join(root, "Canvases"));
  p = await openProject(base, undefined, undefined, IN);
  await p.project.lookForNew();
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
/** What a sync or another program does in the folder. */
const put = (path: string, text: string) => {
  const to = join(root, path);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, text);
};
const look = async (times = 2) => {
  for (let at = 0; at < times; at++) await p.project.lookForNew();
};
const shown = () => p.map().items.filter((one) => !one.removed);
const titles = () => shown().map(({ title }) => title).sort();
const restart = async (between: () => void = () => {}, place: Place = IN) => {
  await p.project.close();
  between();
  p = await openProject(base, undefined, undefined, place);
};
const folder = () => p.map().folder.arrivals;

test("a new file becomes a box that says where it is from, once it is written to the end", async () => {
  put("Canvases/Plan.md", "# Pl");
  await p.project.lookForNew();
  expect(titles()).toEqual([]);
  put("Canvases/Plan.md", "# Plan\n\nFerns");
  await p.project.lookForNew();
  expect(titles()).toEqual([]);
  await p.project.lookForNew();
  expect(shown().map(({ kind, title, text, outside }) => ({ kind, title, text, outside }))).toEqual([{ kind: "note", title: "Plan", text: "# Plan\n\nFerns", outside: "folder" }]);
  await look(3);
  expect(titles()).toEqual(["Plan"]);
  put("Canvases/Plan.md", "# Plan\n\nRoses");
  await look();
  expect(shown().map(({ text }) => text)).toEqual(["# Plan\n\nRoses"]);
});

test("a file goes to the canvas whose folder it is in, and other kinds come too", async () => {
  await p.project.addTab("aaaaaaaa-east", "East");
  await p.project.addItem({ id: crypto.randomUUID(), kind: "note", text: "First", tab: "aaaaaaaa-east" });
  put("Canvases/East/Trip.md", "# Trip");
  put("Canvases/East/files/places.geojson", "{}");
  put("Canvases/Top.md", "# Top");
  await look();
  const first = p.map().tabs.find((one) => one.id !== "aaaaaaaa-east")!.id;
  expect(Object.fromEntries(shown().map(({ title, tab }) => [title, tab]))).toEqual({ First: "aaaaaaaa-east", Trip: "aaaaaaaa-east", "places.geojson": "aaaaaaaa-east", Top: first });
});

test("what was there before, outside of the folder, or is no content gets no box", async () => {
  put("Canvases/Old.md", "# Old");
  await p.project.takeArrivals(false);
  await p.project.takeArrivals(true);
  put("Beside.md", "# Beside");
  put("Canvases/Empty.md", "");
  put("Canvases/.hidden.md", "x");
  put("Canvases/~$Report.docx", "x");
  put("Canvases/movie.mp4.part", "x");
  put("Canvases/.env", "KEY=1");
  put("Canvases/id_rsa", "secret");
  put("Canvases/a.pdf.notes.json", "{}");
  put("Canvases/conversations/Talk.md", "# Talk");
  put("Canvases/East/Canvas.md", `${MARK}\n# Another computer wrote this`);
  await look(3);
  expect(titles()).toEqual([]);
  put("Canvases/Empty.md", "# Now it says something");
  await look();
  expect(titles()).toContain("Now it says something");
});

test("what came while Wanderful was closed is found, and what was there is not", async () => {
  put("Canvases/One.md", "# One");
  await look();
  await restart(() => put("Canvases/Two.md", "# Two"));
  await look();
  expect(titles()).toEqual(["One", "Two"]);
});

test("removing a box leaves the file, and it does not come back by itself", async () => {
  put("Canvases/Plan.md", "# Plan");
  await look();
  await p.project.removeItem(shown()[0]!.id, true);
  await look(3);
  expect([titles(), existsSync(join(root, "Canvases/Plan.md"))]).toEqual([[], true]);
  await restart();
  renameSync(join(root, "Canvases/Plan.md"), join(root, "Canvases/Plans.md"));
  put("Canvases/Plans.md", "# Plan");
  await look(3);
  expect(titles()).toEqual([]);
});

test("a file that a sync renamed is followed, and keeps its box", async () => {
  await p.project.addItem({ id: "aaaaaaaa-note", kind: "note", text: "# Plan\n\nFerns" });
  await look();
  // Deleted and made anew, so nothing but the words is the same.
  put("Canvases/keep.tmp", "x");
  rmSync(join(root, "Canvases/Plan.md"));
  put("Canvases/Garden.md", "# Plan\n\nFerns");
  await look(3);
  expect(shown().map(({ id, path, problem }) => ({ id, path, problem }))).toEqual([{ id: "aaaaaaaa-note", path: "Garden.md", problem: undefined }]);
});

test("when the new name comes first, there is still only one box", async () => {
  await p.project.addItem({ id: "aaaaaaaa-note", kind: "note", text: "# Plan\n\nFerns" });
  put("Canvases/Garden.md", "# Plan\n\nFerns");
  await look(3);
  expect(titles()).toEqual(["Plan"]);
  rmSync(join(root, "Canvases/Plan.md"));
  await look(3);
  expect(shown().map(({ id, path, problem }) => ({ id, path, problem }))).toEqual([{ id: "aaaaaaaa-note", path: "Garden.md", problem: undefined }]);
});

test("a copy gets its own box as soon as it says something else", async () => {
  await p.project.addItem({ id: "aaaaaaaa-note", kind: "note", text: "# Plan" });
  put("Canvases/Copy.md", "# Plan");
  await look(3);
  put("Canvases/Copy.md", "# Another plan");
  await look(3);
  expect(titles()).toEqual(["Another plan", "Plan"]);
});

test("too many at once get no box, and the page hears how many", async () => {
  for (let at = 0; at < 21; at++) put(`Canvases/${at}.md`, `# Note ${at}`);
  await look();
  expect([titles(), folder()]).toEqual([[], { on: true, left: 21 }]);
  p.project.arrivalsSeen();
  expect(folder()).toEqual({ on: true, left: 0 });
  put("Canvases/More.md", "# More");
  await look(3);
  expect(titles()).toEqual(["More"]);
});

test("what the user adds or agents make here gets no second box", async () => {
  await p.project.addItem({ id: "aaaaaaaa-note", kind: "note", text: "Plan" });
  await look(3);
  expect(titles()).toEqual(["Plan"]);
  await p.project.editItem("aaaaaaaa-note", "Another name");
  await look(3);
  expect(titles()).toEqual(["Another name"]);
  await p.project.removeItem("aaaaaaaa-note", true);
  await look(3);
  await p.project.removeItem("aaaaaaaa-note", false);
  await look(3);
  expect(titles()).toEqual(["Another name"]);
});

test("off in a folder with other things until the user wants it, and never in a hidden one", async () => {
  await restart(undefined, "expanded");
  await look();
  expect(folder()).toEqual({ on: false, left: 0 });
  put("Code.md", "# Code");
  await look();
  expect(titles()).toEqual([]);
  await p.project.takeArrivals(true);
  put("Found.md", "# Found");
  await look();
  expect(titles()).toEqual(["Found"]);
  await p.project.takeArrivals(false);
  put("Later.md", "# Later");
  await look(3);
  expect(titles()).toEqual(["Found"]);
  await restart(undefined, "contained");
  expect(folder()).toBeUndefined();
});
