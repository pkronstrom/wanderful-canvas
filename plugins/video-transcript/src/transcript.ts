/** Something that is said, and when, in seconds. */
export type Line = { at: number; words: string };
export type Chapter = { title: string; at: number };
export type Video = {
  id: string; title: string; channel: string; duration: number;
  /** What is spoken in it, before any dubbing. */
  language?: string;
  chapters: Chapter[];
  /** Languages with captions that somebody wrote, and those that YouTube made from the sound. */
  written: string[];
  heard: string[];
};
/** Whose video this is. Nothing for a channel, a playlist or the front page: a program could go through all of it for hours. */
export function videoAt(address: string): "youtube" | "yle" | "captions" | "vimeo" | undefined {
  const { hostname, pathname, searchParams } = new URL(address);
  if (vimeoIn(address)) return "vimeo";
  if (/(^|\.)vimeo\.com$/.test(hostname)) return undefined;
  if (/^(www\.)?ted\.com$/.test(hostname)) return /^\/talks\/[a-z0-9_]+\/?$/.test(pathname) ? "captions" : undefined;
  if (hostname === "dai.ly") return /^\/[a-z0-9]+\/?$/i.test(pathname) ? "captions" : undefined;
  if (/^(www\.)?dailymotion\.com$/.test(hostname)) return /^\/video\/[\w-]+\/?$/.test(pathname) ? "captions" : undefined;
  if (/^(areena|arenan)\.yle\.fi$/.test(hostname)) return /^\/(\w+\/)?1-\d+\/?$/.test(pathname) ? "yle" : undefined;
  const id = /(^|\.)youtu\.be$/.test(hostname) ? pathname.slice(1) : (/^\/watch\/?$/.test(pathname) ? searchParams.get("v") : /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(pathname)?.[1]);
  return id && /^[\w-]{11}$/.test(id) ? "youtube" : undefined;
}
/** The number of a video on Vimeo. Not of one with a second, secret part in its address, which is not for everyone. */
export function vimeoIn(address: string): string | undefined {
  const { hostname, pathname, searchParams } = new URL(address);
  if (hostname === "player.vimeo.com") return searchParams.has("h") ? undefined : /^\/video\/(\d+)\/?$/.exec(pathname)?.[1];
  return /^(www\.)?vimeo\.com$/.test(hostname) ? /^\/(?:channels\/[\w-]+\/)?(\d+)\/?$/.exec(pathname)?.[1] : undefined;
}

type File = { name: string; text: string };

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** Words from outside, so that they are not taken for Markdown. */
const plain = (text: string) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
const base = (language?: string) => language?.split("-")[0];
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const words = (value: unknown) => (typeof value === "string" ? oneLine(value) : "");
const seconds = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
const chaptersIn = (all: unknown): Chapter[] => (Array.isArray(all) ? all : []).flatMap((one) => (isObject(one) && words(one.title) ? [{ title: words(one.title).replace(/^<Untitled (Chapter \d+)>$/, "$1"), at: seconds(one.start_time) }] : [])).sort((a, b) => a.at - b.at);

/** What yt-dlp prints about a video, or nothing when it is something else. */
export function readVideo(printed: string): Video | undefined {
  let said: unknown;
  try {
    said = JSON.parse(printed);
  } catch {}
  if (!isObject(said) || typeof said.id !== "string" || !/^[\w-]{5,20}$/.test(said.id)) return undefined;
  const heard = isObject(said.automatic_captions) ? Object.keys(said.automatic_captions) : [];
  return {
    id: said.id, title: words(said.title), channel: words(said.channel), duration: seconds(said.duration), language: words(said.language) || undefined,
    chapters: chaptersIn(said.chapters),
    written: isObject(said.subtitles) ? Object.keys(said.subtitles).filter((one) => one !== "live_chat") : [],
    // Without that mark they may be a translation by a machine.
    heard: heard.filter((one) => one.endsWith("-orig")),
  };
}

/** The best captions: written ones in the language that is spoken, then those made from the sound, then English, then any. */
export function bestOf({ language, written, heard }: Pick<Video, "language" | "written" | "heard">): string | undefined {
  const spoken = heard.find((one) => language && base(one) === base(language)) ?? heard.find((one) => base(one) === "en") ?? heard[0];
  const own = base(language ?? spoken);
  return written.find((one) => own && base(one) === own) ?? spoken ?? written.find((one) => base(one) === "en") ?? written[0];
}

export const captionsIn = (files: File[], language: string) => files.find((one) => one.name.endsWith(`.${language}.json3`))?.text;

/** The captions of YouTube in its own form. */
export function readCaptions(text: string): Line[] {
  let said: unknown;
  try {
    said = JSON.parse(text);
  } catch {}
  const events = isObject(said) && Array.isArray(said.events) ? said.events.filter(isObject) : [];
  return events.map(({ tStartMs, segs }) => ({ at: seconds(tStartMs) / 1000, words: oneLine((Array.isArray(segs) ? segs : []).map((one) => (isObject(one) && typeof one.utf8 === "string" ? one.utf8 : "")).join("")) })).filter((one) => one.words);
}

/** Subtitles as SRT or WebVTT. The same words at the same time, which Yle often has twice, count once. */
export function readSubtitles(text: string): Line[] {
  const lines = text.replaceAll("\r\n", "\n").split(/\n{2,}/).flatMap((block): Line[] => {
    const rows = block.split("\n");
    const time = rows.findIndex((row) => row.includes("-->"));
    const [, h = 0, m, s] = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,]\d+\s*-->/.exec(rows[time] ?? "") ?? [];
    const said = oneLine(rows.slice(time + 1).join(" ").replace(/<[^>]*>/g, ""));
    return m && said ? [{ at: Number(h) * 3600 + Number(m) * 60 + Number(s), words: said }] : [];
  });
  return lines.filter((line, at) => !lines.slice(Math.max(0, at - 4), at).some((one) => one.at === line.at && one.words === line.words));
}

const clock = (time: number) => {
  const at = Math.floor(time), pad = (value: number) => String(value).padStart(2, "0");
  return at >= 3600 ? `${Math.floor(at / 3600)}:${pad(Math.floor(at / 60) % 60)}:${pad(at % 60)}` : `${Math.floor(at / 60)}:${pad(at % 60)}`;
};

/** Paragraphs of up to about half a minute, each with its place in the video, under the names of its chapters. */
export function transcript(about: { title: string; by: string; address: string; about?: string; chapters?: Chapter[]; linkTo?: (at: number) => string }, lines: Line[]): string {
  const { title, by, address, chapters = [], linkTo } = about;
  const parts = [...chapters];
  const said = about.about && (about.about.length > 1000 ? `${about.about.slice(0, 1000)}…` : about.about);
  const text: string[] = [`# ${plain(title)}`, `${by && `${plain(by)}\n`}${address}`, ...(said ? [`About it: ${plain(said)}`] : [])];
  let open: Line | undefined;
  const close = () => {
    if (open) text.push(`${linkTo ? `[${clock(open.at)}](${linkTo(Math.floor(open.at))})` : clock(open.at)} ${plain(open.words)}`);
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
  return `${text.join("\n\n")}\n`;
}

/** Who made the captions. Agents have to know when it was a machine. Without any, it says how the user can get the words. It stays true when they come below. */
const captions = (language: string | undefined, heard: string[]) => language === undefined
  ? "It has no captions. All that is said in it is in the part “What is said” at the end. Without that part it is not here: the user can make it with “Transcribe” in the box, and an agent can ask for it."
  : `Captions: ${language.replace(/-orig$/, "")}${heard.includes(language) ? ", made by a machine from the sound. Names and numbers in them can be wrong" : ""}`;

/** The text of a YouTube video. `language`: of its captions, if it has any. */
export function fromYouTube(video: Video, language: string | undefined, lines: Line[]): { title: string; text: string } {
  const title = video.title || "YouTube video";
  const by = [[video.channel, video.duration && clock(video.duration)].filter(Boolean).join(" · "), captions(language, video.heard)].filter(Boolean).join("\n");
  return { title, text: transcript({ title, by, address: `https://www.youtube.com/watch?v=${video.id}`, chapters: video.chapters, linkTo: (at) => `https://youtu.be/${video.id}?t=${at}` }, lines) };
}

/** Yle's program names its files after the programme, with the time of publishing and sometimes the language at the end. */
export const titleIn = (name: string) => oneLine(name.replace(/\.(srt|vtt)$/i, "").replace(/\.(fin|swe|smi|[a-z]{2})$/i, "").replace(/[:\s-]*\d{4}-\d{2}-\d{2}T[\d:.-]*$/, "")) || "Yle Areena";

/** What yle-dl tells about a programme, for one without subtitles. */
export function fromYle(printed: string, address: string): { title: string; text: string } {
  let said: unknown;
  try {
    said = JSON.parse(printed);
  } catch {}
  const one = Array.isArray(said) && isObject(said[0]) ? said[0] : {};
  const title = words(one.episode_title) || "Yle Areena";
  return { title, text: transcript({ title, by: `Yle Areena\n${captions(undefined, []).replace("captions", "subtitles")}`, address, about: words(one.description) }, []) };
}

/** A video of a site for which yt-dlp gives ordinary subtitles. `heard`: made by a machine from the sound. */
export type Other = { title: string; by: string; date: string; duration: number; about: string; language?: string; chapters: Chapter[]; written: string[]; heard: string[] };
export function readOther(printed: string): Other | undefined {
  let said: unknown;
  try {
    said = JSON.parse(printed);
  } catch {}
  if (!isObject(said) || !words(said.title)) return undefined;
  const all = isObject(said.subtitles) ? Object.keys(said.subtitles).filter((one) => /^\w[\w.-]*$/.test(one)) : [];
  // Vimeo marks its own this way.
  const heard = all.filter((one) => one.includes("autogen"));
  const [, year, month, day] = /^(\d{4})(\d{2})(\d{2})$/.exec(words(said.upload_date)) ?? [];
  return {
    title: words(said.title), by: words(said.uploader), date: year ? `${year}-${month}-${day}` : "", duration: seconds(said.duration), about: words(said.description), language: words(said.language) || undefined,
    chapters: chaptersIn(said.chapters), written: all.filter((one) => !heard.includes(one)), heard,
  };
}

/** Captions that come in pieces, as from TED, have no empty line where two pieces meet, and there the last one again. */
export const readPieces = (text: string) => readSubtitles(text.replaceAll("\r\n", "\n").replace(/\n(?=[\d:]+[.,]\d+[ \t]*-->)/g, "\n\n"));

const PART = 300;
/** A long talk without chapters gets a heading for every five minutes, so that a part of it can be found. */
const fiveMinutes = (lines: Line[]): Chapter[] => {
  const parts = [...new Set(lines.map(({ at }) => Math.floor(at / PART)))].sort((a, b) => a - b);
  return parts.length < 3 ? [] : parts.map((part) => ({ title: `From ${clock(part * PART)}`, at: part * PART }));
};
/** The text of a video of another site: what it is, what its page says about it, and then what is said in it. */
export function fromOther(video: Other, address: string, language: string | undefined, lines: Line[]): { title: string; text: string } {
  const { title, by, date, duration, about, heard } = video;
  const facts = [[by, date, duration && clock(duration)].filter(Boolean).join(" · "), captions(language, heard)].filter(Boolean).join("\n");
  return { title, text: transcript({ title, by: facts, address, about, chapters: video.chapters.length ? video.chapters : fiveMinutes(lines) }, lines) };
}
