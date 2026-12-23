// Any other web page, as it describes itself for link previews and search engines.
import type { LinkText } from "../../../src/plugin-api.ts";
import { isObject, line, list, object, type Raw, words } from "./words.ts";

/** A card shows about two lines beside the picture. All of it is in the text of the page. */
const MOST = 120;
const cut = (text: string) => (text.length > MOST ? `${text.slice(0, MOST).replace(/[\s,.;:–—-]+\S*$/, "")}…` : text);
/** Some pages put tags into their description, or write its signs twice in code. */
const SIGNS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#039": "'", "#x27": "'" };
const clean = (value: unknown) => line(words(value).slice(0, 5000).replace(/<\/?[a-z][^<>]*>/gi, " ").replace(/&(\w+|#\w+);/g, (all, name: string) => (Object.hasOwn(SIGNS, name.toLowerCase()) ? SIGNS[name.toLowerCase()]! : all)));

/** What a page can be about. Others in the same data are its publisher, its menu or its search. */
const ABOUT = /(Article|Posting|Product|Page|Recipe|Event|Course|Book|Movie|Series|Video|VideoObject|Application|Dataset|Place|Restaurant)$/;
function aboutOf(data: unknown): Raw {
  const all = (Array.isArray(data) ? data : []).flatMap((block) => (Array.isArray(block) ? block : [block, ...list(object(block)["@graph"])])).filter(isObject);
  return all.find((one) => [one["@type"]].flat().some((type) => ABOUT.test(words(type)))) ?? {};
}
/** An address as it stands in the data, because only such a one is fetched. */
const pictureIn = (value: unknown): string => {
  const [one] = [value].flat();
  return words(one) || words(object(one).url) || words(object(one).contentUrl);
};

/** `want`: the name of what gives the page. Nothing when the page says too little for a card. */
export function previewOf(raw: unknown, want: string): LinkText | undefined {
  const { title: name, meta: named, data } = object(raw);
  const [meta, about] = [object(named), aboutOf(data)];
  const first = (...all: unknown[]) => all.map(clean).find(Boolean) ?? "";
  const title = first(meta["og:title"], meta["twitter:title"], about.headline, about.name, name);
  const says = first(meta["og:description"], meta["twitter:description"], meta.description, about.description);
  // Shops often begin with the whole name again. A short name can be the start of a sentence.
  const description = cut(says === title ? "" : title.length >= 20 && says.startsWith(`${title} `) ? says.slice(title.length).trim() : says);
  const picture = [meta["og:image:secure_url"], meta["og:image"], meta["og:image:url"], meta["twitter:image"], meta["twitter:image:src"], pictureIn(about.image)].map(words).find(Boolean);
  if (!title || (!description && !picture)) return undefined;
  // Without a text of its own: agents get the one that Wanderful finds in the page.
  return { title, text: "", card: { title, facts: [], ...(description && { subtitle: description }), ...(picture && { picture: { want, values: { address: picture } } }) } };
}
