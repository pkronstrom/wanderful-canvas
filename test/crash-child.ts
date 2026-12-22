// Gets a project into a state and then waits to be killed. Started by crash.test.ts.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openProject } from "./helpers.ts";

const [base, what] = process.argv.slice(2) as [string, string];
const app = await openProject(base, what === "stream" ? 60 : 2000);
if (what === "stream") {
  await app.ask("LONG");
  await app.ask("queued behind it");
  await app.until("some words", () => JSON.stringify(app.view().exchanges[0]!.parts).length > 90);
  await Bun.sleep(1200); // long enough for the engine to have stored a part of it
} else if (what === "round") {
  await app.do(["write", { path: "ok.txt", content: "1" }]);
  const { ask } = await app.asked();
  await app.project.decide(app.id, ask!.action, ask!.key, true, true);
  await app.ended();
  await app.do(["bash", { command: "echo start >> ran.txt; sleep 1" }], ["write", { path: "after.txt", content: "x" }]);
  const second = await app.asked();
  await app.project.decide(app.id, second.ask!.action, second.ask!.key, true, false);
  await app.until("the command", () => existsSync(join(base, "project/ran.txt")));
} else {
  await app.do(["bash", { command: what === "approval" ? "echo start >> ran.txt" : "echo start >> ran.txt; sleep 4; echo end >> ran.txt" }]);
  const { ask } = await app.asked();
  if (what === "command") {
    await app.project.decide(app.id, ask!.action, ask!.key, true, false);
    await app.until("the command", () => existsSync(join(base, "project/ran.txt")));
  }
}
console.log("READY");
await Bun.sleep(60_000);
