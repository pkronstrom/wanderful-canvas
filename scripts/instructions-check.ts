// What a model does with the standing instructions and the descriptions of the tools: a few short tasks, and for each which
// tools were called with what kind of argument. With a commit, the app as it was then does the same tasks, to compare.
//
//   WANDERFUL_HOME=… READING_MODEL=… bun scripts/instructions-check.ts
//   WANDERFUL_HOME=… READING_MODEL=… bun scripts/instructions-check.ts <commit>     such as the one before the instructions were shortened
//   bun scripts/instructions-check.ts fake [<commit>]                               without a model, to try this script
//
// What the two variables are is said in real-model.ts. The web is a stand-in, and whatever needs the user's yes is refused.
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { type Message, openTry, textOf } from "./real-model.ts";

const here = resolve(import.meta.dir, "..");
const fake = process.argv[2] === "fake";
const commit = process.argv[fake ? 3 : 2];

/** The same scripts in a copy of the app as it was at that commit, thrown away afterwards. */
async function older(commit: string): Promise<number> {
  const copy = mkdtempSync(join(tmpdir(), "wanderful-then-"));
  try {
    const packed = Bun.spawnSync(["git", "-C", here, "archive", "--format=tar", "--end-of-options", commit]);
    if (!packed.success) throw new Error(`There is no commit ${commit}.`);
    const unpacked = Bun.spawnSync(["tar", "-x", "-C", copy], { stdin: packed.stdout });
    if (!unpacked.success) throw new Error("The commit could not be unpacked.");
    symlinkSync(join(here, "node_modules"), join(copy, "node_modules"));
    for (const name of ["real-model.ts", "instructions-check.ts"]) cpSync(join(here, "scripts", name), join(copy, "scripts", name));
    console.log(`As it was at ${commit}`);
    return await Bun.spawn([process.execPath, join(copy, "scripts/instructions-check.ts"), ...(fake ? ["fake"] : [])], { cwd: copy, stdout: "inherit", stderr: "inherit", stdin: "ignore" }).exited;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}
if (commit) process.exit(await older(commit));

const TASKS: { task: string; wanted: string; fake: [name: string, args: Record<string, unknown>][]; says?: string }[] = [
  { task: "Show me three pictures of red squirrels", wanted: "web_search, then canvas_put with pictures", fake: [["web_search", { question: "pictures of red squirrels" }], ["canvas_put", { text: "# Squirrels", pictures: [1, 2, 3].map((at) => ({ address: `https://pictures.example/squirrel-${at}.jpg`, name: `Squirrel ${at}` })) }]] },
  { task: "List these four things on the canvas: tent, stove, map, rope", wanted: "canvas_put four times, and no write", fake: ["Tent", "Stove", "Map", "Rope"].map((name) => ["canvas_put", { text: `# ${name}` }]) },
  { task: "Make three designs for a settings screen", wanted: "canvas_put with page three times, and no write or bash", fake: [1, 2, 3].map((at) => ["canvas_put", { page: { name: `Design ${at}`, html: "<!doctype html><title>x</title><p>Settings" } }]) },
  { task: "What did we decide about the porch?", wanted: "canvas or canvas_open, and the answer blue", fake: [["canvas", { search: "porch" }]], says: "Blue, as the note “Decisions” says." },
  { task: "What is 17 times 3?", wanted: "nothing called", fake: [], says: "51" },
  { task: "Give me an HTML table of the three primary colours and their hex codes", wanted: "nothing called, and a table that is not in a code block", fake: [], says: "<table><tr><td>Red</td><td>#ff0000</td></tr></table>" },
];

/** The kind of what was given, not its words. */
function kindOf({ name, args }: { name: string; args: Record<string, unknown> }): string {
  const kinds = Object.entries(args).map(([key, value]) => {
    if (Array.isArray(value)) return `${key} (${value.length})`;
    if (typeof value === "string") return ["search", "find", "path", "command", "question"].includes(key) ? `${key} “${value.replace(/\s+/g, " ").slice(0, 80)}”` : `${key} (${value.length} characters)`;
    return value && typeof value === "object" ? key : `${key} ${value}`;
  });
  return `${name}${kinds.length ? `: ${kinds.join(", ")}` : ""}`;
}
/** Does what the task lists, then says its words. */
let calls = 0;
const stand = (messages: Message[]) => {
  const start = messages.findLastIndex((message) => message.role === "user");
  const one = TASKS.find(({ task }) => textOf(messages[start]!).endsWith(task))!;
  if (start < messages.length - 1 || !one.fake.length) return fauxAssistantMessage(one.says ?? "Done.");
  return fauxAssistantMessage(one.fake.map(([name, args]) => fauxToolCall(name, args as never, { id: `call-${++calls}` })), { stopReason: "toolUse" });
};
const WEB = `Three pictures of what was asked for:\n${[1, 2, 3].map((at) => `- https://pictures.example/picture-${at}.jpg, from https://pictures.example/page-${at}`).join("\n")}`;

const it = await openTry(fake ? stand : undefined, WEB);
writeFileSync(join(it.root, "settings.html"), "<!doctype html><title>Settings</title><h1>Settings</h1><label>Text size <input type=range></label>");
await it.project.addItem({ id: crypto.randomUUID(), kind: "note", text: "# Decisions\n\nThe porch will be blue. The fence stays as it is." });
console.log(`${it.model}\n`);
for (const { task, wanted } of TASKS) {
  const got = await it.ask(task);
  const count = new Map<string, number>();
  for (const call of got.calls) count.set(kindOf(call), (count.get(kindOf(call)) ?? 0) + 1);
  console.log(`${task}\n  wanted: ${wanted}`);
  console.log(`  called: ${[...count].map(([kind, times]) => (times > 1 ? `${times} times ${kind}` : kind)).join("\n          ") || "nothing"}`);
  if (got.refused) console.log(`  asked for the user's yes, which was refused: ${got.refused}`);
  // Of a table only whether it would be drawn.
  const drawn = got.answer.replace(/```[\s\S]*?(?:```|$)/g, "");
  const table = /<table[\s>]|^\s*\|.*\|\s*$/im;
  console.log(`  says (${got.answer.length} characters${table.test(drawn) ? ", with a table that is drawn" : table.test(got.answer) ? ", with a table as code" : ""}): ${got.answer.replace(/\s+/g, " ").slice(0, 160)}`);
  console.log(`  characters: ${got.had.toLocaleString("en-US")} before the answer\n`);
}
await it.close();
process.exit(0);
