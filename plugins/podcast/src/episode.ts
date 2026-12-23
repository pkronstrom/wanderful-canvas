import type { Card, LinkText } from "../../../src/plugin-api.ts";

// What an episode is, as Pocket Casts and Apple tell it, and the text that is made of it.

export type Episode = {
  title: string; show: string; by: string; date: string;
  /** In seconds. 0: not known. */
  length: number;
  notes: string;
  /** Where the sound is. It says for certain whether two services mean the same episode. */
  sound: string;
};
/** `start`: where in the episode the link leads. */
export type Place = { from: "pocketcasts"; page?: string; show?: string; episode?: string; start: number } | { from: "apple"; start: number };

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Nothing for links to a whole show, a list or the front page. A short link does not say what it leads to. */
export function placeOf(address: string): Place | undefined {
  const { hostname, pathname, searchParams } = new URL(address);
  const start = Math.floor(Number(/^\d{1,6}/.exec(searchParams.get("t") ?? "")?.[0] ?? 0));
  if (hostname === "podcasts.apple.com") return /^\/([a-z]{2}\/)?podcast\//.test(pathname) && /^\d+$/.test(searchParams.get("i") ?? "") ? { from: "apple", start } : undefined;
  if (hostname === "pca.st") {
    const page = new RegExp(`^/(episode/${ID}|[A-Za-z0-9]{4,12})/?$`).exec(pathname)?.[1];
    return page ? { from: "pocketcasts", page, start, ...(page.startsWith("episode/") && { episode: page.slice(8) }) } : undefined;
  }
  if (!/^((www|play)\.)?pocketcasts\.com$/.test(hostname)) return undefined;
  const [, show, episode] = new RegExp(`^/podcasts?/(?:[^/]+/)?(${ID})/(?:[^/]+/)?(${ID})/?$`).exec(pathname) ?? [];
  return show && episode ? { from: "pocketcasts", page: `episode/${episode}`, show, episode, start } : undefined;
}

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown): Raw => (isObject(value) ? value : {});
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);
const words = (value: unknown) => (typeof value === "string" ? value : "");
const line = (value: unknown) => oneLine(visible(words(value)));
const seconds = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
const day = (value: unknown) => /^\d{4}-\d{2}-\d{2}/.exec(words(value))?.[0] ?? "";
const none = { title: "", show: "", by: "", date: "", length: 0, notes: "", sound: "" };

/** The card that Pocket Casts gives for a shared link. Its name is "episode - show", and that of a whole show only "show". */
export function readCard(raw: unknown): { show?: string; episode: Episode } | undefined {
  const { title, author_name, thumbnail_url } = object(raw);
  const [all, show] = [line(title), line(author_name)];
  if (!show || !all.endsWith(` - ${show}`)) return undefined;
  // The only place where the card says which show it is, as a number.
  const id = new RegExp(`^https://static\\.pocketcasts\\.com/.*/(${ID})\\.\\w+$`).exec(words(thumbnail_url))?.[1];
  return { show: id, episode: { ...none, title: all.slice(0, -show.length - 3), show } };
}

export function readEpisode(raw: unknown, id: string): Episode | undefined {
  const show = object(object(raw).podcast);
  const one = list(show.episodes).find(({ uuid }) => uuid === id);
  if (!one || !line(one.title)) return undefined;
  return {
    ...none, title: line(one.title), show: line(show.title), by: line(show.author), date: day(one.published), length: seconds(one.duration), sound: words(one.url),
  };
}

const alike = (a: string, b: string) => simple(a) === simple(b) && !!simple(a);
// Not "NFKC": it needs a file of the system that a sealed script cannot read, and ends the script.
const simple = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The same episode among those that Apple found. The name alone is not enough: many shows have a "Trailer". */
export function findSame(raw: unknown, wanted: Episode): Episode | undefined {
  const found = list(object(raw).results).map((one): Episode => ({
    ...none, title: line(one.trackName), show: line(one.collectionName), date: day(one.releaseDate), length: seconds(one.trackTimeMillis) / 1000, notes: words(one.description), sound: words(one.episodeUrl),
  }));
  return found.find(({ sound }) => sound && sound === wanted.sound)
    ?? found.find((one) => alike(one.title, wanted.title) && alike(one.show, wanted.show) && (!wanted.date || one.date === wanted.date))
    ?? found.find((one) => alike(one.title, wanted.title) && !!wanted.date && one.date === wanted.date);
}

/** What yt-dlp prints about an episode in Apple Podcasts. */
export function readPrinted(printed: string): Episode | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(printed);
  } catch {}
  const { title, series, timestamp, duration, description, url } = object(raw);
  if (!line(title)) return undefined;
  const at = new Date(seconds(timestamp) * 1000);
  return { ...none, title: line(title), show: line(series), date: seconds(timestamp) && !Number.isNaN(at.getTime()) ? at.toISOString().slice(0, 10) : "", length: seconds(duration), notes: words(description), sound: words(url) };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** Only one kind of line end, and no signs that cannot be seen or that turn the text around. */
const visible = (text: string) => text.replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, "\n").replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "");
/** Words from outside, so that they are not taken for Markdown. */
const plain = (text: string) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
const short = (text: string) => plain(oneLine(visible(text)).slice(0, 300));
export const clock = (time: number) => {
  const at = Math.floor(time), pad = (value: number) => String(value).padStart(2, "0");
  return at >= 3600 ? `${Math.floor(at / 3600)}:${pad(Math.floor(at / 60) % 60)}:${pad(at % 60)}` : `${Math.floor(at / 60)}:${pad(at % 60)}`;
};

const MOST_NOTES = 30_000;
/** What the companies that store podcasts put under every episode. Only their own exact words: anything else may matter. */
const ALWAYS_THERE = /^\s*(?:Hosted by Simplecast, an AdsWizz company\. See (?:https?:\/\/)?pcm\.adswizz\.com for information about our collection and use of personal data for advertising\.|Learn more about your ad choices\. Visit (?:https?:\/\/)?(?:www\.)?(?:megaphone\.fm\/adchoices|podcastchoices\.com\/adchoices)|(?:Hosted on Acast\. )?See (?:https?:\/\/)?(?:www\.)?acast\.com\/privacy for more information\.)\s*$/gim;

/** As a quote: with a sign before each line, nothing in it can pass for a heading of ours. */
function quoted(notes: string): string {
  const all = visible(notes).replace(ALWAYS_THERE, "");
  const left = all !== visible(notes);
  const tidy = all.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return [
    tidy.slice(0, MOST_NOTES).split("\n").map((one) => (one ? `> ${plain(one)}` : ">")).join("\n"),
    ...(tidy.length > MOST_NOTES ? [`(Cut here. ${tidy.length - MOST_NOTES} more characters were left out.)`] : []),
    ...(left ? ["(A standard line about advertising was left out.)"] : []),
  ].join("\n\n");
}

/** Only an address on the web. Wanderful checks what is behind it when the user wants it. */
const isWeb = (address: string) => /^https?:$/.test(URL.parse(address)?.protocol ?? "");

/** Its first words are enough for a card. Wanderful cuts them to fit. */
const firstOf = (notes: string) => oneLine(visible(notes).replace(ALWAYS_THERE, "")).slice(0, 1000);

/** What the user sees in the box. */
function cardOf({ title, show, by, date, length, notes }: Episode, { start, cover, page }: { start: number; cover?: string; page: string }): Card {
  const maker = by && by !== show ? by : "";
  return {
    title, subtitle: [show, maker && `by ${maker}`].filter(Boolean).join(", "),
    facts: [
      ...(date ? [{ label: "Published", value: date }] : []),
      ...(length ? [{ label: "Length", value: clock(length) }] : []),
      ...(start ? [{ label: "The link leads to", value: clock(start) }] : []),
    ],
    summary: firstOf(notes), links: [{ label: "Open the episode", address: page }],
    ...(cover && { picture: { want: "cover", values: { show: cover } } }),
  };
}

/** The facts first, because an agent gets the start of a text and its headings before the rest. */
export function textOf(address: string, episode: Episode, more: { start: number; missing: string[]; /** The show whose cover can be asked for. */ cover?: string }): LinkText {
  const { title, show, by, date, length, notes, sound } = episode;
  const facts = [
    `Podcast episode${show ? ` of ${short(show)}` : ""}${by && by !== show ? `, by ${short(by)}` : ""}`,
    [date && `Published on ${date}`, length && `${clock(length)} long`].filter(Boolean).join(" · "),
    address,
    more.start && `The link leads to ${clock(more.start)}`,
    // Pocket Casts makes transcripts and chapters for some, but only for those who pay, so they are not pointed to.
    // It stays true when the text of the sound comes below.
    isWeb(sound) ? "All that is said in it is in the part “What is said” at the end. Without that part it is not here: the user can make it with “Transcribe” in the box, and an agent can ask for it." : "What is said in it is not here.",
    ...more.missing,
  ].filter(Boolean);
  const parts = [
    ...(notes.trim() ? ["## Show notes", quoted(notes)] : []),
  ];
  return { title: show ? `${title} (${show})` : title, text: `${[`# ${short(title)}`, facts.join("\n"), ...parts].join("\n\n")}\n`, card: cardOf(episode, { ...more, page: address }), ...(isWeb(sound) && { sound: { want: "sound", values: { address: sound }, ...(length && { length }) } }) };
}
