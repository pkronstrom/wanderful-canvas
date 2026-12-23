import { isIP } from "node:net";
import { basename, isAbsolute } from "node:path";
import { UserError } from "../errors.ts";
import { runsAnything } from "../manifest.ts";
import { isPublic } from "../web.ts";

/** The forms of an answer that the client can read. Which one says when something is said depends on the server. */
const FORMATS = ["json", "verbose_json", "ndjson"] as const;
export type Preset = {
  kind: "transcribe";
  name: string;
  /** The form it speaks. Each has a small client here (`client.ts`). */
  api: "openai";
  url: string;
  model: string;
  format: (typeof FORMATS)[number];
  /** The program that is the server, and its words. Only for a server on this Mac. */
  start?: string[];
  /** When the server that we started is stopped: after a while without work, or not by us. */
  stop: "idle" | "never";
  /** What the user calls its key. Never the key itself. */
  key?: string;
  /** Where the user gets one. */
  keys?: string;
  /** In dollars, for an hour of sound. */
  price?: number;
  /** The largest file it takes, in megabytes. */
  most?: number;
};

/** Where the sound goes: it stays on this Mac, goes to a computer in the house, or leaves it. */
export type Where = "mac" | "home" | "outside";
export function whereOf(url: string): Where {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || /^127\.\d+\.\d+\.\d+$/.test(host)) return "mac";
  return host.endsWith(".local") || (isIP(host) && !isPublic(host)) ? "home" : "outside";
}

const FIELDS = new Set(["kind", "name", "api", "url", "model", "format", "start", "stop", "key", "keys", "price", "most"]);
const refuse = (problem: string): never => { throw new UserError(problem); };

/** Words that are shown to the user. Signs that cannot be seen could turn them around. */
function words(raw: Record<string, unknown>, field: string, most: number): string {
  const value = raw[field];
  if (typeof value !== "string" || !value.trim() || value.length > most || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value)) refuse(`“${field}” is missing, too long or has signs that cannot be shown.`);
  return (value as string).trim();
}
function oneOf<T extends string>(raw: Record<string, unknown>, field: string, all: readonly T[], usual?: T): T {
  if (raw[field] === undefined && usual) return usual;
  if (!all.includes(raw[field] as T)) refuse(`“${field}” is ${all.map((one) => `"${one}"`).join(" or ")}.`);
  return raw[field] as T;
}
function amount(raw: Record<string, unknown>, field: string, least: number, most: number): number | undefined {
  const value = raw[field];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !(value >= least && value <= most)) refuse(`“${field}” is a number from ${least} to ${most}.`);
  return value as number;
}

function addressOf(raw: Record<string, unknown>): string {
  const url = URL.parse(words(raw, "url", 300)) ?? refuse("“url” is no address.");
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) refuse("“url” starts with http:// or https://, and has no name, key or question in it.");
  // Nobody can say who answers without a certificate, or who listens on the way.
  if (url.protocol === "http:" && whereOf(url.href) === "outside") refuse("“url” starts with https://, unless it is on this Mac or in your own network.");
  return url.href.replace(/\/+$/, "");
}
function startOf(raw: Record<string, unknown>): string[] | undefined {
  const { start } = raw;
  if (start === undefined) return undefined;
  if (!Array.isArray(start) || !start.length || start.length > 40) refuse("“start” is a list: a program, and then its words.");
  const line = (start as unknown[]).map((one) => words({ start: one }, "start", 300));
  const program = line[0]!;
  if (!/^[A-Za-z0-9][\w.+-]*$/.test(program) && !(isAbsolute(program) && !program.split("/").includes(".."))) refuse("“start” begins with the name of a program, or with its whole path.");
  if (runsAnything(basename(program))) refuse(`${basename(program)} runs whatever it is given, so it cannot be a service. Name the program itself.`);
  return line;
}

/** Reads a preset. Anything it does not know is a mistake, so that a wrong letter does not pass in silence. */
export function readPreset(text: string): Preset {
  let raw: Record<string, unknown>;
  try {
    raw = Bun.TOML.parse(text) as Record<string, unknown>;
  } catch (error) {
    throw new UserError(`This is no proper TOML: ${error instanceof Error ? error.message.split("\n")[0]!.slice(0, 200) : "it could not be read"}`);
  }
  const odd = Object.keys(raw).find((one) => !FIELDS.has(one));
  if (odd !== undefined) refuse(`“${odd.slice(0, 40)}” is not known here. There are ${[...FIELDS].join(", ")}.`);
  const url = addressOf(raw);
  const where = whereOf(url);
  const start = startOf(raw);
  if (start && where !== "mac") refuse("Only a server on this Mac can have “start”.");
  if (raw.key !== undefined && !url.startsWith("https://")) refuse("A key is only sent over https.");
  if (raw.keys !== undefined && !/^https:\/\/[^\s/]+/.test(words(raw, "keys", 300))) refuse("“keys” starts with https://.");
  return {
    kind: oneOf(raw, "kind", ["transcribe"]), name: words(raw, "name", 40), api: oneOf(raw, "api", ["openai"]), url, model: words(raw, "model", 200),
    format: oneOf(raw, "format", FORMATS, "verbose_json"), stop: oneOf(raw, "stop", ["idle", "never"], "idle"), ...(start && { start }),
    ...(raw.key !== undefined && { key: words(raw, "key", 40) }), ...(raw.keys !== undefined && { keys: words(raw, "keys", 300) }),
    price: amount(raw, "price", 0, 1000), most: amount(raw, "most", 1, 1000),
  };
}

/** What stands in the field for an own one. */
export const SAMPLE = `kind   = "transcribe"
name   = "My server"
api    = "openai"                      # it has /audio/transcriptions and /models
url    = "http://127.0.0.1:9000/v1"
model  = "whisper-large-v3"
format = "verbose_json"                # or "json", "ndjson"
# start = ["my-server", "--port", "9000"]
# stop  = "idle"                       # or "never"

# For a service outside: https, and
# key   = "my-service"                 # only a name. The key is asked for here
# price = 0.10                         # dollars for an hour of sound
# most  = 25                           # megabytes for each file
`;
