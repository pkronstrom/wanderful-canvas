import type { LinkReader, ProgramAnswer } from "../../../src/plugin-api.ts";
import { bestOf, captionsIn, fromYouTube, readCaptions, readSubtitles, readVideo, titleIn, transcript, videoAt } from "./transcript.ts";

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

const read: LinkReader = async (link) => {
  const what = videoAt(link.address);
  return !what || !link.may.includes(what) ? undefined : what === "yle" ? yle(link) : youtube(link);
};
export default read;
