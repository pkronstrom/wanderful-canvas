import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import { UserError } from "./errors.ts";
import { dataOf } from "./page-data.ts";
import type { Rect } from "./pdf-notes.ts";
import { joined, nearest, type PageText, type Piece, rectsOf, wordsIn } from "./pdf-words.ts";
import type { PageData } from "./plugin-api.ts";

/** What a link or a file says, as Markdown. */
export type Readable = { title: string; text: string };
/** More would not fit in a note, and no agent reads it at once. */
const MAX_TEXT = 1_000_000;
const MAX_PAGES = 1_000;
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** Words from outside, so that they are not taken for Markdown. */
export const plain = (text: string) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
export const limited = ({ title, text }: Readable): Readable => ({ title: oneLine(title).slice(0, 200), text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n\n(Cut here. The rest was left out.)` : text });

function pageOf(html: string): Document {
  if (html.length > 8_000_000) throw new UserError("This page is too large to read.");
  return parseHTML(html).document as unknown as Document;
}
export const article = (html: string, url: URL): Readable => articleOf(pageOf(html), url);
/** The article of a page, without menus and advertisements. Takes the page apart. */
function articleOf(document: Document, url: URL): Readable {
  const title = oneLine(document.querySelector('meta[property="og:title"]')?.getAttribute("content") ?? (document.title || document.querySelector("title")?.textContent) ?? "") || url.hostname;
  const found = new Readability(document, { charThreshold: 200 }).parse();
  if (!found?.content || oneLine(found.textContent ?? "").length < 80) throw new UserError("No text was found on this page. It may need a sign-in, or show its text only in a browser.");
  const turn = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced" });
  turn.remove(["script", "style", "noscript", "iframe", "form", "button"] as never);
  // Pictures would each ask for a click, and agents cannot see them here.
  turn.addRule("pictures", { filter: ["img", "picture", "svg", "video", "audio"] as never, replacement: () => "" });
  turn.addRule("links", {
    filter: "a",
    replacement: (content, node) => {
      const to = URL.parse((node as unknown as Element).getAttribute("href") ?? "", url);
      const words = content.trim();
      return !words || !to || !/^https?:$/.test(to.protocol) || (to.hash && to.href.split("#")[0] === url.href.split("#")[0]) ? content : `[${words}](${to.href.replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
    },
  });
  const by = [found.byline, found.siteName ?? url.hostname, found.publishedTime?.slice(0, 10)].filter(Boolean).map((one) => plain(oneLine(one!)).slice(0, 200)).join(" · ");
  const name = oneLine(found.title ?? "") || title;
  return limited({ title: name, text: `# ${plain(name)}\n\n${by}\n${url.href}\n\n${turn.turndown(found.content).trim()}\n` });
}

export const isPdf = (bytes: Uint8Array) => bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;

/** Page by page, so that it can stop when there is enough. */
export async function readPdf(bytes: Uint8Array, name: string): Promise<Readable> {
  const { getDocumentProxy } = await import("unpdf");
  try {
    const file = await getDocumentProxy(bytes);
    if (file.numPages > MAX_PAGES) throw new UserError(`This PDF has more than ${MAX_PAGES} pages.`);
    const { info } = await file.getMetadata().catch(() => ({ info: undefined }));
    const pages: string[] = [];
    for (let at = 1, length = 0; at <= file.numPages && length <= MAX_TEXT; at++) {
      const page = await file.getPage(at);
      const { items } = await page.getTextContent();
      const text = items.map((one) => ("str" in one ? `${one.str}${one.hasEOL ? "\n" : ""}` : "")).join("").trim();
      page.cleanup();
      pages.push(text);
      length += text.length;
    }
    if (!pages.some(Boolean)) throw new UserError("There is no text in this PDF. It may be scanned.");
    const title = oneLine(String((info as { Title?: unknown } | undefined)?.Title ?? "")) || name.replace(/\.pdf$/i, "");
    return limited({ title, text: `# ${plain(title)}\n\n${pages.map((page, at) => `## Page ${at + 1}\n\n${plain(page)}`).join("\n\n")}\n` });
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(/password/i.test(String(error)) ? "This PDF needs a password." : "This PDF could not be read.");
  }
}

/** Words to find in a PDF. `page`: where to look first. */
export type Sought = { quote: string; page?: number };
export type Place = { page: number; quote: string; from: number; rects: Rect[] };
export type Places = { places: (Place | null)[] };
async function placesIn(bytes: Uint8Array, sought: Sought[]): Promise<Places> {
  const { getDocumentProxy } = await import("unpdf");
  const file = await getDocumentProxy(bytes);
  if (file.numPages > MAX_PAGES) throw new UserError(`This PDF has more than ${MAX_PAGES} pages.`);
  const known = new Map<number, Promise<PageText & { lies: number[] }>>();
  const read = (at: number) => {
    if (!known.has(at)) known.set(at, (async () => {
      const page = await file.getPage(at);
      const { items, styles } = await page.getTextContent();
      const pieces = items.filter((one) => "str" in one) as Piece[];
      return { pieces, styles, ...joined(pieces), lies: page.getViewport({ scale: 1 }).transform as number[] };
    })());
    return known.get(at)!;
  };
  const places: (Place | null)[] = [];
  for (const { quote, page: first = 1 } of sought) {
    let place: Place | null = null;
    const pages = Array.from({ length: file.numPages }, (_, i) => i + 1).sort((a, b) => Math.abs(a - first) - Math.abs(b - first));
    for (const at of pages) {
      const page = await read(at);
      const found = nearest(wordsIn(page.text, quote), 0);
      if (!found) continue;
      place = { page: at, quote: page.text.slice(found.from, found.to), from: found.from, rects: rectsOf(page, page.lies, found.from, found.to) };
      break;
    }
    places.push(place);
  }
  return { places };
}

/** A page: its article, or why there is none, and what it says about itself. */
export type Page = { data: PageData } & ({ found: Readable } | { problem: string });
/** Both from one reading, because the page was visited once. */
function readPage(html: string, url: URL): Page {
  const document = pageOf(html);
  const data = dataOf(document);
  try {
    return { data, found: articleOf(document, url) };
  } catch (error) {
    return { data, problem: error instanceof UserError ? error.message : PROBLEM };
  }
}

type What = { kind: "page"; address: string } | { kind: "pdf"; name: string } | { kind: "places"; sought: Sought[] };
const PROBLEM = "This could not be read. It may be too large or broken.";
/** What the other process is allowed. */
export const LIMITS = { seconds: 20, memory: 1_200_000_000 };
/** The word that makes the finished app read one page or PDF instead of starting. */
export const READ = "--read-one";
let running = 0;
const waiting: (() => void)[] = [];

/**
 * Pages and PDFs come from anywhere, and a small one can take minutes or gigabytes to read. That happens in a process of
 * its own, which is stopped then, and not in the one that everything else runs in.
 */
export async function readApart(what: Extract<What, { kind: "page" }>, bytes: Uint8Array): Promise<Page>;
export async function readApart(what: Extract<What, { kind: "pdf" }>, bytes: Uint8Array): Promise<Readable>;
export async function readApart(what: Extract<What, { kind: "places" }>, bytes: Uint8Array): Promise<Places>;
export async function readApart(what: What, bytes: Uint8Array): Promise<Readable | Page | Places> {
  if (running >= 2) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    const built = import.meta.dir.startsWith("/$bunfs");
    const run = Bun.spawn([process.execPath, ...(built ? [] : [import.meta.path]), READ, JSON.stringify(what)], { stdin: new Blob([bytes as never]), stdout: "pipe", stderr: "ignore", env: {}, timeout: LIMITS.seconds * 1000, killSignal: "SIGKILL" });
    const watch = setInterval(async () => {
      const used = Number(await new Response(Bun.spawn(["/bin/ps", "-o", "rss=", "-p", String(run.pid)], { stdout: "pipe", stderr: "ignore" }).stdout).text()) * 1024;
      if (used > LIMITS.memory) run.kill("SIGKILL");
    }, 200);
    const said = await new Response(run.stdout).text().finally(() => clearInterval(watch));
    if ((await run.exited) !== 0) throw new UserError(PROBLEM);
    const found = JSON.parse(said) as Readable | Page | Places | { problem: string };
    if ("problem" in found && !("data" in found)) throw new UserError(found.problem);
    return found;
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** The other process. */
export async function readOne(): Promise<void> {
  const what = JSON.parse(process.argv.at(-1)!) as What;
  const bytes = await Bun.stdin.bytes();
  const found = await (async () => (what.kind === "pdf" ? readPdf(bytes, what.name) : what.kind === "places" ? placesIn(bytes, what.sought) : readPage(new TextDecoder().decode(bytes), new URL(what.address))))().catch((error) => ({ problem: error instanceof UserError ? error.message : PROBLEM }));
  await Bun.write(Bun.stdout, JSON.stringify(found));
  process.exit(0);
}
if (import.meta.main && process.argv.includes(READ)) await readOne();
