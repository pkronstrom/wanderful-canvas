// @bun
// src/transcript.ts
function videoAt(address) {
  const { hostname, pathname, searchParams } = new URL(address);
  if (/^(areena|arenan)\.yle\.fi$/.test(hostname))
    return /^\/(\w+\/)?1-\d+\/?$/.test(pathname) ? "yle" : undefined;
  const id = /(^|\.)youtu\.be$/.test(hostname) ? pathname.slice(1) : /^\/watch\/?$/.test(pathname) ? searchParams.get("v") : /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(pathname)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? "youtube" : undefined;
}
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var plain = (text) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
var base = (language) => language?.split("-")[0];
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var words = (value) => typeof value === "string" ? oneLine(value) : "";
var seconds = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
function readVideo(printed) {
  let said;
  try {
    said = JSON.parse(printed);
  } catch {}
  if (!isObject(said) || typeof said.id !== "string" || !/^[\w-]{5,20}$/.test(said.id))
    return;
  const heard = isObject(said.automatic_captions) ? Object.keys(said.automatic_captions) : [];
  return {
    id: said.id,
    title: words(said.title),
    channel: words(said.channel),
    duration: seconds(said.duration),
    language: words(said.language) || undefined,
    chapters: (Array.isArray(said.chapters) ? said.chapters : []).flatMap((one) => isObject(one) && words(one.title) ? [{ title: words(one.title), at: seconds(one.start_time) }] : []).sort((a, b) => a.at - b.at),
    written: isObject(said.subtitles) ? Object.keys(said.subtitles).filter((one) => one !== "live_chat") : [],
    heard: heard.filter((one) => one.endsWith("-orig"))
  };
}
function bestOf({ language, written, heard }) {
  const spoken = heard.find((one) => language && base(one) === base(language)) ?? heard.find((one) => base(one) === "en") ?? heard[0];
  const own = base(language ?? spoken);
  return written.find((one) => own && base(one) === own) ?? spoken ?? written.find((one) => base(one) === "en") ?? written[0];
}
var captionsIn = (files, language) => files.find((one) => one.name.endsWith(`.${language}.json3`))?.text;
function readCaptions(text) {
  let said;
  try {
    said = JSON.parse(text);
  } catch {}
  const events = isObject(said) && Array.isArray(said.events) ? said.events.filter(isObject) : [];
  return events.map(({ tStartMs, segs }) => ({ at: seconds(tStartMs) / 1000, words: oneLine((Array.isArray(segs) ? segs : []).map((one) => isObject(one) && typeof one.utf8 === "string" ? one.utf8 : "").join("")) })).filter((one) => one.words);
}
function readSubtitles(text) {
  const lines = text.replaceAll(`\r
`, `
`).split(/\n{2,}/).flatMap((block) => {
    const rows = block.split(`
`);
    const time = rows.findIndex((row) => row.includes("-->"));
    const [, h = 0, m, s] = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,]\d+\s*-->/.exec(rows[time] ?? "") ?? [];
    const said = oneLine(rows.slice(time + 1).join(" ").replace(/<[^>]*>/g, ""));
    return m && said ? [{ at: Number(h) * 3600 + Number(m) * 60 + Number(s), words: said }] : [];
  });
  return lines.filter((line, at) => !lines.slice(Math.max(0, at - 4), at).some((one) => one.at === line.at && one.words === line.words));
}
var clock = (time) => {
  const at = Math.floor(time), pad = (value) => String(value).padStart(2, "0");
  return at >= 3600 ? `${Math.floor(at / 3600)}:${pad(Math.floor(at / 60) % 60)}:${pad(at % 60)}` : `${Math.floor(at / 60)}:${pad(at % 60)}`;
};
function transcript(about, lines) {
  const { title, by, address, chapters = [], linkTo } = about;
  const parts = [...chapters];
  const text = [`# ${plain(title)}`, `${by && `${plain(by)}
`}${address}`];
  let open;
  const close = () => {
    if (open)
      text.push(`${linkTo ? `[${clock(open.at)}](${linkTo(Math.floor(open.at))})` : clock(open.at)} ${plain(open.words)}`);
    open = undefined;
  };
  for (const line of lines) {
    while (parts.length && parts[0].at <= line.at + 0.5) {
      close();
      text.push(`## ${plain(parts.shift().title)}`);
    }
    if (open && line.at - open.at > 30)
      close();
    open = open ? { at: open.at, words: `${open.words} ${line.words}` } : { ...line };
  }
  close();
  return `${text.join(`

`)}
`;
}
function fromYouTube(video, lines) {
  const title = video.title || "YouTube video";
  const by = [video.channel, video.duration && clock(video.duration)].filter(Boolean).join(" \xB7 ");
  return { title, text: transcript({ title, by, address: `https://www.youtube.com/watch?v=${video.id}`, chapters: video.chapters, linkTo: (at) => `https://youtu.be/${video.id}?t=${at}` }, lines) };
}
var titleIn = (name) => oneLine(name.replace(/\.(srt|vtt)$/i, "").replace(/\.(fin|swe|smi|[a-z]{2})$/i, "").replace(/[:\s-]*\d{4}-\d{2}-\d{2}T[\d:.-]*$/, "")) || "Yle Areena";

// src/read.ts
var from = async ({ ask }, what, values) => {
  const answer = await ask(what, values);
  if (!("files" in answer))
    throw new Error("The answer was of another kind than expected.");
  return answer;
};
async function youtube(link) {
  let got = await from(link, "youtube", { language: "en" });
  const video = readVideo(got.printed);
  if (!video)
    throw new Error("yt-dlp could not read this video. It may be private, or yt-dlp may be too old.");
  const language = bestOf(video);
  if (!language)
    throw new Error("This video has no captions.");
  if (!captionsIn(got.files, language))
    got = await from(link, "youtube", { language });
  const lines = readCaptions(captionsIn(got.files, language) ?? "");
  if (!lines.length)
    throw new Error("YouTube did not give the captions. Try again later.");
  return fromYouTube(video, lines);
}
async function yle(link) {
  const { files } = await from(link, "yle");
  const found = files.filter((one) => /\.(srt|vtt)$/i.test(one.name));
  const own = new URL(link.address).hostname.startsWith("arenan") ? /\.(swe|sv)\.\w+$/ : /\.(fin|fi)\.\w+$/;
  const best = found.find((one) => own.test(one.name)) ?? found[0];
  const lines = readSubtitles(best?.text ?? "");
  if (!best || !lines.length)
    throw new Error("This programme has no subtitles.");
  const title = titleIn(best.name);
  return { title, text: transcript({ title, by: "Yle Areena", address: link.address }, lines) };
}
var read = async (link) => {
  const what = videoAt(link.address);
  return !what || !link.may.includes(what) ? undefined : what === "yle" ? yle(link) : youtube(link);
};
var read_default = read;
export {
  read_default as default
};
