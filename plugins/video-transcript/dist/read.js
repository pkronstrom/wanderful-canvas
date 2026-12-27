// @bun
// src/transcript.ts
function videoAt(address) {
  const { hostname, pathname, searchParams } = new URL(address);
  if (vimeoIn(address))
    return "vimeo";
  if (/(^|\.)vimeo\.com$/.test(hostname))
    return;
  if (/^(www\.)?ted\.com$/.test(hostname))
    return /^\/talks\/[a-z0-9_]+\/?$/.test(pathname) ? "captions" : undefined;
  if (hostname === "dai.ly")
    return /^\/[a-z0-9]+\/?$/i.test(pathname) ? "captions" : undefined;
  if (/^(www\.)?dailymotion\.com$/.test(hostname))
    return /^\/video\/[\w-]+\/?$/.test(pathname) ? "captions" : undefined;
  if (/^(areena|arenan)\.yle\.fi$/.test(hostname))
    return /^\/(\w+\/)?1-\d+\/?$/.test(pathname) ? "yle" : undefined;
  const id = /(^|\.)youtu\.be$/.test(hostname) ? pathname.slice(1) : /^\/watch\/?$/.test(pathname) ? searchParams.get("v") : /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(pathname)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? "youtube" : undefined;
}
function vimeoIn(address) {
  const { hostname, pathname, searchParams } = new URL(address);
  if (hostname === "player.vimeo.com")
    return searchParams.has("h") ? undefined : /^\/video\/(\d+)\/?$/.exec(pathname)?.[1];
  return /^(www\.)?vimeo\.com$/.test(hostname) ? /^\/(?:channels\/[\w-]+\/)?(\d+)\/?$/.exec(pathname)?.[1] : undefined;
}
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var plain = (text) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
var base = (language) => language?.split("-")[0];
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var words = (value) => typeof value === "string" ? oneLine(value) : "";
var seconds = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
var chaptersIn = (all) => (Array.isArray(all) ? all : []).flatMap((one) => isObject(one) && words(one.title) ? [{ title: words(one.title).replace(/^<Untitled (Chapter \d+)>$/, "$1"), at: seconds(one.start_time) }] : []).sort((a, b) => a.at - b.at);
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
    chapters: chaptersIn(said.chapters),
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
  const said = about.about && (about.about.length > 1000 ? `${about.about.slice(0, 1000)}\u2026` : about.about);
  const text = [`# ${plain(title)}`, `${by && `${plain(by)}
`}${address}`, ...said ? [`About it: ${plain(said)}`] : []];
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
var captions = (language, heard) => language === undefined ? "It has no captions. All that is said in it is in the part \u201CWhat is said\u201D at the end. Without that part it is not here: the user can make it with \u201CTranscribe\u201D in the box, and an agent can ask for it." : `Captions: ${language.replace(/-orig$/, "")}${heard.includes(language) ? ", made by a machine from the sound. Names and numbers in them can be wrong" : ""}`;
function fromYouTube(video, language, lines) {
  const title = video.title || "YouTube video";
  const by = [[video.channel, video.duration && clock(video.duration)].filter(Boolean).join(" \xB7 "), captions(language, video.heard)].filter(Boolean).join(`
`);
  return { title, text: transcript({ title, by, address: `https://www.youtube.com/watch?v=${video.id}`, chapters: video.chapters, linkTo: (at) => `https://youtu.be/${video.id}?t=${at}` }, lines) };
}
var titleIn = (name) => oneLine(name.replace(/\.(srt|vtt)$/i, "").replace(/\.(fin|swe|smi|[a-z]{2})$/i, "").replace(/[:\s-]*\d{4}-\d{2}-\d{2}T[\d:.-]*$/, "")) || "Yle Areena";
function fromYle(printed, address) {
  let said;
  try {
    said = JSON.parse(printed);
  } catch {}
  const one = Array.isArray(said) && isObject(said[0]) ? said[0] : {};
  const title = words(one.episode_title) || "Yle Areena";
  return { title, text: transcript({ title, by: `Yle Areena
${captions(undefined, []).replace("captions", "subtitles")}`, address, about: words(one.description) }, []) };
}
function readOther(printed) {
  let said;
  try {
    said = JSON.parse(printed);
  } catch {}
  if (!isObject(said) || !words(said.title))
    return;
  const all = isObject(said.subtitles) ? Object.keys(said.subtitles).filter((one) => /^\w[\w.-]*$/.test(one)) : [];
  const heard = all.filter((one) => one.includes("autogen"));
  const [, year, month, day] = /^(\d{4})(\d{2})(\d{2})$/.exec(words(said.upload_date)) ?? [];
  return {
    title: words(said.title),
    by: words(said.uploader),
    date: year ? `${year}-${month}-${day}` : "",
    duration: seconds(said.duration),
    about: words(said.description),
    language: words(said.language) || undefined,
    chapters: chaptersIn(said.chapters),
    written: all.filter((one) => !heard.includes(one)),
    heard
  };
}
var readPieces = (text) => readSubtitles(text.replaceAll(`\r
`, `
`).replace(/\n(?=[\d:]+[.,]\d+[ \t]*-->)/g, `

`));
var PART = 300;
var fiveMinutes = (lines) => {
  const parts = [...new Set(lines.map(({ at }) => Math.floor(at / PART)))].sort((a, b) => a - b);
  return parts.length < 3 ? [] : parts.map((part) => ({ title: `From ${clock(part * PART)}`, at: part * PART }));
};
function fromOther(video, address, language, lines) {
  const { title, by, date, duration, about, heard } = video;
  const facts = [[by, date, duration && clock(duration)].filter(Boolean).join(" \xB7 "), captions(language, heard)].filter(Boolean).join(`
`);
  return { title, text: transcript({ title, by: facts, address, about, chapters: video.chapters.length ? video.chapters : fiveMinutes(lines) }, lines) };
}

// src/read.ts
var from = async ({ ask }, what, values) => {
  const answer = await ask(what, values);
  if (!("files" in answer))
    throw new Error("The answer was of another kind than expected.");
  return answer;
};
var lengthOf = ({ duration }) => duration ? { length: duration } : {};
async function youtube(link) {
  let got = await from(link, "youtube", { language: "en" });
  const video = readVideo(got.printed);
  if (!video)
    throw new Error("yt-dlp could not read this video. It may be private, or yt-dlp may be too old.");
  const language = bestOf(video);
  if (!language)
    return { ...fromYouTube(video, undefined, []), sound: { want: "sound", ...lengthOf(video) } };
  if (!captionsIn(got.files, language))
    got = await from(link, "youtube", { language });
  const lines = readCaptions(captionsIn(got.files, language) ?? "");
  if (!lines.length)
    throw new Error("YouTube did not give the captions. Try again later.");
  return fromYouTube(video, language, lines);
}
async function yle(link) {
  const { files } = await from(link, "yle").catch(() => ({ printed: "", files: [] }));
  const found = files.filter((one) => /\.(srt|vtt)$/i.test(one.name));
  const own = new URL(link.address).hostname.startsWith("arenan") ? /\.(swe|sv)\.\w+$/ : /\.(fin|fi)\.\w+$/;
  const best = found.find((one) => own.test(one.name)) ?? found[0];
  const lines = readSubtitles(best?.text ?? "");
  const sound = { want: "ylesound" };
  if (!best || !lines.length) {
    if (!link.may.includes("yleabout"))
      throw new Error("This programme has no subtitles.");
    return { ...fromYle((await from(link, "yleabout")).printed, link.address), sound };
  }
  const title = titleIn(best.name);
  return { title, text: transcript({ title, by: "Yle Areena", address: link.address }, lines), sound };
}
async function other(link, what) {
  const video = vimeoIn(link.address);
  const ask = (language2) => from(link, what, { language: language2, ...video && { video } });
  const subtitles = (files, language2) => files.find(({ name }) => [`video.${language2}.vtt`, `video.${language2}.srt`].includes(name))?.text;
  let got = await ask("en");
  const about = readOther(got.printed);
  if (!about)
    throw new Error("yt-dlp could not read this video. It may be private, or yt-dlp may be too old.");
  const language = bestOf(about);
  const page = video ? `https://vimeo.com/${video}` : link.address;
  if (!language)
    return { ...fromOther(about, page, undefined, []), sound: { ...video ? { want: "vimeosound", values: { video } } : { want: "sound" }, ...lengthOf(about) } };
  if (subtitles(got.files, language) === undefined)
    got = await ask(language);
  const lines = readPieces(subtitles(got.files, language) ?? "");
  if (!lines.length)
    throw new Error("The captions of this video could not be fetched. Try again later.");
  return fromOther(about, page, language, lines);
}
var read = async (link) => {
  const what = videoAt(link.address);
  return !what || !link.may.includes(what) ? undefined : what === "yle" ? yle(link) : what === "youtube" ? youtube(link) : other(link, what);
};
var read_default = read;
export {
  read_default as default
};
