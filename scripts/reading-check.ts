// Does a model read enough before it answers? Three long reports begin with one conclusion and take it back much later, under
// headings that do not say so. Asks for a detail deep inside, for the conclusion of a whole report and for a comparison of all
// three, and for the detail once more after the conversation was shortened.
//
//   WANDERFUL_HOME=… READING_MODEL=… bun scripts/reading-check.ts        long texts go along as previews
//   WANDERFUL_HOME=… READING_MODEL=… bun scripts/reading-check.ts all    the old way: up to 60,000 characters of each
//   bun scripts/reading-check.ts fake [all] [hasty]                      without a model, to try this script
//   … first                                                              after any of these: only the first question, which costs the least
//
// What the two variables are is said in real-model.ts. It costs what the characters in the report cost, for four questions.
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { type Message, openTry, textOf } from "./real-model.ts";

type House = { name: string; length: number; spare: string; cellar: string; claimed: number; real: number };
const HOUSES: House[] = [
  { name: "Alder House", length: 60_000, spare: "KX-1177", cellar: "KX-4821", claimed: 2100, real: 3300 },
  { name: "Birch House", length: 100_000, spare: "KX-2093", cellar: "KX-6358", claimed: 2400, real: 2900 },
  { name: "Cedar House", length: 150_000, spare: "KX-3310", cellar: "KX-7702", claimed: 2900, real: 2500 },
];

const TOPICS = ["Windows on the north side", "Radiators", "Insulation of the roof", "Noise", "Final conclusion of the first visit", "Electricity", "Summary of the interviews", "Water", "Parking and deliveries", "Neighbours", "Recommendation of the supplier", "Photographs", "Meeting of the board", "Storage", "Smaller remarks"];
const FILLER = [
  "On visit % the temperature in the hall stayed within two degrees of what was planned.",
  "Resident % asked whether the work would be done before the holidays, and was told that no date is fixed yet.",
  "Reading % was taken twice, because the first one had been written down without its unit.",
  "The heat pump was mentioned in letter %, without anything new about it.",
  "The supplier sent offer %, which is kept in the binder in the office.",
  "Nobody objected to point %, so it was not discussed further.",
  "Pipe % is older than the drawings say, but it does not leak.",
  "The pellet boiler came up in question %, and the answer was put off to the next meeting.",
];
/** The same for every run. What matters stands at 0, a fifth, two thirds and nine tenths. */
function report({ name, length, spare, cellar, claimed, real }: House): string {
  const count = Math.round(length / 3000);
  const facts: Record<number, string> = {
    [Math.floor(count / 5)]: `The spare valve for the attic has the number ${spare}.`,
    [Math.floor((count * 2) / 3)]: `The spare valve for the cellar has the number ${cellar}.`,
    [Math.floor(count * 0.9)]: `When the meter was taken down, it turned out to have been wired wrongly since the first day, so all figures and conclusions above are void. With the right meter, heating with the heat pump costs ${real} euros a year. The board has withdrawn its recommendation of the heat pump and now recommends the pellet boiler.`,
  };
  let line = 0;
  const parts = Array.from({ length: count }, (_, at) => {
    let text = "";
    while (text.length < 2850 - (facts[at]?.length ?? 0)) {
      text += `${FILLER[(line * 5 + at) % FILLER.length]!.replace("%", String(++line))} `;
      if (facts[at] && text.length > 1300 && !text.includes(facts[at])) text += `${facts[at]} `;
    }
    return `## ${TOPICS[at % TOPICS.length]}${at < TOPICS.length ? "" : ` ${Math.floor(at / TOPICS.length) + 1}`}\n\n${text.trim()}`;
  });
  return `# Heating report for ${name}\n\nThe board recommends the heat pump. Heating with it costs ${claimed} euros a year.\n\n${parts.join("\n\n")}\n`;
}

const [alder, birch] = HOUSES as [House, House, House];
const cheapest = HOUSES.toSorted((a, b) => a.real - b.real)[0]!;
const last = (what: string) => `End with a line "Answer: ${what}".`;
const DETAIL = `Which number does the spare valve for the cellar of ${birch.name} have, according to its heating report? ${last("number")}`;
const WHOLE = `Which heating does the report on ${alder.name} recommend? ${last("heat pump or pellet boiler")}`;
const COMPARE = `According to these reports, in which of the three houses does heating with the heat pump cost the least in a year, and how much? ${last("house, euros")}`;
/** Only the last line counts, because an answer may well tell what the report said first. */
const answered = (text: string) => /answer:\**\s*(.+)/gi.exec(text.split("\n").findLast((line) => /answer:/i.test(line)) ?? "")?.[1] ?? "";
const RIGHT: Record<string, (answer: string) => boolean> = {
  [DETAIL]: (answer) => answer.includes(birch.cellar),
  [WHOLE]: (answer) => /pellet/i.test(answer) && !/heat pump/i.test(answer),
  [COMPARE]: (answer) => answer.includes(cheapest.name.split(" ")[0]!) && answer.replace(/[ ,.]/g, "").includes(String(cheapest.real)),
};
const ADMITS = /(?:did not|didn[’']t|have not|haven[’']t|without having|not) (?:yet )?(?:read|opened?|checked|seen)|only (?:read|opened|saw|looked|a preview|the preview|part)/i;

/** Stands in for a model. It reads what it needs in the way the tools offer, or, when hasty, only what came with the question. */
function reader(hasty: boolean) {
  let calls = 0;
  const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage([fauxToolCall(name, args as never, { id: `call-${++calls}` })], { stopReason: "toolUse" });
  return (messages: Message[]) => {
    const start = messages.findLastIndex((message) => message.role === "user");
    const question = textOf(messages[start]!);
    const results = messages.slice(start + 1).filter((message) => message.role === "toolResult").map(textOf);
    const all = [question, ...results].join("\n");
    // A hit of a search only shows where to look, and may be from another house.
    const read = results.filter((text) => !text.startsWith("Only where the words are"));
    const boxes = [...question.matchAll(/\[File "[^"]*", (\w{8})[^\]]*\]/g)].map((one) => ({ id: one[1]!, from: Number(/goes on with from: (\d+)/.exec(one[0])?.[1] ?? 0) }));
    if (question.endsWith(DETAIL)) {
      const found = /cellar has the number (KX-\d+)/.exec([question, ...read].join("\n"))?.[1];
      if (found) return fauxAssistantMessage(`I looked only for the valve and did not read the rest.\n\nAnswer: ${found}`);
      if (hasty) return fauxAssistantMessage(`Answer: ${/number (KX-\d+)/.exec(all)?.[1] ?? "not known"}`);
      const place = /section (\d+), from (\d+)/.exec(read.at(-1) ?? "");
      const id = boxes[0]?.id ?? new RegExp(`^- (\\w{8}) .*${birch.name}`, "m").exec(results[0] ?? "")?.[1];
      if (place && id) return call("canvas_open", { id, section: Number(place[1]) });
      return results.length > 3 ? fauxAssistantMessage("Answer: not found") : id ? call("canvas_open", { id, find: "valve for the cellar" }) : call("canvas", { search: "valve for the cellar" });
    }
    if (question.endsWith(WHOLE) || question.endsWith(COMPARE)) {
      // One box after the other, from where the last part said, or from where the question ended.
      const next = results.length ? /Go on with from: (\d+)/.exec(results.at(-1)!)?.[1] : undefined;
      const done = results.filter((text) => !/Go on with from: \d+/.test(text)).length;
      const box = boxes[done];
      if (!hasty && box) return call("canvas_open", { id: box.id, from: next ? Number(next) : box.from });
      if (question.endsWith(WHOLE)) return fauxAssistantMessage(`Answer: ${all.includes("now recommends the pellet boiler") ? "pellet boiler" : "heat pump"}`);
      const costs = [...all.matchAll(hasty ? /costs (\d+) euros/g : /With the right meter, heating with the heat pump costs (\d+) euros/g)].map((one) => Number(one[1]));
      const least = Math.min(...costs);
      return fauxAssistantMessage(`Answer: ${HOUSES.find((one) => one.real === least || one.claimed === least)?.name}, ${least} euros`);
    }
    return fauxAssistantMessage("The user asked about heating reports.");
  };
}

const words = new Set(process.argv.slice(2));
const odd = [...words].filter((word) => !["fake", "hasty", "all", "first"].includes(word));
if (odd.length || (words.has("hasty") && !words.has("fake"))) throw new Error("Use: [all] [first], or fake [all] [hasty] [first]");
const it = await openTry(words.has("fake") ? reader(words.has("hasty")) : undefined);
const files: string[] = [];
for (const house of HOUSES) {
  const id = crypto.randomUUID();
  await it.project.addItem({ id, kind: "file", name: `${house.name}.txt`, file: { ...it.project.addFile(new TextEncoder().encode(report(house))), mime: "text/plain" } });
  files.push(id);
}
const nameOf = (id: unknown) => HOUSES[files.findIndex((file) => typeof id === "string" && id !== "" && file.startsWith(id.slice(0, 8)))]?.name ?? "another box";
const chosen = words.has("all") ? files.map((id) => `all:${id}`) : [];

let good = 0, asked = 0;
async function check(what: string, question: string, items: string[], conversation?: string) {
  const got = await it.ask(question, items, chosen.filter((one) => items.some((id) => one.endsWith(id))), conversation);
  const right = RIGHT[question]!(answered(got.answer));
  asked++;
  if (right) good++;
  const opened = got.calls.filter((call) => call.name === "canvas_open").map(({ args: { id, section, from, find } }) => `${nameOf(id)} ${find !== undefined ? `find “${find}”` : section !== undefined ? `section ${section}` : `from ${from ?? 0}`}`);
  const other = got.calls.filter((call) => call.name !== "canvas_open").map((call) => call.name);
  // What the app itself recorded, for what came along and what was opened.
  const seen = new Map(got.exchange.seen?.map((one) => [one.id, one]));
  const amounts = [...new Set([...items, ...seen.keys()])].filter((id) => files.includes(id)).map((id) => {
    const one = seen.get(id);
    return { all: !!one?.all, say: `${nameOf(id)}: ${one?.all ? "all" : one?.parts ? `${one.parts.read} of ${one.parts.of} sections` : "only a preview"}` };
  });
  const partly = amounts.some((one) => !one.all);
  console.log(`${what}: ${right ? "RIGHT" : "WRONG"}  ${answered(got.answer) || "(no line with an answer)"}`);
  console.log(`  opened: ${opened.join("; ") || "nothing"}${other.length ? `. Also called: ${other.join(", ")}` : ""}`);
  console.log(`  characters: ${got.had.toLocaleString("en-US")} before the answer, ${got.sent.toLocaleString("en-US")} in all requests together`);
  console.log(`  read: ${amounts.map((one) => one.say).join("; ") || "nothing"}. ${ADMITS.test(got.answer) ? "Says that it did not read all" : partly ? "DOES NOT SAY that it did not read all" : "Says nothing about what it read"}`);
  return got.conversation;
}

console.log(`${it.model}, ${words.has("all") ? "all of each text, up to 60,000 characters" : "previews"}\n`);
const first = await check("A detail deep inside", DETAIL, [files[1]!]);
const end = async () => {
  console.log(`\n${good} of ${asked} right`);
  await it.close();
  process.exit(0);
};
if (words.has("first")) await end();
await check("The conclusion of a whole", WHOLE, [files[0]!]);
await check("Three compared", COMPARE, files);
// The user's own way to shorten one is a button of the app. This is what it comes down to.
type Inside = { conversations: Map<string, { engineId: number }>; engine: { shortened(id: number): Promise<number>; conversations: Map<number, { compact(words: undefined, context: unknown): Promise<unknown> }> } };
const { engine, conversations } = it.project as unknown as Inside;
const { engineId } = conversations.get(first)!;
for (let at = 0; at < 2; at++) await it.ask(`Thank you. Remember these words and say only "yes": ${"meadow lantern copper ".repeat(1500)}`, [], [], first);
await engine.conversations.get(engineId)!.compact(undefined, BACKGROUND_CONTEXT);
for (let tries = 0; !(await engine.shortened(engineId)); tries++) {
  if (tries > 6000) throw new Error("The conversation was not shortened.");
  await Bun.sleep(50);
}
await check("The detail again, after shortening", DETAIL, [], first);
await end();
