import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { guarded } from "../src/engine/tools.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string;
let app: Awaited<ReturnType<typeof openProject>> | undefined;
beforeEach(() => void ({ base, root } = folders()));
afterEach(async () => {
  await app?.project.close();
  app = undefined;
  rmSync(base, { recursive: true, force: true });
  delete process.env.WANDERFUL_HOME;
});

/** Runs the child until it is ready, kills it the hard way, and opens the project again. */
async function killed(what: string) {
  const child = Bun.spawn(["bun", join(import.meta.dir, "crash-child.ts"), base, what], { env: process.env, stdout: "pipe", stderr: "inherit" });
  let said = "";
  for await (const chunk of child.stdout) if ((said += new TextDecoder().decode(chunk)).includes("READY")) break;
  expect(said).toContain("READY");
  child.kill("SIGKILL");
  await child.exited;
  return (app = await openProject(base));
}
const ran = () => readFileSync(join(root, "ran.txt"), "utf8").split("\n").filter((line) => line === "start").length;

test("killed while answering: the answer is finished, and the queue goes on", async () => {
  const app = await killed("stream");
  await app.until("both", () => app.view().exchanges.length === 2 && app.view().exchanges.every((item) => item.state === "finished"), 15_000);
  const first = app.view().exchanges[0]!.parts.filter((part) => part.type === "text");
  expect(first.length).toBe(1); // the cut-off attempt is not shown beside the full answer
  expect(first[0]!.text).toEndWith("END");
  expect(app.answer()).toBe("Seen: LONG | queued behind it");
}, 30_000);

test("killed while waiting for approval: the question is still there and works", async () => {
  const app = await killed("approval");
  const { ask } = await app.asked();
  expect(existsSync(join(root, "ran.txt"))).toBe(false);
  await app.project.decide(app.id, ask!.action, ask!.key, true, false);
  await app.ended();
  expect(app.tools()[0]!.state).toBe("done");
  expect(ran()).toBe(1);
}, 30_000);

test("killed during a command: not repeated, held for the user, and changes wait for the leftover", async () => {
  const app = await killed("command");
  await app.until("the choice", () => app.last().state === "held");
  expect(app.tools()[0]!.state).toBe("interrupted");
  expect(app.view().conversation.commands).toMatchObject([{ locks: true, command: "echo start >> ran.txt; sleep 4; echo end >> ran.txt" }]);
  await app.project.goOn(app.id, true);
  expect((await app.ended()).state).toBe("finished");
  expect(app.answer()).toContain("interrupted");

  await app.do(["bash", { command: "echo next >> ran.txt" }]);
  await app.until("the reason for waiting", () => app.tools()[0]?.note);
  expect(app.tools()[0]!.ask).toBeUndefined();
  app.project.command(app.view().conversation.commands[0]!.id, "end");
  const { ask } = await app.asked();
  await app.project.decide(app.id, ask!.action, ask!.key, true, false);
  await app.ended();
  expect(readFileSync(join(root, "ran.txt"), "utf8")).toBe("start\nnext\n");
  expect(app.view().conversation.commands).toEqual([]);
}, 30_000);

test("killed during a command: End here stops without another answer", async () => {
  const app = await killed("command");
  await app.until("the choice", () => app.last().state === "held");
  const calls = app.fake.state.callCount;
  await app.project.goOn(app.id, false);
  expect((await app.ended()).state).toBe("stopped");
  expect(app.fake.state.callCount).toBe(calls);
  expect(ran()).toBe(1);
  await app.ask("then");
  await app.ended();
  expect(app.last().state).toBe("finished");
}, 30_000);

test("the tools' environment opens only allowed files or the approved one", async () => {
  writeFileSync(join(root, "fine.txt"), "fine");
  writeFileSync(join(root, ".env"), "KEY=1");
  writeFileSync(join(base, "one.txt"), "one");
  writeFileSync(join(base, "two.txt"), "two");
  symlinkSync(join(base, "two.txt"), join(root, "link.txt"));
  const env = guarded(new NodeExecutionEnv({ cwd: root }), root, join(base, "one.txt"))!;
  const read = async (path: string) => {
    const result = await env.readTextFile(path, context);
    return result.ok ? result.value : result.error;
  };
  expect(await read("fine.txt")).toBe("fine");
  expect(await read("../one.txt")).toBe("one");
  for (const path of [".env", "link.txt", "../two.txt"]) await expect(read(path)).rejects.toThrow("not the file that was approved");
  await expect(env.openBinaryReader("link.txt", undefined, context)).rejects.toThrow("not the file");
  await expect(env.writeFile("fine.txt", "x", context)).rejects.toThrow("Nothing was changed");
});
