import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import { UserError } from "./errors.ts";
import { textOf } from "./items.ts";
import { videoOf } from "./video.ts";
import { type Find, fromWeb, type Get } from "./web.ts";

/** What a link or a file says, as Markdown. */
export type Readable = { title: string; text: string };
export type Tools = { get?: Get; names?: Find; /** What YouTube says about a video. */ video?: (id: string) => Promise<Video> };

/** More would not fit in a note, and no agent reads it at once. */
const MAX_TEXT = 1_000_000;
const MAX_PAGES = 1_000;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** Words from outside, so that they are not taken for Markdown. */
const plain = (text: string) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
const limited = ({ title, text }: Readable): Readable => ({ title: oneLine(title).slice(0, 200), text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n\n(Cut here. The rest was left out.)` : text });

/** Gets the text behind an address. */
export async function readLink(address: string, tools: Tools = {}): Promise<Readable> {
  const video = videoOf(address);
  if (video) {
    const about = await (tools.video ?? askVideo)(video.id);
    return limited(transcript(video.id, about, await captions(about, tools)));
  }
  const url = new URL(address);
  // Most sites have both. Without a certificate it is not certain who answers.
  if (url.protocol === "http:") url.protocol = "https:";
  const got = await fromWeb(url.href, { what: "page", max: 30_000_000, accept: "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5" }, tools.get, tools.names);
  if (isPdf(got.bytes)) return limited(await readPdf(got.bytes, nameIn(got.url)));
  const charset = /charset="?([\w-]+)/.exec(got.type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(got.bytes.slice(0, 2048)))?.[1];
  let words: string;
  try {
    words = new TextDecoder(charset ?? "utf-8").decode(got.bytes);
  } catch {
    words = new TextDecoder().decode(got.bytes);
  }
  if (/html/.test(got.type) || (!got.type && /^\s*<(!doctype html|html)/i.test(words))) return limited(article(words, got.url));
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

/** The article of a page, without menus and advertisements. */
export function article(html: string, url: URL): Readable {
  if (html.length > 8_000_000) throw new UserError("This page is too large to read.");
  const { document } = parseHTML(html);
  const title = oneLine(document.querySelector('meta[property="og:title"]')?.getAttribute("content") ?? document.title ?? "") || url.hostname;
  const found = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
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
  return { title: name, text: `# ${plain(name)}\n\n${by}\n${url.href}\n\n${turn.turndown(found.content).trim()}\n` };
}

export const isPdf = (bytes: Uint8Array) => bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;

export async function readPdf(bytes: Uint8Array, name: string): Promise<Readable> {
  const { extractText, getDocumentProxy, getMeta } = await import("unpdf");
  try {
    // It takes the bytes for itself, so it gets a copy.
    const file = await getDocumentProxy(bytes.slice());
    if (file.numPages > MAX_PAGES) throw new UserError(`This PDF has more than ${MAX_PAGES} pages.`);
    const { text } = await extractText(file, { mergePages: false });
    const meta = await getMeta(file).catch(() => undefined);
    if (!text.some((page) => page.trim())) throw new UserError("There is no text in this PDF. It may be scanned.");
    const title = oneLine(String((meta?.info as { Title?: unknown })?.Title ?? "")) || name.replace(/\.pdf$/i, "");
    return limited({ title, text: `# ${plain(title)}\n\n${text.map((page, at) => `## Page ${at + 1}\n\n${plain(page.trim())}`).join("\n\n")}\n` });
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(/password/i.test(String(error)) ? "This PDF needs a password." : "This PDF could not be read.");
  }
}

/** What YouTube says about a video. `spoken`: made by YouTube from the sound, in the language that is spoken. */
export type Video = {
  title: string; channel: string; duration: number;
  chapters: { title: string; at: number }[];
  tracks: { language: string; spoken: boolean; url: string }[];
};

/** Asks YouTube the way its phone apps do, which needs no sign-in and no other program. yt-dlp helps when that is refused. */
async function askVideo(id: string): Promise<Video> {
  let problem = "YouTube did not answer.";
  for (const client of [{ clientName: "ANDROID", clientVersion: "20.10.38" }, { clientName: "IOS", clientVersion: "20.10.4" }]) {
    const said = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ context: { client }, videoId: id }),
    }).then((response) => response.json(), () => undefined).catch(() => undefined) as {
      playabilityStatus?: { status?: string; reason?: string };
      videoDetails?: { title?: string; author?: string; lengthSeconds?: string; shortDescription?: string };
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { baseUrl: string; languageCode: string; kind?: string }[] } };
    } | undefined;
    const about = said?.videoDetails;
    if (said?.playabilityStatus?.status === "OK" && about) {
      return {
        title: about.title ?? "", channel: about.author ?? "", duration: Number(about.lengthSeconds) || 0, chapters: chaptersIn(about.shortDescription ?? ""),
        tracks: (said.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).map((one) => ({ language: one.languageCode, spoken: one.kind === "asr", url: withFormat(one.baseUrl) })),
      };
    }
    if (said?.playabilityStatus?.reason) problem = `YouTube says: ${oneLine(said.playabilityStatus.reason).slice(0, 200)}`;
  }
  return (await askProgram(id)) ?? Promise.reject(new UserError(problem));
}
const withFormat = (address: string) => {
  const url = new URL(address, "https://www.youtube.com");
  url.searchParams.set("fmt", "json3");
  return url.href;
};
/** YouTube takes chapters from lines in the description that begin with a time. The first is at 0:00. */
export function chaptersIn(description: string): Video["chapters"] {
  const found = description.split("\n").flatMap((line) => {
    const [, h = 0, m, s, title] = /^\W*(?:(\d+):)?(\d{1,2}):(\d{2})\b[\s\-–—:)\]]*(.+)$/.exec(line.trim()) ?? [];
    return title ? [{ title: oneLine(title), at: Number(h) * 3600 + Number(m) * 60 + Number(s) }] : [];
  });
  return found.length > 2 && found[0]!.at === 0 && found.every((one, at) => !at || one.at > found[at - 1]!.at) ? found : [];
}

async function askProgram(id: string): Promise<Video | undefined> {
  const program = Bun.which("yt-dlp");
  if (!program) return undefined;
  const run = Bun.spawn([program, "--ignore-config", "--no-playlist", "--skip-download", "--no-warnings", "--ignore-no-formats-error", "-J", "--", `https://www.youtube.com/watch?v=${id}`], {
    stdout: "pipe", stderr: "ignore", stdin: "ignore", timeout: 45_000,
    env: Object.fromEntries(["PATH", "HOME", "LANG", "TMPDIR"].flatMap((name) => (process.env[name] ? [[name, process.env[name]!]] : []))),
  });
  const said = await new Response(run.stdout).text();
  if ((await run.exited) !== 0) return undefined;
  type Tracks = Record<string, { ext?: string; url?: string }[]>;
  const video = JSON.parse(said) as { title?: string; channel?: string; duration?: number; chapters?: { title?: string; start_time?: number }[]; subtitles?: Tracks; automatic_captions?: Tracks };
  const from = (tracks: Tracks = {}, spoken: boolean) => Object.entries(tracks).flatMap(([language, kinds]) => {
    const url = kinds.find((one) => one.ext === "json3")?.url;
    // Automatic ones also exist translated into every language.
    return url && (!spoken || language.endsWith("-orig")) ? [{ language: language.replace(/-orig$/, ""), spoken, url }] : [];
  });
  return {
    title: video.title ?? "", channel: video.channel ?? "", duration: video.duration ?? 0,
    chapters: (video.chapters ?? []).flatMap(({ title, start_time: at }) => (title && at !== undefined ? [{ title, at }] : [])),
    tracks: [...from(video.subtitles, false), ...from(video.automatic_captions, true)],
  };
}

type Line = { at: number; words: string };
/** The captions of a video: written ones in the language that is spoken, then the automatic ones, then English, then any. */
async function captions({ tracks }: Video, { get, names }: Tools): Promise<Line[]> {
  const heard = tracks.find((one) => one.spoken);
  const base = (language?: string) => language?.split("-")[0];
  const written = tracks.filter((one) => !one.spoken);
  const url = (written.find((one) => heard && base(one.language) === base(heard.language)) ?? heard ?? written.find((one) => base(one.language) === "en") ?? written[0])?.url;
  if (!url) throw new UserError("This video has no captions.");
  if (!/(^|\.)youtube\.com$/.test(new URL(url).hostname)) throw new UserError("This video has no captions that can be read.");
  const { bytes } = await fromWeb(url, { what: "transcript", max: 20_000_000, accept: "application/json" }, get, names);
  let said: { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] };
  try {
    said = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new UserError("YouTube did not give the transcript. Try again later.");
  }
  const lines = (said.events ?? []).map(({ tStartMs = 0, segs = [] }) => ({ at: tStartMs / 1000, words: oneLine(segs.map((one) => one.utf8 ?? "").join("")) })).filter((one) => one.words);
  if (!lines.length) throw new UserError("This video has no captions.");
  return lines;
}

const clock = (seconds: number) => {
  const at = Math.floor(seconds), pad = (value: number) => String(value).padStart(2, "0");
  return at >= 3600 ? `${Math.floor(at / 3600)}:${pad(Math.floor(at / 60) % 60)}:${pad(at % 60)}` : `${Math.floor(at / 60)}:${pad(at % 60)}`;
};

/** Paragraphs of up to about half a minute, each with a link to its place in the video, under the names of its chapters. */
function transcript(id: string, { title, channel, duration, chapters }: Video, lines: Line[]): Readable {
  const name = oneLine(title) || "YouTube video";
  const parts = [...chapters];
  const text: string[] = [`# ${plain(name)}`, `${[channel && plain(oneLine(channel)), duration && clock(duration)].filter(Boolean).join(" · ")}\nhttps://www.youtube.com/watch?v=${id}`];
  let open: Line | undefined;
  const close = () => {
    if (open) text.push(`[${clock(open.at)}](https://youtu.be/${id}?t=${Math.floor(open.at)}) ${plain(open.words)}`);
    open = undefined;
  };
  for (const line of lines) {
    while (parts.length && parts[0]!.at <= line.at + 0.5) {
      close();
      text.push(`## ${plain(parts.shift()!.title)}`);
    }
    if (open && line.at - open.at > 30) close();
    open = open ? { at: open.at, words: `${open.words} ${line.words}` } : { ...line };
  }
  close();
  return { title: name, text: `${text.join("\n\n")}\n` };
}
