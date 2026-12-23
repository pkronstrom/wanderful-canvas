// How many characters reach an agent, measured with the fake model: what goes along with a question, and what it takes to find one decision.
// bun scripts/context-size.ts
import { rmSync } from "node:fs";
import { folders, openProject } from "../test/helpers.ts";
import { wanderfulTools } from "../src/engine/tools.ts";
import type { Item } from "../src/shared.ts";

const words = "The pump was measured again in the cold week and the figures were written down for the next meeting. ";
const prose = (length: number) => words.repeat(Math.ceil(length / words.length)).slice(0, length);
const pdf = (name: string, pages: number) => `# ${name}\n\n${Array.from({ length: pages }, (_, at) => `## Page ${at + 1}\n\n${prose(1980)}`).join("\n\n")}\n`;
const chapters = (name: string, length: number) => `# ${name}\n\n${Array.from({ length: 12 }, (_, at) => `## Chapter ${at + 1}\n\n${prose(length / 12)}`).join("\n\n")}\n`;

const { base } = folders();
const p = await openProject(base, 5e7);
type Inside = { keepWords(item: Item, title: string, text: string): Promise<void>; look(id: number, what: object): Promise<{ text: string }>; conversations: Map<string, { engineId: number }> };
const inside = p.project as unknown as Inside;
const sent = async (question: string, items: string[]) => {
  // Each in a conversation of its own. The engine also sends long ones to be summed up, which is not what is counted.
  const id = crypto.randomUUID();
  await p.project.branch({ id, questionId: `${id}-1`, question, items });
  await p.until("the end", () => p.view(id).exchanges.at(-1)?.closed);
  return p.fake.sent.findLast((one) => one.endsWith(question))!.length;
};
const note = async (text: string) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text });
  return id;
};
const pdfs: string[] = [];
for (const name of ["Heating", "Cooling", "Costs"]) {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "file", name: `${name}.pdf`, file: { ...p.project.addFile(new TextEncoder().encode(`%PDF ${name}`)), mime: "application/pdf" } });
  await p.until("the reading to fail", () => p.map().items.find((one) => one.id === id)?.reading?.problem);
  await inside.keepWords(p.map().items.find((one) => one.id === id)!, name, pdf(name, 100));
  pdfs.push(id);
}
const notes = await Promise.all([1, 2, 3, 4, 5].map((at) => note(chapters(`Note ${at}`, 30_000))));
const rows: [string, number][] = [
  ["three PDFs of 200,000", await sent("LONG Compare them", pdfs)],
  ["five notes of 30,000", await sent("LONG Compare them", notes)],
  ["one short note", await sent("LONG Is it right?", [await note(`# Short\n\n${prose(1500)}`)])],
];

/** Another conversation with 40 questions. What was decided is in the answer to number 37, and the word comes up early too. */
const other = crypto.randomUUID();
for (let at = 1; at <= 40; at++) {
  const question = `LONG ${at === 37 ? "We decide the boiler: the heat pump goes on the north wall." : at % 9 === 3 ? "Later we decide the boiler." : "Go on."} ${prose(2000)}`;
  if (at === 1) await p.project.branch({ id: other, questionId: "q1", question });
  else await p.project.ask(other, `q${at}`, question);
  await p.until("its end", () => p.view(other).exchanges.at(-1)?.number === at && p.view(other).exchanges.at(-1)?.closed);
}
await p.ask("Hello");
await p.ended();
const me = inside.conversations.get(p.id)!.engineId;
const look = async (what: object) => (await inside.look(me, what)).text;
let found = (await look({ search: "decide the boiler" }));
let steps = 1, used = found.length;
// The way its tools offer: the section of the hit that says so, or page by page from the start.
const section = /section (\d+).*north wall/.exec(found)?.[1];
for (let from = 0; !found.includes("north wall") || steps === 1; steps++) {
  found = await look(section ? { open: other, section: Number(section) } : { open: other, from });
  used += found.length;
  from = Number(/Go on with from: (\d+)/.exec(found)?.[1]);
}
rows.push([`the decision in question 37 of 40, ${steps} calls`, used]);
const { tools, sections } = wanderfulTools({ root: base } as never, () => {}) as unknown as { tools: { name: string; description: string; parameters: unknown }[]; sections: { render?: unknown }[] };
const list = tools.map(({ name, description, parameters }) => [name, description.length, JSON.stringify(parameters).length] as const);
const [preamble] = await Promise.all([(sections[0] as unknown as { render: () => string }).render()]);
rows.push(["the standing instructions", preamble.length]);
rows.push(["the list of tools: descriptions and schemas", list.reduce((sum, [, one, two]) => sum + one + two, 0)]);
for (const [what, length] of rows) console.log(`${String(length).padStart(8)}  ${what}`);
for (const [name, one, two] of list) console.log(`${String(one + two).padStart(8)}    ${name}`);
if (process.argv.includes("--raw")) console.log(sections);
await p.project.close();
rmSync(base, { recursive: true, force: true });
process.exit(0);
