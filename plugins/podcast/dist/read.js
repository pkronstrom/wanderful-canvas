// @bun
// src/episode.ts
var ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
function placeOf(address) {
  const { hostname, pathname, searchParams } = new URL(address);
  const start = Math.floor(Number(/^\d{1,6}/.exec(searchParams.get("t") ?? "")?.[0] ?? 0));
  if (hostname === "podcasts.apple.com")
    return /^\/([a-z]{2}\/)?podcast\//.test(pathname) && /^\d+$/.test(searchParams.get("i") ?? "") ? { from: "apple", start } : undefined;
  if (hostname === "pca.st") {
    const page = new RegExp(`^/(episode/${ID}|[A-Za-z0-9]{4,12})/?$`).exec(pathname)?.[1];
    return page ? { from: "pocketcasts", page, start, ...page.startsWith("episode/") && { episode: page.slice(8) } } : undefined;
  }
  if (!/^((www|play)\.)?pocketcasts\.com$/.test(hostname))
    return;
  const [, show, episode] = new RegExp(`^/podcasts?/(?:[^/]+/)?(${ID})/(?:[^/]+/)?(${ID})/?$`).exec(pathname) ?? [];
  return show && episode ? { from: "pocketcasts", page: `episode/${episode}`, show, episode, start } : undefined;
}
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var object = (value) => isObject(value) ? value : {};
var list = (value) => Array.isArray(value) ? value.filter(isObject) : [];
var words = (value) => typeof value === "string" ? value : "";
var line = (value) => oneLine(visible(words(value)));
var seconds = (value) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
var day = (value) => /^\d{4}-\d{2}-\d{2}/.exec(words(value))?.[0] ?? "";
var none = { title: "", show: "", by: "", date: "", length: 0, notes: "", sound: "" };
function readCard(raw) {
  const { title, author_name, thumbnail_url } = object(raw);
  const [all, show] = [line(title), line(author_name)];
  if (!show || !all.endsWith(` - ${show}`))
    return;
  const id = new RegExp(`^https://static\\.pocketcasts\\.com/.*/(${ID})\\.\\w+$`).exec(words(thumbnail_url))?.[1];
  return { show: id, episode: { ...none, title: all.slice(0, -show.length - 3), show } };
}
function readEpisode(raw, id) {
  const show = object(object(raw).podcast);
  const one = list(show.episodes).find(({ uuid }) => uuid === id);
  if (!one || !line(one.title))
    return;
  return {
    ...none,
    title: line(one.title),
    show: line(show.title),
    by: line(show.author),
    date: day(one.published),
    length: seconds(one.duration),
    sound: words(one.url)
  };
}
var alike = (a, b) => simple(a) === simple(b) && !!simple(a);
var simple = (text) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function findSame(raw, wanted) {
  const found = list(object(raw).results).map((one) => ({
    ...none,
    title: line(one.trackName),
    show: line(one.collectionName),
    date: day(one.releaseDate),
    length: seconds(one.trackTimeMillis) / 1000,
    notes: words(one.description),
    sound: words(one.episodeUrl)
  }));
  return found.find(({ sound }) => sound && sound === wanted.sound) ?? found.find((one) => alike(one.title, wanted.title) && alike(one.show, wanted.show) && (!wanted.date || one.date === wanted.date)) ?? found.find((one) => alike(one.title, wanted.title) && !!wanted.date && one.date === wanted.date);
}
function readPrinted(printed) {
  let raw;
  try {
    raw = JSON.parse(printed);
  } catch {}
  const { title, series, timestamp, duration, description, url } = object(raw);
  if (!line(title))
    return;
  const at = new Date(seconds(timestamp) * 1000);
  return { ...none, title: line(title), show: line(series), date: seconds(timestamp) && !Number.isNaN(at.getTime()) ? at.toISOString().slice(0, 10) : "", length: seconds(duration), notes: words(description), sound: words(url) };
}
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var visible = (text) => text.replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, `
`).replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "");
var plain = (text) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
var short = (text) => plain(oneLine(visible(text)).slice(0, 300));
var clock = (time) => {
  const at = Math.floor(time), pad = (value) => String(value).padStart(2, "0");
  return at >= 3600 ? `${Math.floor(at / 3600)}:${pad(Math.floor(at / 60) % 60)}:${pad(at % 60)}` : `${Math.floor(at / 60)}:${pad(at % 60)}`;
};
var MOST_NOTES = 30000;
var ALWAYS_THERE = /^\s*(?:Hosted by Simplecast, an AdsWizz company\. See (?:https?:\/\/)?pcm\.adswizz\.com for information about our collection and use of personal data for advertising\.|Learn more about your ad choices\. Visit (?:https?:\/\/)?(?:www\.)?(?:megaphone\.fm\/adchoices|podcastchoices\.com\/adchoices)|(?:Hosted on Acast\. )?See (?:https?:\/\/)?(?:www\.)?acast\.com\/privacy for more information\.)\s*$/gim;
function quoted(notes) {
  const all = visible(notes).replace(ALWAYS_THERE, "");
  const left = all !== visible(notes);
  const tidy = all.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, `

`).trim();
  return [
    tidy.slice(0, MOST_NOTES).split(`
`).map((one) => one ? `> ${plain(one)}` : ">").join(`
`),
    ...tidy.length > MOST_NOTES ? [`(Cut here. ${tidy.length - MOST_NOTES} more characters were left out.)`] : [],
    ...left ? ["(A standard line about advertising was left out.)"] : []
  ].join(`

`);
}
var isWeb = (address) => /^https?:$/.test(URL.parse(address)?.protocol ?? "");
var firstOf = (notes) => oneLine(visible(notes).replace(ALWAYS_THERE, "")).slice(0, 1000);
function cardOf({ title, show, by, date, length, notes }, { start, cover, page }) {
  const maker = by && by !== show ? by : "";
  return {
    title,
    subtitle: [show, maker && `by ${maker}`].filter(Boolean).join(", "),
    facts: [
      ...date ? [{ label: "Published", value: date }] : [],
      ...length ? [{ label: "Length", value: clock(length) }] : [],
      ...start ? [{ label: "The link leads to", value: clock(start) }] : []
    ],
    summary: firstOf(notes),
    links: [{ label: "Open the episode", address: page }],
    ...cover && { picture: { want: "cover", values: { show: cover } } }
  };
}
function textOf(address, episode, more) {
  const { title, show, by, date, length, notes, sound } = episode;
  const facts = [
    `Podcast episode${show ? ` of ${short(show)}` : ""}${by && by !== show ? `, by ${short(by)}` : ""}`,
    [date && `Published on ${date}`, length && `${clock(length)} long`].filter(Boolean).join(" \xB7 "),
    address,
    more.start && `The link leads to ${clock(more.start)}`,
    isWeb(sound) ? "All that is said in it is in the part \u201CWhat is said\u201D at the end. Without that part it is not here: the user can make it with \u201CTranscribe\u201D in the box, and an agent can ask for it." : "What is said in it is not here.",
    ...more.missing
  ].filter(Boolean);
  const parts = [
    ...notes.trim() ? ["## Show notes", quoted(notes)] : []
  ];
  return { title: show ? `${title} (${show})` : title, text: `${[`# ${short(title)}`, facts.join(`
`), ...parts].join(`

`)}
`, card: cardOf(episode, { ...more, page: address }), ...isWeb(sound) && { sound: { want: "sound", values: { address: sound }, ...length && { length } } } };
}

// src/read.ts
var get = async ({ ask }, what, values) => {
  const answer = await ask(what, values);
  if (!("json" in answer))
    throw new Error("The answer was of another kind than expected.");
  return answer.json;
};
async function pocketCasts(link, place) {
  const { may } = link;
  let { show, episode: id } = place;
  let found;
  if (may.includes("link") && place.page && (!show || !may.includes("episode"))) {
    const card = readCard(await get(link, "link", { page: place.page }));
    if (!card)
      return;
    ({ show, episode: found } = { show: show ?? card.show, episode: card.episode });
  }
  const missing = [];
  const extra = async (name2, work) => {
    try {
      return await work();
    } catch {
      missing.push(`${name2} could not be fetched.`);
      return;
    }
  };
  if (may.includes("episode") && show && id) {
    const values = { show, episode: id };
    found = (found ? await extra("The date and the length", () => get(link, "episode", values)).then((got) => readEpisode(got, values.episode)) : readEpisode(await get(link, "episode", values), values.episode)) ?? found;
    if (!found)
      throw new Error("Pocket Casts does not know this episode.");
  }
  if (!found)
    return;
  const { title, show: name } = found;
  if (may.includes("notes")) {
    const known = found;
    const same = await extra("The show notes", async () => findSame(await get(link, "notes", { words: `${title} ${name}`.slice(0, 200) }), known));
    if (same)
      found = { ...found, notes: same.notes, date: found.date || same.date, length: found.length || same.length, sound: found.sound || same.sound };
    else if (!missing.length)
      missing.push("The show notes were not found.");
  } else
    missing.push("The show notes were not looked for, because that is not allowed in Settings.");
  return textOf(show && id ? `https://pca.st/episode/${id}` : link.address, found, { start: place.start, missing, ...show && may.includes("cover") && { cover: show } });
}
async function apple({ ask, address }, start) {
  const answer = await ask("apple");
  const found = "printed" in answer ? readPrinted(answer.printed) : undefined;
  if (!found)
    throw new Error("yt-dlp could not read this episode. It may be gone, or yt-dlp may be too old.");
  found.notes = found.notes.replace(/ {2,}/g, `
`);
  return textOf(address, found, { start, missing: found.notes.trim() ? [] : ["There are no show notes."] });
}
var read = async (link) => {
  const place = placeOf(link.address);
  if (!place)
    return;
  if (place.from === "apple")
    return link.may.includes("apple") ? apple(link, place.start) : undefined;
  return pocketCasts(link, place);
};
var read_default = read;
export {
  read_default as default
};
