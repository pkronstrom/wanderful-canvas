import type { LinkReader, ProgramAnswer } from "../../../src/plugin-api.ts";
import { bestOf, captionsIn, fromOther, fromYouTube, readCaptions, readOther, readPieces, readSubtitles, readVideo, titleIn, transcript, videoAt, vimeoIn } from "./transcript.ts";

type Link = Parameters<LinkReader>[0];
const from = async ({ ask }: Link, what: string, values?: Record<string, string>): Promise<ProgramAnswer> => {
  const answer = await ask(what, values);
  if (!("files" in answer)) throw new Error("The answer was of another kind than expected.");
  return answer;
};

async function youtube(link: Link) {
  let got = await from(link, "youtube", { language: "en" });
  const video = readVideo(got.printed);
  if (!video) throw new Error("yt-dlp could not read this video. It may be private, or yt-dlp may be too old.");
  const language = bestOf(video);
  if (!language) throw new Error("This video has no captions.");
  // The first time gets English and what YouTube heard. Written ones in another language need a second time.
  if (!captionsIn(got.files, language)) got = await from(link, "youtube", { language });
  const lines = readCaptions(captionsIn(got.files, language) ?? "");
  if (!lines.length) throw new Error("YouTube did not give the captions. Try again later.");
  return fromYouTube(video, lines);
}

async function yle(link: Link) {
  const { files } = await from(link, "yle");
  const found = files.filter((one) => /\.(srt|vtt)$/i.test(one.name));
  // In the language of the page that the link leads to.
  const own = new URL(link.address).hostname.startsWith("arenan") ? /\.(swe|sv)\.\w+$/ : /\.(fin|fi)\.\w+$/;
  const best = found.find((one) => own.test(one.name)) ?? found[0];
  const lines = readSubtitles(best?.text ?? "");
  if (!best || !lines.length) throw new Error("This programme has no subtitles.");
  const title = titleIn(best.name);
  return { title, text: transcript({ title, by: "Yle Areena", address: link.address }, lines) };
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
  if (!language) throw new Error("This video has no captions.");
  if (subtitles(got.files, language) === undefined) got = await ask(language);
  const lines = readPieces(subtitles(got.files, language) ?? "");
  if (!lines.length) throw new Error("The captions of this video could not be fetched. Try again later.");
  return fromOther(about, video ? `https://vimeo.com/${video}` : link.address, language, lines);
}

const read: LinkReader = async (link) => {
  const what = videoAt(link.address);
  return !what || !link.may.includes(what) ? undefined : what === "yle" ? yle(link) : what === "youtube" ? youtube(link) : other(link, what);
};
export default read;
