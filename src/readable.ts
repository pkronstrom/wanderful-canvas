import type { CheckedCard } from "./cards.ts";
import { UserError } from "./errors.ts";
import { textOf } from "./items.ts";
import { isIn } from "./page-data.ts";
import { isPdf, limited, oneLine, type Page, plain, type Readable, readApart } from "./parse.ts";
import { webPicture } from "./pictures.ts";
import type { PageData } from "./plugin-api.ts";
import type { SoundOffer } from "./shared.ts";
import { videoOf } from "./video.ts";
import { type Find, fromWeb, type Get } from "./web.ts";

/** What a plugin may get of the page behind the link: what it says about itself, and a picture that it names there. The page is visited once, whoever asks. */
export type PageOf = { data(): Promise<PageData>; picture(address: string): Promise<Uint8Array> };
export type Reader = { name: string; read(page?: PageOf): Promise<LinkFound | undefined> };
/** `reader`: the plugin that names the site of an address, when there is one. `previewer`: the one that makes previews of any page. */
export type Tools = { get?: Get; names?: Find; reader?: (address: string) => Reader | undefined; previewer?: (address: string) => Reader | undefined };
/** `text`: empty when only the title is known. `problem`: why the plugin for it gave nothing. */
export type LinkFound = Readable & { problem?: string; /** From a plugin, with the picture itself. */ card?: Omit<CheckedCard, "picture"> & { picture?: Uint8Array }; /** Where its sound is, for when the user wants the text of that. */ sound?: SoundOffer; /** A preview was wanted, and the page said nothing for one. */ plain?: true };

const MAX_PICTURE = 3_000_000;
/** One visit to an address. `page`: when it is a web page. */
type Visit = { url: URL; page?: Page; found?: Readable };
type Visiting = { visit(): Promise<Visit>; /** The page, once it was seen. */ seen?: Visit; page: PageOf };
/** Nothing is visited before somebody asks, and then only once. */
function visiting(address: string, tools: Tools): Visiting {
  let once: Promise<Visit> | undefined;
  const self: Visiting = {
    visit: () => (once ??= open(address, tools).then((visit) => (self.seen = visit))),
    page: {
      data: async () => {
        const { page } = await self.visit();
        if (!page) throw new UserError("This is not a web page.");
        return page.data;
      },
      picture: async (wanted) => {
        const { url, page } = await self.visit();
        const at = page && isIn(page.data, wanted) ? URL.parse(wanted, url) : null;
        if (!at) throw new UserError("The page names no such picture.");
        if (at.protocol === "http:") at.protocol = "https:";
        return webPicture(at.href, tools.get, tools.names, MAX_PICTURE);
      },
    },
  };
  return self;
}

/** Gets the text behind an address: from a plugin when there is one for it, and otherwise, or when that fails, by itself. `only`: from the plugin or not at all. */
export async function readLink(address: string, tools: Tools = {}, only = false): Promise<LinkFound> {
  const visits = visiting(address, tools);
  const plugin = tools.reader?.(address);
  let problem: string | undefined;
  try {
    const found = await plugin?.read(visits.page);
    if (found) return await fromPlugin(found, address, visits);
  } catch (error) {
    if (!(error instanceof UserError)) console.error("plugin", error);
    problem = `${plugin!.name}: ${error instanceof UserError ? error.message : "It did not work."}`;
  }
  if (only) return { title: "", text: "", ...(problem !== undefined && { problem }) };
  const previewer = problem === undefined ? tools.previewer?.(address) : undefined;
  if (previewer && (await visits.visit()).page) {
    // Without a preview, the link is only plainer. That is no news for the user.
    const found = await previewer.read(visits.page).catch((error) => void (error instanceof UserError || console.error("preview", error)));
    if (found?.card) return fromPlugin(found, address, visits);
    return { ...(await readPlain(address, tools, visits)), plain: true };
  }
  try {
    return { ...(await readPlain(address, tools, visits)), ...(problem !== undefined && { problem }) };
  } catch (error) {
    if (problem === undefined) throw error;
    return { title: "", text: "", problem };
  }
}

const siteOf = (host: string) => host.replace(/^www\./, "");
/** What a plugin found. When it only looked at the page, the text is the one that Wanderful itself finds there. */
async function fromPlugin({ title, text, card, sound }: LinkFound, address: string, { seen }: Visiting): Promise<LinkFound> {
  const own = seen?.page && "found" in seen.page ? seen.page.found.text : undefined;
  if (!text.trim() && (!seen || !card)) throw new UserError("It gave no text.");
  const words = text.trim() ? text : (own ?? [`# ${plain(title)}`, `${seen!.url.hostname}\n${seen!.url.href}`, card!.subtitle && plain(card!.subtitle), card!.summary && plain(card!.summary), "(Only what the page says about itself. Its text could not be read.)"].filter(Boolean).join("\n\n"));
  return { ...limited({ title, text: words }), ...(card && { card: seen ? { ...card, page: siteOf(seen.url.hostname) } : card }), ...(sound && { sound }) };
}

async function readPlain(address: string, tools: Tools, { visit }: Visiting): Promise<LinkFound> {
  const video = videoOf(address);
  if (video) return { title: await videoTitle(video.id, tools), text: "" };
  const { page, found } = await visit();
  if (!page) return found!;
  if ("problem" in page) throw new UserError(page.problem);
  return page.found;
}

async function open(address: string, tools: Tools): Promise<Visit> {
  const url = new URL(address);
  // Most sites have both. Without a certificate it is not certain who answers.
  if (url.protocol === "http:") url.protocol = "https:";
  const got = await fromWeb(url.href, { what: "page", max: 30_000_000, accept: "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5" }, tools.get, tools.names);
  if (isPdf(got.bytes)) return { url: got.url, found: await readApart({ kind: "pdf", name: nameIn(got.url) }, got.bytes) };
  const charset = /charset="?([\w-]+)/.exec(got.type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(got.bytes.slice(0, 2048)))?.[1];
  let words: string;
  try {
    words = new TextDecoder(charset ?? "utf-8").decode(got.bytes);
  } catch {
    words = new TextDecoder().decode(got.bytes);
  }
  if (/html/.test(got.type) || (!got.type && /^\s*<(!doctype html|html)/i.test(words))) return { url: got.url, page: await readApart({ kind: "page", address: got.url.href }, new TextEncoder().encode(words)) };
  if (/^(text\/|application\/(json|xml))/.test(got.type) && textOf(got.bytes) !== undefined) return { url: got.url, found: limited({ title: nameIn(got.url), text: words }) };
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
