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
const at = (id: string) => p.map().layout.find((one) => one.id === id);

test("an agent sorts its own boxes into columns beside each other, and moves one to another later", async () => {
  const [a, b, c] = await made("Fern", "Moss", "Spade");
  expect((await call("canvas_group", { groups: [{ title: "Plants", ids: [b, a!.slice(0, 8)], colour: "green" }, { title: "Tools", ids: [c] }] })).state).toBe("done");
  const [plants, tools] = [columns().find((one) => one.title === "Plants")!, columns().find((one) => one.title === "Tools")!];
  expect(plants).toMatchObject({ tab, colour: "green", boxes: [b, a] });
  expect(at(tools.id)!.x! - at(plants.id)!.x!).toBeGreaterThan(at(plants.id)!.w!);
  expect(at(tools.id)!.y).toBe(at(plants.id)!.y);
  const before = at(plants.id);
  // The title says which one, and a column that is empty now goes.
  expect((await call("canvas_group", { groups: [{ title: "plants", ids: [c] }] })).state).toBe("done");
  expect(columns()).toMatchObject([{ id: plants.id, title: "Plants", colour: "green", boxes: [b, a, c] }]);
  expect(at(plants.id)).toEqual(before!);
});

test("new columns keep clear of what is there", async () => {
  const [a] = await made("Fern");
  const wall = crypto.randomUUID();
  await p.project.addItem({ id: wall, tab, kind: "note", text: "# Mine" });
  await p.project.setLayout([{ id: a!, x: 1000, y: 0, w: 300, h: 100 }, { id: wall, x: 1100, y: 40, w: 300, h: 300 }], "page");
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a] }] });
  const [box, mine] = [at(columns()[0]!.id)!, at(wall)!];
  expect(box.x! + box.w! <= mine.x! || box.x! >= mine.x! + 300 || box.y! >= mine.y! + 300 || box.y! + 96 <= mine.y!).toBe(true);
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
  expect(columns().find((one) => one.title === "Other")).toMatchObject({ boxes: [b] });
  expect(columns().some((one) => one.id === sorted.id)).toBe(true);
});

test("nothing moves when a group is not clear", async () => {
  const [a] = await made("Fern");
  await p.project.setFrame({ id: "f", tab, title: "By hand", removed: false });
  await p.project.setLayout([{ id: "f", x: 3000, y: 0, w: 300, h: 300 }], "page");
  for (const [groups, why] of [
    [[{ title: "A", ids: [a] }, { title: "B", ids: [a] }], "two groups"], [[{ title: "A", ids: [a] }, { title: "a", ids: [a] }], "Two groups are called"], [[{ title: " ", ids: [a] }], "needs a title"],
    [[{ title: "A", ids: [a], colour: "pink" }], "no colour pink"], [[{ title: "A", ids: ["abcd1234"] }], "no single box"], [[{ title: "by hand", ids: [a] }], "Take another title"], [[{ title: "A", ids: [p.id] }], "no single box"],
  ] as const) expect(JSON.stringify(await call("canvas_group", { groups }))).toContain(why);
  expect(columns()).toMatchObject([{ id: "f" }]);
});

test("an agent sees where everything lies when it asks", async () => {
  const [a] = await made("Fern");
  await p.project.setLayout([{ id: a!, x: 1204, y: 96, w: 300, h: 200 }], "page");
  expect((await call("canvas", {})).output).not.toContain("Where they lie");
  expect((await call("canvas", { places: true })).output).toContain(`1200, 100 · 300×200 · ${a!.slice(0, 8)} "Fern"`);
});
