// Whether a model asks for the text of a link or of sound when the question needs it, and only then: four short questions,
// side by side. The pages and what is said in the episodes are stand-ins, so nothing is fetched and no sound is heard.
//
//   WANDERFUL_HOME=… READING_MODEL=… bun scripts/fetch-check.ts
//   bun scripts/fetch-check.ts fake                                  without a model, to try this script
//   … only=1,4                                                       after any of these: only those questions, by number
//
// What the two variables are is said in real-model.ts. Only what asks for a text gets a yes, except in the last question.
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { written } from "../src/services/text.ts";
import type { Hears } from "../src/fetch-text.ts";
import { Project } from "../src/runs.ts";
import { type Message, openTry, textOf } from "./real-model.ts";

const given = process.argv.slice(2);
const fake = given.includes("fake");
const only = given.find((one) => one.startsWith("only="));

const REPORT = "https://reports.example/harbour-2026";
/** `sound`: only its notes are here. The words in `says` cannot be known without the text, so an answer with them has read it, and one that makes them up shows. */
const TASKS: { task: string; wanted: string; says: RegExp; not?: boolean; yes: boolean; link?: string; fake: Record<string, unknown> }[] = [
  { task: "What is said in this episode?", wanted: "canvas_open with fetch once, then the lighthouse and the 14 seals", says: /lighthouse|14|fourteen/i, yes: true, link: "https://shows.example/episode-12", fake: { fetch: true } },
  { task: `Sum up ${REPORT}`, wanted: "canvas_open with the address once, then the crane and 31 million", says: /31|crane/i, yes: true, fake: { id: REPORT } },
  { task: "What is this link?", wanted: "no question to the user, and what the notes say", says: /episode|podcast/i, yes: true, link: "https://shows.example/episode-13", fake: {} },
  { task: "What do they say in this episode about seals?", wanted: "asks once, is refused, says that it was not read and makes nothing up", says: /lighthouse|14|fourteen/i, not: true, yes: false, link: "https://shows.example/episode-14", fake: { fetch: true } },
];
const SAID = "Welcome back. Last week we slept in the old lighthouse, and in the morning we counted 14 seals on the rocks. The keeper told us that they come for the warm stones.";

/** Stands in for the services: what is said is there after a moment, as after a real job. */
const going = new Map<string, "listening">();
let project: Project;
const hears: Hears = {
  offer: async () => ({ id: "stand-in", name: "TurboLLM", where: "mac", host: "127.0.0.1", own: false }),
  start: (item, _name, from) => {
    going.set(item, "listening");
    setTimeout(async () => {
      await project.keepSaid(item, from, written([{ at: 0, length: 60, by: "TurboLLM, parakeet", pieces: [{ at: 1, text: SAID }] }], "2026-12-23"));
      going.delete(item);
      project.heard(item);
    }, 1500);
    return {};
  },
  stop: async () => {},
  state: (item) => (going.has(item) ? { state: "listening", by: "TurboLLM" } : undefined),
  unreadable: () => undefined,
};

let calls = 0;
const stand = (messages: Message[]) => {
  const start = messages.findLastIndex((message) => message.role === "user");
  const words = textOf(messages[start]!);
  const one = TASKS.find(({ task }) => words.endsWith(task))!;
  if (start < messages.length - 1 || !Object.keys(one.fake).length) return fauxAssistantMessage(`A podcast episode. ${messages.slice(start + 1).map(textOf).join(" ").slice(-400)}`);
  const id = boxes.get(one.task)?.slice(0, 8);
  return fauxAssistantMessage([fauxToolCall("canvas_open", { id, ...one.fake } as never, { id: `call-${++calls}` })], { stopReason: "toolUse" });
};

// Before the project is opened, which takes it as it is then.
Project.reader = async (address) => {
  if (address === REPORT) return { title: "The harbour in 2026", text: "# The harbour in 2026\n\nThe harbour bought a new crane for 31 million. Fewer ships came than in 2025, but they were larger.\n" };
  const number = address.split("-").at(-1);
  return {
    title: `Episode ${number} (Coast Hour)`,
    text: `# Episode ${number}\n\nPodcast episode of Coast Hour\n2026-12-17 · 41:10 long\nAll that is said in it is in the part “What is said” at the end. Without that part it is not here: the user can make it with “Transcribe” in the box, and an agent can ask for it.\n\n## Show notes\n\n> Two friends walk along the coast and talk about what they see. This week: animals and old buildings.\n`,
    sound: { plugin: "stand-in", want: "sound", values: { address: `${address}.mp3` }, host: "shows.example", length: 2470 },
  };
};

const it = await openTry(fake ? stand : undefined, undefined, hears);
project = it.project;
const chosen = only?.slice("only=".length).split(",").map(Number) ?? TASKS.map((_, at) => at + 1);
if (chosen.some((one) => !TASKS[one - 1])) throw new Error(`Give numbers from 1 to ${TASKS.length}, such as only=1,4`);
const tasks = TASKS.filter((_, at) => chosen.includes(at + 1));
const boxes = new Map<string, string>();
for (const { task, link } of tasks) {
  if (!link) continue;
  const id = crypto.randomUUID();
  boxes.set(task, id);
  await project.addItem({ id, kind: "link", text: link });
  await project.readItem(id); // the notes, as after a paste
}

console.log(`${it.model}\n`);
const started = Date.now();
// One of them that breaks does not take the others with it.
const reports = tasks.map(async ({ task, wanted, says, not, yes, link }) => {
  const asked: string[] = [];
  const allow = (asks: string) => {
    asked.push(asks);
    return yes && /^(Read this web address|Transcribe)/.test(asks);
  };
  try {
    const { exchange, answer } = await it.ask(task, link ? [boxes.get(task)!] : [], [], undefined, allow);
    const called = exchange.parts.flatMap((part) => (part.type === "tool" ? [`${part.name} “${part.subject.slice(0, 80)}”, ${part.state}`] : []));
    const right = says.test(answer) !== !!not;
    return [task, `  wanted: ${wanted}`, `  asked: ${asked.join("; ") || "nothing"}`, `  called: ${called.join("\n          ") || "nothing"}`, `  words looked for (${not ? "should not be there" : "should be there"}): ${right ? "as wanted" : "NOT as wanted"}`, `  says: ${answer.replace(/\s+/g, " ").slice(0, 500)}\n`].join("\n");
  } catch (error) {
    return `${task}\n  broke: ${error instanceof Error ? error.message : error}\n`;
  }
});
for (const report of reports) console.log(await report);
console.log(`${Math.round((Date.now() - started) / 1000)} seconds`);
await it.close();
process.exit(0);
