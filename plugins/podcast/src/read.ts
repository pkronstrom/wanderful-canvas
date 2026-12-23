import type { LinkReader } from "../../../src/plugin-api.ts";
import { type Chapter, type Episode, findSame, type Place, placeOf, readCard, readChapters, readEpisode, readPrinted, textOf } from "./episode.ts";

type Link = Parameters<LinkReader>[0];
const get = async ({ ask }: Link, what: string, values: Record<string, string>): Promise<unknown> => {
  const answer = await ask(what, values);
  if (!("json" in answer)) throw new Error("The answer was of another kind than expected.");
  return answer.json;
};

async function pocketCasts(link: Link, place: Extract<Place, { from: "pocketcasts" }>) {
  const { may } = link;
  let { show, episode: id } = place;
  let found: Episode | undefined;
  // A long link says which show it is, and then this is needed only for the name.
  if (may.includes("link") && place.page && (!show || !may.includes("episode"))) {
    const card = readCard(await get(link, "link", { page: place.page }));
    if (!card) return undefined; // a whole show, or a list
    ({ show, episode: found } = { show: show ?? card.show, episode: card.episode });
  }
  const missing: string[] = [];
  /** What only adds something is not worth losing the rest for. */
  const extra = async <T>(name: string, work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch {
      missing.push(`${name} could not be fetched.`);
      return undefined;
    }
  };
  if (may.includes("episode") && show && id) {
    const values = { show, episode: id };
    found = (found ? await extra("The date and the length", () => get(link, "episode", values)).then((got) => readEpisode(got, values.episode)) : readEpisode(await get(link, "episode", values), values.episode)) ?? found;
    if (!found) throw new Error("Pocket Casts does not know this episode.");
  }
  if (!found) return undefined;
  const { title, show: name } = found;
  if (may.includes("notes")) {
    const known = found;
    const same = await extra("The show notes", async () => findSame(await get(link, "notes", { words: `${title} ${name}`.slice(0, 200) }), known));
    if (same) found = { ...found, notes: same.notes, date: found.date || same.date, length: found.length || same.length };
    else if (!missing.length) missing.push("The show notes were not found.");
  } else missing.push("The show notes were not looked for, because that is not allowed in Settings.");
  let chapters: Chapter[] = [];
  if (may.includes("chapters") && found.hasChapters && show && id) {
    const values = { show, episode: id };
    chapters = (await extra("The chapters", async () => readChapters(await get(link, "chapters", values)))) ?? [];
  }
  return textOf(show && id ? `https://pca.st/episode/${id}` : link.address, found, chapters, { start: place.start, missing });
}

async function apple({ ask, address }: Link, start: number) {
  const answer = await ask("apple");
  const found = "printed" in answer ? readPrinted(answer.printed) : undefined;
  if (!found) throw new Error("yt-dlp could not read this episode. It may be gone, or yt-dlp may be too old.");
  // Items of a list are left with only a few spaces between them.
  found.notes = found.notes.replace(/ {2,}/g, "\n");
  return textOf(address, found, [], { start, missing: found.notes.trim() ? [] : ["There are no show notes."] });
}

const read: LinkReader = async (link) => {
  const place = placeOf(link.address);
  if (!place) return undefined;
  if (place.from === "apple") return link.may.includes("apple") ? apple(link, place.start) : undefined;
  return pocketCasts(link, place);
};
export default read;
