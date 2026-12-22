import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../src/errors.ts";
import { folders, openProject } from "./helpers.ts";

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>, asked: string[];
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base);
  asked = [];
  p.project.webPicture = async (address) => {
    asked.push(address);
    if (address.includes("gone")) throw new UserError("a.example did not give the picture (404).");
    return PNG;
  };
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
type Tool = { type: string; state: string; output: string; box?: { id: string }; ask?: { reason: string; canAllowAll: boolean; action: string; key: string }; change?: { after: string }[] };
const tool = () => p.last().parts.find((part) => part.type === "tool") as unknown as Tool | undefined;
const put = async (args: Record<string, unknown>, allow: boolean) => {
  await p.do(["canvas_put", args]);
  const ask = (await p.until("the question", () => tool()?.ask))!;
  expect(asked).toEqual([]);
  const { change } = tool()!;
  await p.project.decide(p.id, ask.action, ask.key, allow, false);
  await p.ended();
  return { ask, change, tool: tool()! };
};
const pictures = [
  { address: "https://a.example/1.png?x=1", name: "Sortly (home)", from: "https://a.example/app_(1)" },
  { address: "https://b.example/2.png", name: "../Nest [Egg]" },
  { address: "https://b.example/gone.png", name: "Lost" },
];

test("a gallery is asked for once, then its pictures are saved with the canvas and shown from there", async () => {
  const { ask, change, tool } = await put({ text: "# Screenshots", pictures }, true);
  expect([ask.reason, ask.canAllowAll]).toEqual(["Get 3 pictures from a.example, b.example", false]);
  for (const { address } of pictures) expect(change![0]!.after).toContain(address);
  expect([tool.state, tool.output.includes("Lost: a.example did not give")]).toEqual(["done", true]);
  const box = p.map().items.find((one) => one.id === tool.box!.id)!;
  expect([box.kind, box.title]).toEqual(["note", "Screenshots"]);
  const places = [...box.text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((one) => one[1]!);
  expect(places.length).toBe(2);
  for (const place of places) expect(await p.project.picture(place)).toEqual(PNG);
  expect(box.text).toContain("(https://a.example/app_%281%29)");
  expect(readdirSync(join(root, ".wanderful", "files")).length).toBe(1);
});

test("without a yes nothing is fetched or made", async () => {
  const { tool } = await put({ text: "# Screenshots", pictures }, false);
  expect([tool.state, asked.length, p.map().items.length, existsSync(join(root, ".wanderful", "files"))]).toEqual(["refused", 0, 0, false]);
});
