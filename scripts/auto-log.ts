// What Auto decided, from the file that WANDERFUL_DEBUG=1 writes. Questions the user allowed are the ones to tune away.
import { existsSync, readFileSync } from "node:fs";
import { debugFile } from "../src/debug.ts";

type Line = { kind: string; task?: string; command?: string; by?: string; allow?: boolean; why?: string; ms?: number; failed?: boolean };
const file = process.argv[2] ?? debugFile();
const lines = [`${file}.old`, file].filter((one) => existsSync(one)).flatMap((one) => readFileSync(one, "utf8").split("\n").flatMap((line): Line[] => { try { return [JSON.parse(line)]; } catch { return []; } }));
const decided = lines.filter((one) => one.kind === "auto");
const answers = new Map(lines.filter((one) => one.kind === "auto-answer").map((one) => [one.task, one.allow]));
const asked = decided.filter((one) => !one.allow);
const times = lines.filter((one) => one.kind === "checker").map((one) => one.ms ?? 0).sort((a, b) => a - b);
const show = (title: string, some: Line[]) => {
  console.log(`\n${title}: ${some.length}`);
  for (const one of some) console.log(`  [${one.by}] ${one.why}\n      ${(one.command ?? "").replace(/\s+/g, " ").slice(0, 160)}`);
};
console.log(`${decided.length} commands. ${decided.length - asked.length} ran by themselves, ${asked.length} asked.`);
if (times.length) console.log(`The checker took ${times[times.length >> 1]} ms in the middle, ${times.at(-1)} ms at most.`);
show("Asked, and the user allowed it", asked.filter((one) => answers.get(one.task) === true));
show("Asked, and the user refused", asked.filter((one) => answers.get(one.task) === false));
show("Asked, no answer yet", asked.filter((one) => !answers.has(one.task)));
