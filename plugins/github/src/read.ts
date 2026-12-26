import type { LinkReader } from "../../../src/plugin-api.ts";
import { type Comment, type File, type Place, placeOf, readComments, readFiles, readPrinted, readThing } from "./github.ts";
import { readReadme, readRepo, repoOf, textOfRepo } from "./repo.ts";
import { textOf } from "./text.ts";

type Link = Parameters<LinkReader>[0];
const EACH = 100; // as in plugin.json
const MOST_PAGES = 5;

/** The first two pages and the last three when there are too many: the start says what it is about, and the end how it stands. */
export function pagesOf(count: number): number[] {
  const last = Math.ceil(count / EACH);
  return last <= MOST_PAGES ? Array.from({ length: last }, (_, at) => at + 1) : [1, 2, last - 2, last - 1, last];
}

async function fromWeb({ ask, may }: Link, place: Place): Promise<{ title: string; text: string }> {
  const { owner, repo, number } = place;
  const get = async (what: string, values: Record<string, string>) => {
    const answer = await ask(what, { owner, repo, number, ...values });
    if (!("json" in answer)) throw new Error("GitHub sent something else than expected.");
    return answer.json;
  };
  let thing = readThing(await get("item", { kind: place.kind }), place.kind);
  // Issues and pull requests share their numbers, and GitHub leads from one address to the other.
  if (thing?.isPull) {
    place = { ...place, kind: "pulls" };
    thing = readThing(await get("item", { kind: place.kind }), place.kind);
  }
  if (!thing) throw new Error("GitHub sent something else than expected.");
  const missing: string[] = [];
  /** One part is not worth losing the rest for. */
  const part = async (name: string, kind: string, part: string, count: number, most = MOST_PAGES): Promise<unknown[]> => {
    if (!count) return [];
    if (!may.includes("parts")) return missing.push(`${name}, which are not allowed in Settings`), [];
    const pages = pagesOf(count).slice(0, most);
    const found: unknown[] = [];
    let failed = 0;
    for (const page of pages) {
      try {
        const got = await get("parts", { kind, part, page: String(page) });
        if (Array.isArray(got)) found.push(...got);
        else failed++;
      } catch {
        failed++;
      }
    }
    const last = Math.ceil(count / EACH);
    if (failed) missing.push(`some of ${name}, which GitHub did not give`);
    if (last > pages.length) missing.push(`about ${(last - pages.length) * EACH} of ${name} ${most < MOST_PAGES ? "at the end" : "in the middle"}`);
    return found;
  };
  const { pull } = thing;
  const comments: Comment[] = readComments(await part("the comments", place.kind === "pulls" ? "issues" : place.kind, "comments", thing.comments ?? 0));
  let files: File[] = [];
  if (pull) {
    // GitHub does not say how many reviews there are.
    const reviews = readComments(await part("the reviews", "pulls", "reviews", 1));
    if (reviews.length >= EACH) missing.push(`reviews after the first ${EACH}`);
    comments.push(...reviews, ...readComments(await part("the notes on the code", "pulls", "comments", pull.notes)));
    files = readFiles(await part("the names of the changed files", "pulls", "files", pull.files, 3));
  }
  return textOf(place, thing, comments, files, missing);
}

async function fromProgram({ ask }: Link, place: Place): Promise<{ title: string; text: string }> {
  const answer = await ask(place.kind === "pulls" ? "pull" : "issue");
  const got = "printed" in answer ? readPrinted(answer.printed, place.kind) : undefined;
  if (!got) throw new Error("gh could not read this. You may not have access to it, or gh may be too old.");
  return textOf(place, got.thing, got.comments, got.files, place.kind === "pulls" ? ["notes on single lines of code, which gh does not give"] : []);
}

async function fromRepo({ ask }: Link, may: string[], where: { owner: string; repo: string }) {
  const get = async (what: string) => {
    const answer = await ask(what, where);
    return "json" in answer ? answer.json : undefined;
  };
  let raw: unknown;
  try {
    raw = await get("repo");
  } catch (error) {
    const why = error instanceof Error ? error.message : "It did not work.";
    if (/\((404|410)\)/.test(why)) throw new Error("GitHub has no such repository for everyone. Private ones cannot be read.");
    throw new Error(/\((403|429)\)/.test(why) ? "GitHub answers only some questions an hour without a sign-in. Try again later." : why);
  }
  const repo = readRepo(raw);
  if (!repo) throw new Error("GitHub sent something else than expected.");
  if (!may.includes("readme")) return textOfRepo(repo, { missing: "The README was not looked for, because that is not allowed in Settings." });
  const readme = await get("readme").then(readReadme, (error) => ({ missing: /\(404\)/.test(String(error)) ? "There is no README." : "The README could not be fetched." }));
  return textOfRepo(repo, readme);
}

const read: LinkReader = async (link) => {
  const { may, types = [] } = link;
  const repo = repoOf(link.address);
  if (repo) return types.includes("repo") && may.includes("repo") ? fromRepo(link, may, repo) : undefined;
  const place = placeOf(link.address);
  if (!place || !types.includes("talk")) return undefined;
  const program = place.kind !== "discussions" && link.may.includes(place.kind === "pulls" ? "pull" : "issue");
  if (!link.may.includes("item")) return program ? fromProgram(link, place) : undefined;
  let problem: unknown;
  try {
    return await fromWeb(link, place);
  } catch (error) {
    problem = error;
  }
  const why = problem instanceof Error ? problem.message : "It did not work.";
  // GitHub says of a private one that it is not there.
  const hidden = /\((404|410)\)/.test(why);
  if (program) {
    try {
      return await fromProgram(link, place);
    } catch (error) {
      if (hidden) throw new Error("GitHub has no such page for everyone, and gh could not read it either. It may be gone, or gh is not signed in to an account that may see it.");
      throw error;
    }
  }
  if (hidden) throw new Error(`GitHub has no such page for everyone. ${place.kind === "discussions" ? "Private discussions cannot be read." : "If it is private, install GitHub's program gh and sign in to it."}`);
  if (/\((403|429)\)/.test(why)) throw new Error(`GitHub answers only some questions an hour without a sign-in. Try again later${place.kind === "discussions" ? "." : ", or install GitHub's program gh and sign in to it."}`);
  throw new Error(why);
};
export default read;
