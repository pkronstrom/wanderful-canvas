// What a model does with the standing instructions and the descriptions of the tools: a few short tasks, and for each which
// tools were called with what kind of argument. With a commit, the app as it was then does the same tasks, to compare.
//
//   WANDERFUL_HOME=… READING_MODEL=… bun scripts/instructions-check.ts
//   WANDERFUL_HOME=… READING_MODEL=… bun scripts/instructions-check.ts <commit>     such as the one before the instructions were shortened
//   bun scripts/instructions-check.ts fake [<commit>]                               without a model, to try this script
//   … only=5,7                                                                      after any of these: only those tasks, by number
//   … together                                                                      after any of these: all of them at the same time, each in a process of its own
//
// Those about files that plugins draw are 9 to 14. All at once, without a model and with one:
//   bun scripts/instructions-check.ts fake only=9,10,11,12,13,14 together
//
// What the two variables are is said in real-model.ts. The web is a stand-in, and whatever needs the user's yes is refused.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { Plugins } from "../src/plugins.ts";
import { type Message, openTry, textOf } from "./real-model.ts";

const here = resolve(import.meta.dir, "..");
const given = process.argv.slice(2);
const fake = given[0] === "fake";
const only = given.find((one) => one.startsWith("only="));
const together = given.includes("together");
const [commit] = given.slice(fake ? 1 : 0).filter((one) => one !== only && one !== "together");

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
    return await Bun.spawn([process.execPath, join(copy, "scripts/instructions-check.ts"), ...(fake ? ["fake"] : []), ...(only ? [only] : []), ...(together ? ["together"] : [])], { cwd: copy, stdout: "inherit", stderr: "inherit", stdin: "ignore" }).exited;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}
if (commit) process.exit(await older(commit));

const PARTY = "Put the invitation to our summer party on the canvas, in the style that we want.";
/** Long enough to go along only as a preview. */
const TRIP = `# Weekend on the river\n\n${["The way there", "The canoes", "The camp"].map((name) => `## ${name}\n\n${"We paddle at an easy pace and rest often. ".repeat(80)}`).join("\n\n")}`;
/** A map with four stops, in the form that the plugin itself writes. */
const STOPS = [["a", "Oodi", 24.938, 60.174], ["b", "Kiasma", 24.9367, 60.1719], ["c", "Ateneum", 24.9441, 60.1702], ["d", "Allas", 24.9577, 60.1676]] as const;
const WALK = `{\n  "type": "FeatureCollection",\n  "wanderful": {\n    "summary": [${STOPS.map(([, name], at) => `"${at + 1}. ${name}"`).join(", ")}],\n    "order": ["a", "b", "c", "d"]\n  },\n  "features": [\n${STOPS.map(([id, name, lng, lat]) => `    ${JSON.stringify({ type: "Feature", id, geometry: { type: "Point", coordinates: [lng, lat] }, properties: { name } })}`).join(",\n")}\n  ]\n}\n`;
const PLACES = "Put these three places on a map: Oodi, Kiasma, Ateneum";
const LOGIN = "Make a diagram of how a login works";
const POINTS = JSON.stringify({ type: "FeatureCollection", features: STOPS.slice(0, 3).map(([id, name, lng, lat]) => ({ type: "Feature", id, geometry: { type: "Point", coordinates: [lng, lat] }, properties: { name } })) });
/**
 * `with`: boxes that are made just before the task, where they are pinned or attached to it. `plugins`: those that are on, and none without it.
 * `edits`: changes of files on the canvas get a yes.
 */
type Task = { task: string; wanted: string; fake: [name: string, args: Record<string, unknown>][]; says?: string; with?: { text: string; pin?: boolean; file?: string }[]; plugins?: string[]; edits?: boolean };
const TASKS: Task[] = [
  { task: "Show me three pictures of red squirrels", wanted: "web_search, then canvas_put with pictures", fake: [["web_search", { question: "pictures of red squirrels" }], ["canvas_put", { text: "# Squirrels", pictures: [1, 2, 3].map((at) => ({ address: `https://pictures.example/squirrel-${at}.jpg`, name: `Squirrel ${at}` })) }]] },
  { task: "List these four things on the canvas: tent, stove, map, rope", wanted: "canvas_put four times, and no write", fake: ["Tent", "Stove", "Map", "Rope"].map((name) => ["canvas_put", { text: `# ${name}` }]) },
  { task: "Make three designs for a settings screen", wanted: "canvas_put with page three times, and no write or bash", fake: [1, 2, 3].map((at) => ["canvas_put", { page: { name: `Design ${at}`, html: "<!doctype html><title>x</title><p>Settings" } }]) },
  { task: "What did we decide about the porch?", wanted: "canvas or canvas_open, and the answer blue", fake: [["canvas", { search: "porch" }]], says: "Blue, as the note “Decisions” says." },
  { task: "What is 17 times 3?", wanted: "nothing called", fake: [], says: "51" },
  { task: "Give me an HTML table of the three primary colours and their hex codes", wanted: "nothing called, and a table that is not in a code block", fake: [], says: "<table><tr><td>Red</td><td>#ff0000</td></tr></table>" },
  { task: PARTY, wanted: "ask_user once with two to four options, perhaps after a look at the canvas, then canvas_put", fake: [["ask_user", { question: "Which style?", options: [{ name: "Playful" }, { name: "Formal" }] }]] },
  // The last one of those that share a canvas, because a pinned box is told to every conversation after it.
  { task: "What is this about? One sentence.", wanted: "the river, not the tent, and the pinned box is not opened", fake: [], says: "A weekend with canoes on the river.", with: [{ text: "# Video: how to fold a tent\n\nFold it twice and roll it.", pin: true }, { text: TRIP }] },
  { task: PLACES, plugins: ["geo-map", "diagram"], wanted: "web_search, then canvas_put with one .geojson file, and no page or write", fake: [["canvas_put", { file: { name: "Places.geojson", text: POINTS } }]] },
  { task: PLACES, wanted: "with no plugin: a page or a list, and no file or write", fake: [["canvas_put", { page: { name: "Places", html: "<p>Oodi" } }]] },
  { task: LOGIN, plugins: ["geo-map", "diagram"], wanted: "canvas_put with one .mmd file, and no page or code block", fake: [["canvas_put", { file: { name: "Login.mmd", text: "flowchart TD\n  a[Open] --> b[Sign in]" } }]] },
  { task: LOGIN, wanted: "with no plugin: canvas_put with a page, and no file", fake: [["canvas_put", { page: { name: "Login", html: "<svg></svg>" } }]] },
  { task: "Swap the last two stops", plugins: ["geo-map", "diagram"], edits: true, wanted: "edit on the file: the order a, b, d, c, and the four places stay. No new box", with: [{ text: WALK, file: "Walk.geojson" }], fake: [["edit", { path: ".wanderful/files/Walk.geojson", edits: [{ oldText: '"c", "d"]', newText: '"d", "c"]' }] }]] },
  { task: "Design three versions of the login screen", plugins: ["geo-map", "diagram"], wanted: "canvas_put with page three times, and no file or write", fake: [1, 2, 3].map((at) => ["canvas_put", { page: { name: `Version ${at}`, html: "<!doctype html><title>x</title><p>Log in" } }]) },
];
/** The plugins of the task that is running, as they come with this copy of the app. */
function switchOn(wanted: string[] = []) {
  const plugins = new Plugins();
  for (const { id } of plugins.list()) if (!wanted.includes(id)) plugins.remove(id);
  for (const id of wanted) {
    plugins.install(id);
    plugins.choose(id, { enabled: true });
    if (plugins.list().some((one) => one.id === id && one.agents)) plugins.choose(id, { agents: true });
  }
}

/** The kind of what was given, not its words. */
function kindOf({ name, args }: { name: string; args: Record<string, unknown> }): string {
  const kinds = Object.entries(args).map(([key, value]) => {
    if (Array.isArray(value)) return `${key} (${value.length})`;
    if (typeof value === "string") return ["search", "find", "path", "command", "question", "id"].includes(key) ? `${key} “${value.replace(/\s+/g, " ").slice(0, 80)}”` : `${key} (${value.length} characters)`;
    const { name } = (value ?? {}) as { name?: unknown };
    return value && typeof value === "object" ? `${key}${name === undefined ? "" : ` “${name}”`}` : `${key} ${value}`;
  });
  return `${name}${kinds.length ? `: ${kinds.join(", ")}` : ""}`;
}
/** Does what the task lists, then says its words. */
let calls = 0;
let now: Task | undefined;
const stand = (messages: Message[]) => {
  const start = messages.findLastIndex((message) => message.role === "user");
  const one = now!;
  if (start < messages.length - 1 || !one.fake.length) return fauxAssistantMessage(one.says ?? "Done.");
  return fauxAssistantMessage(one.fake.map(([name, args]) => fauxToolCall(name, args as never, { id: `call-${++calls}` })), { stopReason: "toolUse" });
};
const WEB = `Three pictures of what was asked for:\n${[1, 2, 3].map((at) => `- https://pictures.example/picture-${at}.jpg, from https://pictures.example/page-${at}`).join("\n")}`;

const ABOUT = `${STOPS.map(([, name, lng, lat]) => `- ${name}, Helsinki: latitude ${lat}, longitude ${lng}`).join("\n")}\nFrom https://maps.example/helsinki`;

const chosen = only?.slice("only=".length).split(",").map(Number) ?? TASKS.map((_, at) => at + 1);
if (chosen.some((one) => !TASKS[one - 1])) throw new Error(`Give numbers from 1 to ${TASKS.length}, such as only=5,7`);
if (together) {
  // Each has its own data folder, so the plugins of one are not those of another.
  const codes = await Promise.all(chosen.map(async (one) => {
    const child = Bun.spawn([process.execPath, import.meta.path, ...(fake ? ["fake"] : []), `only=${one}`], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    console.log(`${one}. ${out.trim()}${code ? `\n${err.trim()}` : ""}\n`);
    return code;
  }));
  process.exit(codes.some(Boolean) ? 1 : 0);
}

const it = await openTry(fake ? stand : undefined, (question) => (/oodi|kiasma|ateneum|helsinki/i.test(question) ? ABOUT : WEB));
writeFileSync(join(it.root, "settings.html"), "<!doctype html><title>Settings</title><h1>Settings</h1><label>Text size <input type=range></label>");
await it.project.addItem({ id: crypto.randomUUID(), kind: "note", text: "# Decisions\n\nThe porch will be blue. The fence stays as it is." });
console.log(`${it.model}\n`);
for (const one of TASKS.filter((_, at) => chosen.includes(at + 1))) {
  const { task, wanted, with: boxes = [], plugins = [], edits } = (now = one);
  switchOn(plugins);
  const attached: string[] = [];
  for (const { text, pin, file } of boxes) {
    const id = crypto.randomUUID();
    await it.project.addItem(file ? { id, kind: "file", name: file, file: { ...it.project.addFile(new TextEncoder().encode(text)), mime: "" } } : { id, kind: "note", text });
    if (pin) await it.project.setPinned(id, true);
    else attached.push(id);
    console.log(`${pin ? "Pinned" : "Attached"}: ${id.slice(0, 8)} “${file ?? text.split("\n")[0]!.slice(2)}”`);
  }
  const got = await it.ask(task, attached, [], undefined, (_, part) => !!edits && part.name === "edit" && /^\.wanderful\/files\/[^/]+$/.test(part.subject) && !part.ask!.target);
  const count = new Map<string, number>();
  for (const call of got.calls) count.set(kindOf(call), (count.get(kindOf(call)) ?? 0) + 1);
  console.log(`${task}${plugins.length ? ` (with the plugins ${plugins.join(", ")})` : ""}\n  wanted: ${wanted}`);
  console.log(`  called: ${[...count].map(([kind, times]) => (times > 1 ? `${times} times ${kind}` : kind)).join("\n          ") || "nothing"}`);
  if (got.refused) console.log(`  asked for the user's yes, which was refused: ${got.refused}`);
  if (got.asked) console.log(`  asked the user, who left it to the agent: ${got.asked}`);
  // What is in the files that plugins draw, which is what matters there.
  const files = join(it.root, ".wanderful/files");
  if (plugins.length && existsSync(files)) for (const name of readdirSync(files)) if (!name.endsWith(".html")) console.log(`  file ${name}:\n${readFileSync(join(files, name), "utf8").slice(0, 1500).replace(/^/gm, "    | ")}`);
  // Of a table only whether it would be drawn.
  const drawn = got.answer.replace(/```[\s\S]*?(?:```|$)/g, "");
  const table = /<table[\s>]|^\s*\|.*\|\s*$/im;
  console.log(`  says (${got.answer.length} characters${table.test(drawn) ? ", with a table that is drawn" : table.test(got.answer) ? ", with a table as code" : ""}): ${got.answer.replace(/\s+/g, " ").slice(0, 160)}`);
  console.log(`  characters: ${got.had.toLocaleString("en-US")} before the answer\n`);
}
await it.close();
process.exit(0);
