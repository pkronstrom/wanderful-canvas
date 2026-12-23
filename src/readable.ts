import type { CheckedCard } from "./cards.ts";
import { UserError } from "./errors.ts";
import { textOf } from "./items.ts";
import { isPdf, limited, oneLine, type Readable, readApart } from "./parse.ts";
import type { SoundOffer } from "./shared.ts";
import { videoOf } from "./video.ts";
import { type Find, fromWeb, type Get } from "./web.ts";

/** `reader`: the plugin for an address, when there is one. */
export type Tools = { get?: Get; names?: Find; reader?: (address: string) => { name: string; read(): Promise<LinkFound | undefined> } | undefined };
/** `text`: empty when only the title is known. `problem`: why the plugin for it gave nothing. */
export type LinkFound = Readable & { problem?: string; /** From a plugin, with the picture itself. */ card?: Omit<CheckedCard, "picture"> & { picture?: Uint8Array }; /** Where its sound is, for when the user wants the text of that. */ sound?: SoundOffer };

/** Gets the text behind an address: from a plugin when there is one for it, and otherwise, or when that fails, by itself. */
export async function readLink(address: string, tools: Tools = {}): Promise<LinkFound> {
  const plugin = tools.reader?.(address);
  if (!plugin) return readPlain(address, tools);
  let problem: string | undefined;
  try {
    const found = await plugin.read();
    if (found) return { ...limited(found), ...(found.card && { card: found.card }), ...(found.sound && { sound: found.sound }) };
  } catch (error) {
    if (!(error instanceof UserError)) console.error("plugin", error);
    problem = `${plugin.name}: ${error instanceof UserError ? error.message : "It did not work."}`;
  }
  try {
    return { ...(await readPlain(address, tools)), problem };
  } catch (error) {
    if (problem === undefined) throw error;
    return { title: "", text: "", problem };
  }
}

async function readPlain(address: string, tools: Tools): Promise<LinkFound> {
  const video = videoOf(address);
  if (video) return { title: await videoTitle(video.id, tools), text: "" };
  const url = new URL(address);
  // Most sites have both. Without a certificate it is not certain who answers.
  if (url.protocol === "http:") url.protocol = "https:";
  const got = await fromWeb(url.href, { what: "page", max: 30_000_000, accept: "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5" }, tools.get, tools.names);
  if (isPdf(got.bytes)) return readApart({ kind: "pdf", name: nameIn(got.url) }, got.bytes);
  const charset = /charset="?([\w-]+)/.exec(got.type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(got.bytes.slice(0, 2048)))?.[1];
  let words: string;
  try {
    words = new TextDecoder(charset ?? "utf-8").decode(got.bytes);
  } catch {
    words = new TextDecoder().decode(got.bytes);
  }
  if (/html/.test(got.type) || (!got.type && /^\s*<(!doctype html|html)/i.test(words))) return readApart({ kind: "page", address: got.url.href }, new TextEncoder().encode(words));
  if (/^(text\/|application\/(json|xml))/.test(got.type) && textOf(got.bytes) !== undefined) return limited({ title: nameIn(got.url), text: words });
  throw new UserError(`There is no text at this address, but ${got.type.split(";")[0] || "a file of an unknown kind"}.`);
}

const nameIn = (url: URL) => {
  const last = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
  try {
    return decodeURIComponent(last) || url.hostname;
  } catch {
    return last;
  }
};

/** A video is shown as it is. What is said in it is the work of a plugin, and only its name comes from here. */
async function videoTitle(id: string, { get, names }: Tools): Promise<string> {
  const about = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
  const { bytes } = await fromWeb(about, { what: "title", max: 100_000, accept: "application/json" }, get, names);
  try {
    const { title } = JSON.parse(new TextDecoder().decode(bytes)) as { title?: unknown };
    return typeof title === "string" ? oneLine(title) : "";
  } catch {
    return "";
  }
}
