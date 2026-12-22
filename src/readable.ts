import { UserError } from "./errors.ts";
import { textOf } from "./items.ts";
import { isPdf, limited, oneLine, plain, type Readable, readApart } from "./parse.ts";
import { videoOf } from "./video.ts";
import { type Find, fromWeb, type Get } from "./web.ts";

export type Tools = { get?: Get; names?: Find; /** What YouTube says about a video. */ video?: (id: string) => Promise<Video> };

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

/** What YouTube says about a video. `spoken`: made by YouTube from the sound, in the language that is spoken. */
export type Video = {
  title: string; channel: string; duration: number;
  /** What is spoken in it, before any dubbing. */
  language?: string;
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
      streamingData?: { adaptiveFormats?: { audioTrack?: { id?: string } }[] };
      captions?: { playerCaptionsTracklistRenderer?: { audioTracks?: { audioTrackId?: string }[]; captionTracks?: { baseUrl: string; languageCode: string; kind?: string }[] } };
    } | undefined;
    const about = said?.videoDetails;
    if (said?.playabilityStatus?.status === "OK" && about) {
      // The original sound ends in .4, as in "en-US.4". Dubbed ones, which have automatic captions too, end in .10 or .3.
      const sounds = [...(said.captions?.playerCaptionsTracklistRenderer?.audioTracks ?? []).map((one) => one.audioTrackId), ...(said.streamingData?.adaptiveFormats ?? []).map((one) => one.audioTrack?.id)];
      return {
        title: about.title ?? "", channel: about.author ?? "", duration: Number(about.lengthSeconds) || 0, language: sounds.find((one) => one?.endsWith(".4"))?.slice(0, -2), chapters: chaptersIn(about.shortDescription ?? ""),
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
  const video = JSON.parse(said) as { title?: string; channel?: string; duration?: number; language?: string | null; chapters?: { title?: string; start_time?: number }[]; subtitles?: Tracks; automatic_captions?: Tracks };
  const from = (tracks: Tracks = {}, spoken: boolean) => Object.entries(tracks).flatMap(([language, kinds]) => {
    const url = kinds.find((one) => one.ext === "json3")?.url;
    // Automatic ones also exist translated into every language.
    return url && (!spoken || language.endsWith("-orig")) ? [{ language: language.replace(/-orig$/, ""), spoken, url }] : [];
  });
  return {
    title: video.title ?? "", channel: video.channel ?? "", duration: video.duration ?? 0, language: video.language ?? undefined,
    chapters: (video.chapters ?? []).flatMap(({ title, start_time: at }) => (title && at !== undefined ? [{ title, at }] : [])),
    tracks: [...from(video.subtitles, false), ...from(video.automatic_captions, true)],
  };
}

type Line = { at: number; words: string };
/** The captions of a video: written ones in the language that is spoken, then the automatic ones, then English, then any. */
async function captions({ tracks, language }: Video, { get, names }: Tools): Promise<Line[]> {
  const base = (language?: string) => language?.split("-")[0];
  // A dubbed video has automatic captions in every language it was dubbed to.
  const spoken = tracks.filter((one) => one.spoken);
  const heard = spoken.find((one) => language && base(one.language) === base(language)) ?? spoken.find((one) => base(one.language) === "en") ?? spoken[0];
  const own = base(language ?? heard?.language);
  const written = tracks.filter((one) => !one.spoken);
  const url = (written.find((one) => own && base(one.language) === own) ?? heard ?? written.find((one) => base(one.language) === "en") ?? written[0])?.url;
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
