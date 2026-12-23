import { UserError } from "../errors.ts";
import type { Listener } from "./provider.ts";

/** Something that is said. `at`: seconds from the start of the file, when the service says so. */
export type Piece = { at?: number; text: string };
/** Something that may work a moment later. `wait`: seconds, when the service says so. `unsure`: it may have done the work, and cost something. */
export class Busy extends UserError {
  constructor(problem: string, readonly wait?: number, readonly unsure = false) {
    super(problem);
  }
}

const MAX_ANSWER = 30_000_000;
const LISTENS = 15 * 60_000;
type Server = Pick<Listener, "name" | "url" | "model" | "format">;
type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The words of an answer. Some servers send one object and some a line for each step; pieces are called `segments` or `sentences`. */
export function readAnswer(body: string): Piece[] | undefined {
  const whole = parsed(body);
  const all = (whole === undefined ? body.split("\n").map(parsed) : [whole]).filter(isObject);
  // Lines before the last one can be only a beginning of it.
  for (const one of all.toReversed()) {
    const list = [one.segments, one.sentences].find(Array.isArray) as unknown[] | undefined;
    const pieces = (list ?? []).filter(isObject).flatMap(({ start, text }): Piece[] => (typeof text === "string" && text.trim() ? [{ text: text.trim(), ...(typeof start === "number" && Number.isFinite(start) && start >= 0 && { at: start }) }] : []));
    if (pieces.length) return pieces;
  }
  const texts = all.flatMap(({ text }) => (typeof text === "string" ? [text] : []));
  if (!texts.length) return undefined;
  const text = texts.join("").trim();
  // Nothing was said in this part.
  return text ? [{ text }] : [];
}

/** Reads no more than what is sensible, whatever the other side sends. */
async function bodyOf(response: Response, most: number): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > most) throw new UserError("The service sent too much.");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}
const headers = (key?: string): Record<string, string> => ({ "user-agent": "Wanderful", ...(key && { authorization: `Bearer ${key}` }) });

/** The models that a server says it has. Nothing when nobody answers in this form. */
export async function modelsAt({ url }: Pick<Listener, "url">, key?: string, time = 3000): Promise<string[] | undefined> {
  try {
    const response = await fetch(`${url}/models`, { headers: headers(key), redirect: "error", signal: AbortSignal.timeout(time) });
    const said = response.ok ? parsed(await bodyOf(response, 2_000_000)) : undefined;
    return isObject(said) && Array.isArray(said.data) ? said.data.filter(isObject).flatMap(({ id }) => (typeof id === "string" ? [id] : [])) : undefined;
  } catch {
    return undefined;
  }
}

/** What went wrong, in words for the user. The service's own words can hold the key, so that is taken out. */
async function problemOf(response: Response, { name, model }: Server, key?: string): Promise<UserError> {
  const { status } = response;
  if (status === 401 || status === 403) return new UserError(`${name} does not accept the key. See Settings, Providers.`);
  const after = Number(response.headers.get("retry-after"));
  if (status === 429 || status >= 500) return new Busy(status === 429 ? `${name} says that it is too much at once, or that the account has nothing left (429).` : `${name} did not work (${status}).`, after > 0 ? after : undefined);
  const said = parsed(await bodyOf(response, 100_000).catch(() => ""));
  const words = isObject(said) ? (isObject(said.error) ? said.error.message : (said.error ?? said.detail)) : undefined;
  const why = typeof words === "string" ? words.replaceAll(key || "\0", "…").replace(/\s+/g, " ").slice(0, 200) : "";
  return new UserError(status === 413 ? `${name} says that the file is too large.` : `${name} did not take the sound for the model ${model} (${status}).${why && ` ${why}`}`);
}

/** Sends one file with sound, and gives what is said in it. Never follows to another address, because the sound and the key would go along. */
export async function listen(server: Server, file: string, key: string | undefined, over: AbortSignal): Promise<Piece[]> {
  const form = new FormData();
  form.append("file", new File([await Bun.file(file).arrayBuffer()], "sound.mp3", { type: "audio/mpeg" }));
  form.append("model", server.model);
  form.append("response_format", server.format);
  let response: Response;
  let body: string;
  try {
    // Bun would give up by itself after five minutes, and a first answer can wait for the model to be loaded.
    response = await fetch(`${server.url}/audio/transcriptions`, { method: "POST", body: form, headers: headers(key), redirect: "error", signal: AbortSignal.any([over, AbortSignal.timeout(LISTENS)]), timeout: false } as RequestInit);
    if (!response.ok) throw await problemOf(response, server, key);
    body = await bodyOf(response, MAX_ANSWER);
  } catch (error) {
    if (error instanceof UserError || over.aborted) throw error;
    throw new Busy(`${server.name} did not answer.`, undefined, true);
  }
  const pieces = readAnswer(body);
  if (!pieces) throw new UserError(`${server.name} answered something that is not the text of a sound.`);
  return pieces;
}
