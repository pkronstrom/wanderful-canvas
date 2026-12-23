import type { LinkReader, ProgramAnswer } from "../../../src/plugin-api.ts";
import { bestOf, captionsIn, fromOther, fromYle, fromYouTube, readCaptions, readOther, readPieces, readSubtitles, readVideo, titleIn, transcript, videoAt, vimeoIn } from "./transcript.ts";

type Link = Parameters<LinkReader>[0];
const from = async ({ ask }: Link, what: string, values?: Record<string, string>): Promise<ProgramAnswer> => {
  const answer = await ask(what, values);
  if (!("files" in answer)) throw new Error("The answer was of another kind than expected.");
  return answer;
};

/** For the question whether the sound should become text. */
const lengthOf = ({ duration }: { duration: number }) => (duration ? { length: duration } : {});

async function youtube(link: Link) {
  let got = await from(link, "youtube", { language: "en" });
  const video = readVideo(got.printed);
  if (!video) throw new Error("yt-dlp could not read this video. It may be private, or yt-dlp may be too old.");
  const language = bestOf(video);
  if (!language) return { ...fromYouTube(video, undefined, []), sound: { want: "sound", ...lengthOf(video) } };
  // The first time gets English and what YouTube heard. Written ones in another language need a second time.
  if (!captionsIn(got.files, language)) got = await from(link, "youtube", { language });
  const lines = readCaptions(captionsIn(got.files, language) ?? "");
  if (!lines.length) throw new Error("YouTube did not give the captions. Try again later.");
  return fromYouTube(video, language, lines);
}

async function yle(link: Link) {
  // The program says nothing at all when there are none, and also when it did not work.
  const { files } = await from(link, "yle").catch((): ProgramAnswer => ({ printed: "", files: [] }));
  const found = files.filter((one) => /\.(srt|vtt)$/i.test(one.name));
  // In the language of the page that the link leads to.
  const own = new URL(link.address).hostname.startsWith("arenan") ? /\.(swe|sv)\.\w+$/ : /\.(fin|fi)\.\w+$/;
  const best = found.find((one) => own.test(one.name)) ?? found[0];
  const lines = readSubtitles(best?.text ?? "");
  // Subtitles are often only for another language in the programme, so the sound is worth something also beside them.
  const sound = { want: "ylesound" };
  if (!best || !lines.length) {
    if (!link.may.includes("yleabout")) throw new Error("This programme has no subtitles.");
    return { ...fromYle((await from(link, "yleabout")).printed, link.address), sound };
  }
  const title = titleIn(best.name);
  return { title, text: transcript({ title, by: "Yle Areena", address: link.address }, lines), sound };
}

/** Sites whose captions are ordinary subtitles. */
async function other(link: Link, what: "captions" | "vimeo") {
  const video = vimeoIn(link.address);
  const ask = (language: string) => from(link, what, { language, ...(video && { video }) });
  const subtitles = (files: { name: string; text: string }[], language: string) => files.find(({ name }) => [`video.${language}.vtt`, `video.${language}.srt`].includes(name))?.text;
  let got = await ask("en");
  const about = readOther(got.printed);
  if (!about) throw new Error("yt-dlp could not read this video. It may be private, or yt-dlp may be too old.");
  const language = bestOf(about);
  const page = video ? `https://vimeo.com/${video}` : link.address;
  if (!language) return { ...fromOther(about, page, undefined, []), sound: { ...(video ? { want: "vimeosound", values: { video } } : { want: "sound" }), ...lengthOf(about) } };
  if (subtitles(got.files, language) === undefined) got = await ask(language);
  const lines = readPieces(subtitles(got.files, language) ?? "");
  if (!lines.length) throw new Error("The captions of this video could not be fetched. Try again later.");
  return fromOther(about, page, language, lines);
}

const read: LinkReader = async (link) => {
  const what = videoAt(link.address);
  return !what || !link.may.includes(what) ? undefined : what === "yle" ? yle(link) : what === "youtube" ? youtube(link) : other(link, what);
};
export default read;
