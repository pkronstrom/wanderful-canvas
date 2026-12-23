import { accessSync, constants, realpathSync } from "node:fs";
import { isIP } from "node:net";
import { basename, isAbsolute } from "node:path";
import { UserError } from "../errors.ts";
import { runsAnything } from "../manifest.ts";
import { findProgram } from "../programs.ts";
import { isPublic } from "../web.ts";

/** The forms of an answer that the client can read. Which one says when something is said depends on the server. */
const FORMATS = ["json", "verbose_json", "ndjson"] as const;
const DOES = ["chat", "summaries", "sound"] as const;
/**
 * `id`: what the server calls it. `word`: what {model} becomes in the line that starts it, when that is another name. `does`: a chat model
 * can also write summaries and judge commands. One for "summaries" does only that, and the same server offers it beside each of the others.
 * `context`: in tokens. `thinks`: it can think before it answers, switched by `enable_thinking` for its chat template. For sound: the
 * `format` of the answer, the `price` in dollars for an hour, and the `most` megabytes of a file.
 */
export type ProviderModel = { id: string; word?: string; name: string; does: (typeof DOES)[number]; context?: number; thinks?: true; format: (typeof FORMATS)[number]; price?: number; most?: number };
/**
 * An address that speaks like OpenAI. `start`: the program that is the server, and its words, only on this computer. {model} in them is the
 * model that is needed. `stop`: when one that we started is stopped, after a while without work or not by us. `key`: what the user calls its
 * key. Never the key itself.
 */
export type ProviderServer = { url: string; start?: string[]; stop: "idle" | "never"; key?: string; models: ProviderModel[] };
/** What a provider.toml says. It is data, and nothing in it is ever run but the lines that the user allowed. `keys`: where the user gets a key. */
export type Provider = { name: string; keys?: string; servers: ProviderServer[] };
/** One model that turns sound into text, with all that is needed to ask it. `title`: its own name. */
export type Listener = Pick<ProviderServer, "url" | "stop" | "key"> & Pick<ProviderModel, "format" | "price" | "most"> & { name: string; title: string; model: string; start?: string[]; keys?: string };

/** Where the sound goes: it stays on this Mac, goes to a computer in the house, or leaves it. */
export type Where = "mac" | "home" | "outside";
export function whereOf(url: string): Where {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || /^127\.\d+\.\d+\.\d+$/.test(host)) return "mac";
  return host.endsWith(".local") || (isIP(host) && !isPublic(host)) ? "home" : "outside";
}

const FIELDS = {
  provider: ["name", "keys", "server"],
  server: ["url", "api", "start", "stop", "key", "model"],
  model: ["id", "word", "name", "does", "context", "thinks", "format", "price", "most"],
  /** The first form, with one model for sound. Own files that have it go on working. */
  first: ["kind", "name", "api", "url", "model", "format", "start", "stop", "key", "keys", "price", "most"],
};
type Raw = Record<string, unknown>;
const refuse = (problem: string): never => { throw new UserError(problem); };

/** Words that are shown to the user. Signs that cannot be seen could turn them around. */
function words(raw: Raw, field: string, most: number): string {
  const value = raw[field];
  if (typeof value !== "string" || !value.trim() || value.length > most || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value)) refuse(`“${field}” is missing, too long or has signs that cannot be shown.`);
  return (value as string).trim();
}
function oneOf<T extends string>(raw: Raw, field: string, all: readonly T[], usual?: T): T {
  if (raw[field] === undefined && usual) return usual;
  if (!all.includes(raw[field] as T)) refuse(`“${field}” is ${all.map((one) => `"${one}"`).join(" or ")}.`);
  return raw[field] as T;
}
function amount(raw: Raw, field: string, least: number, most: number): number | undefined {
  const value = raw[field];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !(value >= least && value <= most)) refuse(`“${field}” is a number from ${least} to ${most}.`);
  return value as number;
}

function addressOf(raw: Raw): string {
  const url = URL.parse(words(raw, "url", 300)) ?? refuse("“url” is no address.");
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) refuse("“url” starts with http:// or https://, and has no name, key or question in it.");
  // Nobody can say who answers without a certificate, or who listens on the way.
  if (url.protocol === "http:" && whereOf(url.href) === "outside") refuse("“url” starts with https://, unless it is on this Mac or in your own network.");
  return url.href.replace(/\/+$/, "");
}
function startOf(raw: Raw): string[] | undefined {
  const { start } = raw;
  if (start === undefined) return undefined;
  if (!Array.isArray(start) || !start.length || start.length > 40) refuse("“start” is a list: a program, and then its words.");
  const line = (start as unknown[]).map((one) => words({ start: one }, "start", 300));
  const program = line[0]!;
  if (!/^[A-Za-z0-9][\w.+-]*$/.test(program) && !(isAbsolute(program) && !program.split("/").includes(".."))) refuse("“start” begins with the name of a program, or with its whole path.");
  if (runsAnything(basename(program))) refuse(`${basename(program)} runs whatever it is given, so it cannot be a server. Name the program itself.`);
  return line;
}

/** Anything that is not known is a mistake, so that a wrong letter does not pass in silence. */
function onlyKnown(raw: Raw, fields: string[]): void {
  const odd = Object.keys(raw).find((one) => !fields.includes(one));
  if (odd !== undefined) refuse(`“${odd.slice(0, 40)}” is not known here. There are ${fields.join(", ")}.`);
}
function listOf(raw: Raw, field: string, most: number): Raw[] {
  const list = raw[field];
  if (!Array.isArray(list) || !list.length || list.length > most || !list.every((one) => typeof one === "object" && one !== null && !Array.isArray(one))) refuse(`“${field}” is missing, or there are too many.`);
  return list as Raw[];
}
export const wordOf = ({ id, word = id }: ProviderModel) => word;
/** The words that start one model. */
export const lineFor = (start: string[], model: ProviderModel) => start.map((one) => one.replaceAll("{model}", wordOf(model)));

function modelOf(raw: Raw): ProviderModel {
  onlyKnown(raw, FIELDS.model);
  const does = oneOf(raw, "does", DOES);
  const { context } = raw;
  if (does !== "sound" && (!Number.isInteger(context) || (context as number) < 1000 || (context as number) > 100_000_000)) refuse("“context” says how many tokens the model can read at once.");
  if (raw.thinks !== undefined && typeof raw.thinks !== "boolean") refuse("“thinks” is true or false.");
  return {
    id: words(raw, "id", 200), ...(raw.word !== undefined && { word: words(raw, "word", 200) }), name: words(raw, "name", 60), does,
    ...(does !== "sound" && { context: context as number }), ...(raw.thinks === true && { thinks: true as const }),
    format: oneOf(raw, "format", FORMATS, "verbose_json"), price: amount(raw, "price", 0, 1000), most: amount(raw, "most", 1, 1000),
  };
}
function serverOf(raw: Raw): ProviderServer {
  onlyKnown(raw, FIELDS.server);
  oneOf(raw, "api", ["openai"], "openai");
  const url = addressOf(raw);
  const here = whereOf(url) === "mac";
  const start = startOf(raw);
  const models = listOf(raw, "model", 40).map(modelOf);
  if (start && !here) refuse("Only a server on this Mac can have “start”.");
  if (raw.key !== undefined && !url.startsWith("https://")) refuse("A key is only sent over https.");
  if (models.some(({ does }) => does !== "sound") && !(start && here && new URL(url).port)) refuse("Models for chats and summaries need a server on this Mac, with a port and “start”.");
  const own = models.filter(({ does }) => does !== "summaries");
  if (start) {
    // The program itself is always the same.
    if (/[{}]/.test(start[0]! + start.slice(1).join(" ").replaceAll("{model}", ""))) refuse("Only {model} can be open in the words of “start”.");
    const open = start.some((one) => one.includes("{model}"));
    if (own.length > 1 && !open) refuse("“start” does not say which model is wanted. Put {model} in it.");
    // It becomes one word for a program: neither a path nor an option.
    const odd = open && own.find((one) => !/^[A-Za-z0-9][\w.-]{0,199}$/.test(wordOf(one)));
    if (odd) refuse(`The model ${odd.name} needs a “word” of letters, digits, “_”, “.” and “-”, for the program that starts it.`);
  }
  if (models.some(({ does }) => does === "summaries") && !own.some(({ does }) => does === "chat")) refuse("A model for summaries stands beside one for chats. There is none.");
  return { url, ...(start && { start }), stop: oneOf(raw, "stop", ["idle", "never"], "idle"), ...(raw.key !== undefined && { key: words(raw, "key", 40) }), models };
}
export function checkProvider(raw: Raw): Provider {
  onlyKnown(raw, FIELDS.provider);
  if (raw.keys !== undefined && !/^https:\/\/[^\s/]+/.test(words(raw, "keys", 300))) refuse("“keys” starts with https://.");
  const made = { name: words(raw, "name", 60), ...(raw.keys !== undefined && { keys: words(raw, "keys", 300) }), servers: listOf(raw, "server", 10).map(serverOf) };
  const all = made.servers.flatMap(({ models }) => models);
  for (const key of [(one: ProviderModel) => one.id, wordOf]) if (new Set(all.map(key)).size < all.length) refuse("The same model stands here twice.");
  return made;
}
/** Reads a provider.toml. */
export function readProvider(text: string): Provider {
  let raw: Raw;
  try {
    raw = Bun.TOML.parse(text) as Raw;
  } catch (error) {
    throw new UserError(`This is no proper TOML: ${error instanceof Error ? error.message.split("\n")[0]!.slice(0, 200) : "it could not be read"}`);
  }
  if (raw.kind === undefined) return checkProvider(raw);
  onlyKnown(raw, FIELDS.first);
  oneOf(raw, "kind", ["transcribe"]);
  const { name, keys, url, api, start, stop, key, model, format, price, most } = raw;
  const known = (all: Raw) => Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined));
  return checkProvider(known({ name, keys, server: [known({ url, api, start, stop, key, model: [known({ id: words(raw, "model", 200), name: String(model).slice(-60), does: "sound", format, price, most })] })] }));
}
/** Its models that turn sound into text, by their word. */
export const listenersOf = ({ name, keys, servers }: Provider): [string, Listener][] => servers.flatMap(({ url, start, stop, key, models }) => models.filter(({ does }) => does === "sound").map((one): [string, Listener] =>
  [wordOf(one), { name, title: one.name, model: one.id, url, stop, format: one.format, ...(start && { start: lineFor(start, one) }), key, keys, price: one.price, most: one.most }]));

/** Where the program of a line is. Its name can be a whole path in a file of the user's own. */
export function placeOf(start?: string[]): string | undefined {
  const program = start?.[0];
  if (!program || !isAbsolute(program)) return program && findProgram(program);
  try {
    accessSync(program, constants.X_OK);
    // Its name could only lead to one that runs whatever it is given.
    return runsAnything(basename(realpathSync(program))) ? undefined : program;
  } catch {
    return undefined;
  }
}
/** Everything that a yes is for. With another address, key, program, place or word, the user is asked again. */
export const asksOf = ({ url, key, start }: Pick<Listener, "url" | "key" | "start">, place = placeOf(start)) => JSON.stringify([url, key ?? "", place ?? "", ...(start ?? [])]);

/** What stands in the field for an own one. */
export const SAMPLE = `name = "My server"

[[server]]
url   = "http://127.0.0.1:9000/v1"    # it has /audio/transcriptions and /models
# start = ["my-server", "--port", "9000"]
# stop  = "idle"                      # or "never"

[[server.model]]
id     = "whisper-large-v3"
name   = "Whisper"
does   = "sound"
format = "verbose_json"               # or "json", "ndjson"

# For a service outside: https, and
# key   = "my-service"                # under url. Only a name: the key is asked for here
# price = 0.10                        # dollars for an hour of sound
# most  = 25                          # megabytes for each file
`;
