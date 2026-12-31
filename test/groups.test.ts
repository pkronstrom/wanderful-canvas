import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>, tab: string;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
  tab = p.map().tabs[0]!.id;
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
type Tool = { state: string; output: string; ask?: { reason: string; action: string; key: string }; change?: { after: string }[] };
const tool = () => p.last().parts.find((part) => part.type === "tool") as Tool;
const call = async (name: string, args: Record<string, unknown>) => (await p.do([name, args]), await p.ended(), tool());
/** Boxes that the agent makes. */
const made = async (...titles: string[]) => {
  const ids: string[] = [];
  for (const title of titles) {
    await call("canvas_put", { text: `# ${title}` });
    ids.push(p.map().items.find((one) => one.title === title)!.id);
  }
  return ids;
};
const columns = () => p.map().frames.filter((one) => !one.removed);
/** The boxes whose corner is in a frame, or that a column holds. */
const inside = (title: string) => {
  const frame = columns().find((one) => one.title === title)!;
  const area = at(frame.id)!;
  return frame.boxes ?? p.map().items.filter((one) => { const spot = at(one.id); return spot?.x !== undefined && spot.x >= area.x! && spot.x < area.x! + area.w! && spot.y! >= area.y! && spot.y! < area.y! + area.h!; }).map((one) => one.id);
};
const at = (id: string) => p.map().layout.find((one) => one.id === id);

test("an agent sorts its own boxes into frames, and moves one to another later", async () => {
  const [a, b, c] = await made("Fern", "Moss", "Spade") as [string, string, string];
  expect((await call("canvas_group", { groups: [{ title: "Plants", ids: [b, a.slice(0, 8)], colour: "green" }, { title: "Tools", ids: [c] }] })).state).toBe("done");
  const [plants, tools] = [columns().find((one) => one.title === "Plants")!, columns().find((one) => one.title === "Tools")!];
  expect(plants).toMatchObject({ tab, colour: "green" });
  expect(plants.boxes).toBeUndefined();
  expect([inside("Plants").toSorted(), inside("Tools")]).toEqual([[a, b].toSorted(), [c]]);
  expect(apart(plants.id, tools.id)).toBe(true);
  const [frame, first] = [at(plants.id)!, at(a)!];
  // The title says which one, what is in it stays as it lies, and a frame that is empty now goes.
  expect((await call("canvas_group", { groups: [{ title: "plants", ids: [c] }] })).state).toBe("done");
  expect(columns()).toMatchObject([{ id: plants.id, title: "Plants", colour: "green" }]);
  expect(inside("Plants").toSorted()).toEqual([a, b, c].toSorted());
  const [frame2, first2] = [at(plants.id)!, at(a)!];
  expect([first2.x! - frame2.x!, first2.y! - frame2.y!]).toEqual([first.x! - frame.x!, first.y! - frame.y!]);
  expect(at(c)!.y).toBeGreaterThan(first2.y!);
});

test("a group is a column when its order matters, and is laid out anew as a frame when an agent says so", async () => {
  const [a, b, c] = await made("One", "Two", "Three") as [string, string, string];
  await call("canvas_group", { groups: [{ title: "Steps", ids: [b, a], list: true }] });
  expect(columns()).toMatchObject([{ title: "Steps", boxes: [b, a] }]);
  // Without a word about it, it stays a column.
  await call("canvas_group", { groups: [{ title: "Steps", ids: [c] }] });
  expect(columns()).toMatchObject([{ title: "Steps", boxes: [b, a, c] }]);
  expect((await call("canvas_group", { groups: [{ title: "Steps", ids: [], list: false }] })).state).toBe("done");
  expect(columns()[0]!.boxes).toBeUndefined();
  expect(inside("Steps").toSorted()).toEqual([a, b, c].toSorted());
  expect(JSON.stringify(await call("canvas_group", { groups: [{ title: "Nothing", ids: [], list: false }] }))).toContain("Say which boxes");
});

test("an agent uses the sizes that a page showed", async () => {
  const [a, b] = await made("Fern", "Moss") as [string, string];
  p.project.setSizes([{ id: a, w: 250, h: 900 }, { id: b, w: 250, h: 700 }]);
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a, b] }] });
  expect(at(columns()[0]!.id)!.h).toBeGreaterThan(900);
  expect(at(columns()[0]!.id)!.h).toBeLessThan(1100); // beside each other
});

test("new columns keep clear of what is there", async () => {
  const [a] = await made("Fern");
  const wall = crypto.randomUUID();
  await p.project.addItem({ id: wall, tab, kind: "note", text: "# Mine" });
  await p.project.setLayout([{ id: a!, x: 1000, y: 0, w: 300, h: 100 }, { id: wall, x: 1100, y: 40, w: 300, h: 300 }], "page");
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a] }] });
  const [box, mine] = [at(columns()[0]!.id)!, at(wall)!];
  expect(box.x! + box.w! <= mine.x! || box.x! >= mine.x! + 300 || box.y! >= mine.y! + 300 || box.y! + box.h! <= mine.y!).toBe(true);
  expect(mine).toMatchObject({ x: 1100, y: 40 });
});

test("what the user made or put together is only moved after a yes", async () => {
  const [a, b] = await made("Fern", "Moss");
  const mine = crypto.randomUUID();
  await p.project.addItem({ id: mine, tab, kind: "note", text: "# Mine" });
  await p.project.setFrame({ id: "own", tab, title: "Favourites", removed: false, boxes: [a!] });
  await p.project.setLayout([{ id: "own", x: 0, y: 2000, w: 288, h: 96 }], "page");
  for (const [ids, says] of [[[mine], "- Mine"], [[a], "now in “Favourites”"]] as const) {
    await p.do(["canvas_group", { groups: [{ title: "Sorted", ids }] }]);
    await p.until("the question", () => tool()?.ask);
    expect(tool().ask!.reason).toBe("Arrange the boxes in a group");
    expect(JSON.stringify(tool().change)).toContain(says);
    await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, false, false);
    await p.ended();
    expect(columns()).toMatchObject([{ id: "own", boxes: [a] }]);
  }
  // A column of the agent that the user changed is the user's.
  await call("canvas_group", { groups: [{ title: "Sorted", ids: [b] }] });
  const sorted = columns().find((one) => one.title === "Sorted")!;
  await p.project.setFrame({ ...sorted, colour: "blue" });
  await p.do(["canvas_group", { groups: [{ title: "Other", ids: [b] }] }]);
  await p.until("the question", () => tool()?.ask);
  await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, true, false);
  await p.ended();
  expect(inside("Other")).toEqual([b!]);
  expect(columns().some((one) => one.id === sorted.id)).toBe(true);
});

test("nothing moves when a group is not clear", async () => {
  const [a] = await made("Fern");
  await p.project.setFrame({ id: "f", tab, title: "By hand", removed: false });
  await p.project.setLayout([{ id: "f", x: 3000, y: 0, w: 300, h: 300 }], "page");
  for (const [groups, why] of [
    [[{ title: "A", ids: [a] }, { title: "B", ids: [a] }], "two groups"], [[{ title: "A", ids: [a] }, { title: "a", ids: [a] }], "Two groups are called"], [[{ title: " ", ids: [a] }], "needs a title"],
    [[{ title: "A", ids: [a], colour: "pink" }], "no colour pink"], [[{ title: "A", ids: ["abcd1234"] }], "no single box"], [[{ title: "A", ids: [p.id] }], "no single box"],
  ] as const) expect(JSON.stringify(await call("canvas_group", { groups }))).toContain(why);
  expect(columns()).toMatchObject([{ id: "f" }]);
  // Into a frame of the user only after a yes.
  await p.do(["canvas_group", { groups: [{ title: "by hand", ids: [a] }] }]);
  await p.until("the question", () => tool()?.ask);
  await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, true, false);
  await p.ended();
  expect(inside("By hand")).toEqual([a!]);
});

test("an agent sees where everything lies when it asks", async () => {
  const [a] = await made("Fern");
  await p.project.setLayout([{ id: a!, x: 1204, y: 96, w: 300, h: 200 }], "page");
  expect((await call("canvas", {})).output).not.toContain("Where they lie");
  expect((await call("canvas", { places: true })).output).toContain(`1200, 100 · 300×200 · ${a!.slice(0, 8)} "Fern"`);
});

/** Whether two things are clear of each other. */
const apart = (a: string, b: string) => { const [one, two] = [at(a)!, at(b)!]; return one.x! + one.w! <= two.x! || two.x! + two.w! <= one.x! || one.y! + one.h! <= two.y! || two.y! + two.h! <= one.y!; };

test("an agent lays its groups out like a compass", async () => {
  const ids = await made("Middle", "Up", "Down", "Left", "Right", "Far left");
  await call("canvas_group", { groups: ["Overview", "North", "South", "West", "East", "Wild West"].map((title, index) => ({ title, ids: [ids[index]] })) });
  const moves = [["North", "above"], ["South", "below"], ["West", "left"], ["East", "right"], ["Wild West", "left"]].map(([what, side]) => ({ what, side, of: "overview" }));
  expect((await call("canvas_place", { moves })).state).toBe("done");
  const [mid, north, south, west, east, wild] = ["Overview", "North", "South", "West", "East", "Wild West"].map((title) => columns().find((one) => one.title === title)!.id) as [string, string, string, string, string, string];
  expect([at(north)!.x, at(south)!.x, at(west)!.y, at(east)!.y]).toEqual([at(mid)!.x, at(mid)!.x, at(mid)!.y, at(mid)!.y]);
  expect(at(north)!.y!).toBeLessThan(at(mid)!.y!);
  expect(at(south)!.y!).toBeGreaterThan(at(mid)!.y!);
  // The second one to the left goes past the first.
  expect(at(wild)!.x!).toBeLessThan(at(west)!.x!);
  expect(at(west)!.x!).toBeLessThan(at(mid)!.x!);
  expect(at(east)!.x!).toBeGreaterThan(at(mid)!.x!);
  const all = [mid, north, south, west, east, wild];
  expect(all.every((a, i) => all.slice(i + 1).every((b) => apart(a, b)))).toBe(true);
  // Its box went along.
  expect(["Overview", "North", "South", "West", "East", "Wild West"].map(inside)).toEqual(ids.map((id) => [id]));
});

test("a single box goes beside another, and what is the user's only after a yes", async () => {
  const [a, b] = await made("Fern", "Moss");
  const mine = crypto.randomUUID();
  await p.project.addItem({ id: mine, tab, kind: "note", text: "# Mine" });
  await p.project.setLayout([{ id: a!, x: 0, y: 1000, w: 300, h: 100 }, { id: b!, x: 900, y: 1000, w: 300, h: 100 }, { id: mine, x: 2000, y: 1000, w: 300, h: 100 }], "page");
  expect((await call("canvas_place", { moves: [{ what: a, side: "right", of: b }] })).state).toBe("done");
  expect(at(a!)).toMatchObject({ x: 1248, y: 1000, w: 300, h: 100 });
  for (const yes of [false, true]) {
    await p.do(["canvas_place", { moves: [{ what: mine, side: "below", of: b }] }]);
    await p.until("the question", () => tool()?.ask);
    expect(tool()).toMatchObject({ ask: { reason: "Move “Mine” on the canvas" }, change: [{ after: "Mine below Moss" }] });
    await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, yes, false);
    await p.ended();
    expect(at(mine)!.x).toBe(yes ? 900 : 2000);
  }
  // Its own box, but in a frame that the user drew around it.
  await p.project.setFrame({ id: "f", tab, title: "By hand", removed: false });
  await p.project.setLayout([{ id: "f", x: 1200, y: 900, w: 400, h: 400 }], "page");
  await p.do(["canvas_place", { moves: [{ what: a, side: "left", of: b }] }]);
  await p.until("the question", () => tool()?.ask);
  await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, false, false);
  await p.ended();
  expect(at(a!)!.x).toBe(1248);
});

test("nothing moves when a place is not clear", async () => {
  const [a, b] = await made("Fern", "Moss");
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a], list: true }] });
  await p.project.setFrame({ id: "f", tab, title: "By hand", removed: false });
  await p.project.setLayout([{ id: "f", x: 3000, y: 0, w: 300, h: 300 }], "page");
  const before = JSON.stringify(p.map().layout);
  for (const [what, side, of, why] of [
    [b, "north", "Plants", "no side north"], [b, "left", b, "beside itself"], ["Nobody", "left", b, "no group or box Nobody"], [a, "left", b, "in the group"], [p.id, "left", b, "a conversation"],
  ] as const) expect(JSON.stringify(await call("canvas_place", { moves: [{ what: b, side: "below", of: "Plants" }, { what, side, of }] }))).toContain(why);
  expect(JSON.stringify(p.map().layout)).toBe(before);
  await p.project.setLayout([{ ...at(b!)!, id: b!, locked: true }], "page");
  expect(JSON.stringify(await call("canvas_place", { moves: [{ what: b, side: "left", of: "Plants" }] }))).toContain("locked");
  expect(at(b!)).toEqual({ id: b!, locked: true });
});

const colourOf = (id: string) => p.map().items.find((one) => one.id === id)!.colour;

test("an agent colours its notes and groups, and takes a colour off", async () => {
  const [a, b] = await made("Fern", "Moss");
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a] }] });
  expect((await call("canvas_colour", { colours: [{ what: [a, "plants"], colour: "green" }, { what: [b!.slice(0, 8)], colour: "red" }] })).state).toBe("done");
  expect([colourOf(a!), colourOf(b!)]).toEqual(["green", "red"]);
  expect(columns()).toMatchObject([{ title: "Plants", colour: "green" }]);
  expect((await call("canvas_colour", { colours: [{ what: [b, "Plants"], colour: "none" }] })).state).toBe("done");
  expect([colourOf(b!), columns()[0]!.colour]).toEqual([undefined, undefined]);
  // The group is still the agent's.
  expect((await call("canvas_colour", { colours: [{ what: ["Plants"], colour: "blue" }] })).state).toBe("done");
});

test("what the user made is only coloured after a yes", async () => {
  const mine = crypto.randomUUID();
  await p.project.addItem({ id: mine, tab, kind: "note", text: "# Mine" });
  await p.project.setFrame({ id: "f", tab, title: "By hand", removed: false });
  await p.project.setLayout([{ id: "f", x: 3000, y: 0, w: 300, h: 300 }], "page");
  for (const yes of [false, true]) {
    await p.do(["canvas_colour", { colours: [{ what: [mine, "By hand"], colour: "violet" }] }]);
    await p.until("the question", () => tool()?.ask);
    expect(tool()).toMatchObject({ ask: { reason: "Colour 2 things on the canvas" }, change: [{ after: "Mine: violet\nBy hand: violet" }] });
    await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, yes, false);
    await p.ended();
    expect([colourOf(mine), columns()[0]!.colour]).toEqual(yes ? ["violet", "violet"] : [undefined, undefined]);
  }
});

test("nothing is coloured when something is not clear", async () => {
  const [a] = await made("Fern");
  const link = crypto.randomUUID();
  await p.project.addItem({ id: link, tab, kind: "link", text: "https://example.invalid/" });
  for (const [what, colour, why] of [[[a], "pink", "no colour pink"], [["Nobody"], "red", "no note or group Nobody"], [[link], "red", "cannot have a colour"], [[p.id], "red", "cannot have a colour"], [[a], "red", "there twice"], [[], "red", ""]] as const)
    expect(JSON.stringify(await call("canvas_colour", { colours: [{ what: [a], colour: "green" }, { what, colour }] }))).toContain(why);
  expect(colourOf(a!)).toBe("green"); // only from the last one, which had nothing wrong
});

test("an agent takes groups away by their title, and what is in them stays", async () => {
  const [a, b, c] = await made("Fern", "Moss", "Spade") as [string, string, string];
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a, b], list: true }, { title: "Shell", ids: [c] }] });
  await call("canvas_remove", { ids: [c] });
  // Its own, also with a box beside it in one call.
  expect(await call("canvas_remove", { ids: ["shell"] })).toMatchObject({ state: "done", output: 'Took away the group "Shell".' });
  expect(columns().map((one) => one.title)).toEqual(["Plants"]);
  expect(await call("canvas_remove", { ids: ["Plants", b] })).toMatchObject({ state: "done" });
  expect(columns()).toEqual([]);
  expect(p.map().items.filter((one) => !one.removed).map((one) => one.id)).toEqual([a]);
  expect(at(a)!.x).toBeNumber();
  expect(JSON.stringify(await call("canvas_remove", { ids: ["Nothing here"] }))).toContain("There is no single box");
});

test("the user is asked before a group of theirs goes, and of several with one title the empty ones are meant", async () => {
  const [a] = await made("Fern") as [string];
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a] }] });
  const full = columns()[0]!.id;
  for (const id of ["e1", "e2"]) {
    await p.project.setFrame({ id, tab, title: "Plants", removed: false });
    await p.project.setLayout([{ id, x: 9000, y: id === "e1" ? 0 : 900, w: 240, h: 240 }], "page");
  }
  await p.do(["canvas_remove", { ids: ["Plants"] }]);
  await p.until("the question", () => tool()?.ask);
  expect(tool()).toMatchObject({ ask: { reason: "Take away 2 groups" } });
  await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, true, false);
  await p.ended();
  expect(columns().map((one) => one.id)).toEqual([full]);
});
