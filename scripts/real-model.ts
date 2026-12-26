// What scripts share that try a real model: whose sign-in, a project of its own that is thrown away, and a record of
// everything the model is sent and calls. It also runs with older versions of the app, so that they can be compared.
//
//   WANDERFUL_HOME   a data folder with a sign-in, made for this: WANDERFUL_HOME=… bun src/main.ts, then sign in and stop it.
//                    Only its sign-in is used. Renewing it is all that is written there.
//   READING_MODEL    provider/model, such as openai/… or anthropic/…, or plugin:<id>/<model> for one that a plugin of that
//                    folder runs on this computer, which needs no sign-in. The plugin has to be on and allowed there.
//                    Start its server yourself first when you try several tasks, or each starts and stops its own.
//   READING_THINKING off, low, medium or high; without it as the app has it
//
// With the argument "fake" neither is needed.
import { existsSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { ModelAccess, type Models } from "../src/engine/models.ts";
import { Plugins } from "../src/plugins.ts";
import { Project } from "../src/runs.ts";
import { isServed, ModelServers } from "../src/services/model-servers.ts";
import type { Exchange, LiveEvent, ModelRef } from "../src/shared.ts";
import { folders } from "../test/helpers.ts"; // the web, the Trash and the user's own folders are out of reach from here on

export type Message = { role: string; content: string | { type: string; text?: string; id?: string; name?: string; arguments?: Record<string, unknown> }[]; sections?: unknown; toolsAdded?: unknown };
export type Call = { id: string; name: string; args: Record<string, unknown> };
export const textOf = ({ content }: Message) => (typeof content === "string" ? content : content.map((block) => block.text ?? (block.type === "toolCall" ? JSON.stringify(block.arguments) : "")).join("\n"));
/** With the standing instructions and the list of tools, which stand beside the words of the first message. */
const lengthOf = (messages: readonly Message[]) => messages.reduce((sum, message) => sum + textOf(message).length + (message.role === "system" ? JSON.stringify([message.sections, message.toolsAdded]).length : 0), 0);

export type ToolPart = Extract<Exchange["parts"][number], { type: "tool" }>;
type Reply = Parameters<ReturnType<typeof fauxProvider>["setResponses"]>[0][number];

export async function modelsOf(fake: ((messages: Message[]) => Reply) | undefined): Promise<{ models: Models; model: ModelRef; served?: ModelServers }> {
  if (fake) {
    const faux = fauxProvider({ tokensPerSecond: 5e7, models: [{ id: "faux-1", contextWindow: 1_000_000 }] });
    faux.setResponses(Array(2000).fill((context: { messages: Message[] }) => fake(context.messages)));
    const models = createModels();
    models.setProvider(faux.provider);
    return { models, model: { provider: "faux", modelId: "faux-1" } };
  }
  const { WANDERFUL_HOME: home, READING_MODEL: wanted = "", READING_THINKING: thinking } = process.env;
  if (!home || !(isServed(wanted) || existsSync(join(home, "auth.json")))) throw new Error("Set WANDERFUL_HOME to a data folder that has a sign-in.");
  const usual = join(homedir(), ".wanderful");
  if (existsSync(usual) && realpathSync(home) === realpathSync(usual)) throw new Error("Give WANDERFUL_HOME a folder made for this, not the one Wanderful uses.");
  const at = wanted.indexOf("/");
  const model = { provider: wanted.slice(0, at), modelId: wanted.slice(at + 1), ...(thinking && { thinking: thinking as ModelRef["thinking"] }) };
  const access = await ModelAccess.open(home, { setting: async () => undefined, set: async () => {} });
  const { models } = access;
  // Made here, while the data folder is still the given one.
  const offers = new Plugins().served();
  const served = new ModelServers(() => offers);
  access.useServed(offers, (one, signal) => served.take(one, signal));
  if (at < 1 || !models.getModel(model.provider, model.modelId)) throw new Error("Set READING_MODEL to a model of that sign-in, as provider/model.");
  return { models, model, served };
}

/** `fake`: what stands in for the model. `web`: what a search of the web gives, perhaps by the question. `hears`: what makes text of sound. */
export async function openTry(fake?: (messages: Message[]) => Reply, web?: string | ((question: string) => string), hears?: Parameters<typeof Project.open>[7]) {
  const real = await modelsOf(fake);
  /** Every request to the model, oldest first. */
  const requests: Message[][] = [];
  const models = new Proxy(real.models, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        if (key === "streamSimple") requests.push([...(args[1] as { messages: Message[] }).messages]);
        return value.apply(target, args);
      };
    },
  });
  if (web !== undefined) Project.web = { through: async () => "own", search: async (_, question) => (typeof web === "string" ? web : web(question)) };
  const { base, root } = folders();
  const problems: string[] = [];
  const project = await Project.open({ id: "p", name: "project", path: root, openedAt: 0, place: "contained" }, join(base, "home/projects/p"), models, (message) => problems.push(message), undefined, undefined, undefined, hears, real.served?.answers);
  await project.conversation(real.model);
  const exchanges = new Map<string, Exchange>();
  project.watch({
    send: (event: LiveEvent) => {
      if (event.type === "snapshot") for (const one of event.exchanges) exchanges.set(one.id, one);
      if (event.type === "exchange") exchanges.set(event.exchange.id, structuredClone(event.exchange));
    },
    end: () => {},
  });

  /** Asks and waits for the end. A question to the user gets “You decide”. Whatever needs the user's yes is refused, so nothing outside the thrown-away folder is touched. `yes`: which of these get it, by what is asked and by which call. */
  const ask = async (question: string, items: string[] = [], chosen: string[] = [], conversation?: string, yes: (asks: string, part: ToolPart) => boolean = () => false) => {
    const start = requests.length;
    const earlier = new Set(requests.flat().flatMap(callsOf).map((call) => call.id));
    const id = crypto.randomUUID();
    const of = conversation ?? crypto.randomUUID();
    if (conversation) await project.ask(of, id, question, items, chosen);
    else await project.branch({ id: of, questionId: id, question, items, named: chosen, model: real.model });
    const refused = new Set<string>(), allowed = new Set<string>(), answered = new Set<string>();
    for (const late = Date.now() + 15 * 60_000; !exchanges.get(id)?.closed; await Bun.sleep(50)) {
      if (Date.now() > late) throw new Error(`No answer in time to: ${question}`);
      for (const part of exchanges.get(id)?.parts ?? [])
        if (part.type === "tool" && part.ask && !refused.has(part.ask.key) && !allowed.has(part.ask.key)) {
          const may = yes(part.ask.reason ?? "", part);
          (may ? allowed : refused).add(part.ask.key);
          await project.decide(of, part.ask.action, part.ask.key, may, false).catch(() => {}); // it may have ended by itself
        } else if (part.type === "tool" && part.question?.key && !answered.has(part.question.key)) {
          answered.add(part.question.key);
          await project.answerAgent(of, part.question.action!, part.question.key, { chosen: [], words: "", skip: true }).catch(() => {});
        }
    }
    const exchange = exchanges.get(id)!;
    if (exchange.state === "failed") throw new Error(`The model failed: ${JSON.stringify(exchange).slice(0, 600)}\n${problems.join("\n")}`);
    // Also those in which the engine had the conversation summed up, because it became too long: they cost as much.
    const own = requests.slice(start);
    const calls = [...new Map(own.flat().flatMap(callsOf).filter((call) => !earlier.has(call.id)).map((call) => [call.id, call])).values()];
    return {
      conversation: of, exchange, calls, refused: refused.size, asked: answered.size,
      answer: exchange.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n"),
      /** What it had before it for the answer, instructions and tools included, and what was sent in all requests together, in characters. */
      had: lengthOf(own.at(-1) ?? []), sent: own.reduce((sum, messages) => sum + lengthOf(messages), 0),
    };
  };
  const close = async () => {
    await project.close();
    await real.served?.close();
    rmSync(base, { recursive: true, force: true });
  };
  return { project, root, ask, close, model: `${real.model.provider}/${real.model.modelId}` };
}

const callsOf = ({ content }: Message): Call[] => (typeof content === "string" ? [] : content.flatMap((block) => (block.type === "toolCall" ? [{ id: block.id!, name: block.name!, args: block.arguments ?? {} }] : [])));
