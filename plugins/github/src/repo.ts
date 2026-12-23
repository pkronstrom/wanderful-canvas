// The front page of a repository: its facts, and its README as text.
import type { LinkText } from "../../../src/plugin-api.ts";
import { day, isObject, list } from "./github.ts";
import { oneLine, plain, quote, visible } from "./words.ts";

/** First steps of addresses that are pages of GitHub itself, and nobody's name. */
const NOT_PEOPLE = new Set("about account apps codespaces collections contact customer-stories dashboard enterprise events explore features issues join login logout marketplace new notifications orgs organizations pricing pulls readme resources search security sessions settings signup site solutions sponsors stars team topics trending users watching".split(" "));

export function repoOf(address: string): { owner: string; repo: string } | undefined {
  const { hostname, pathname } = new URL(address);
  if (!/^(www\.)?github\.com$/.test(hostname)) return undefined;
  const [, owner, name] = /^\/([\w-]+)\/([\w.-]+)\/?$/.exec(pathname) ?? [];
  const repo = name?.replace(/\.git$/, "");
  return owner && repo && !/^\.+$/.test(repo) && !NOT_PEOPLE.has(owner.toLowerCase()) ? { owner, repo } : undefined;
}

export type Repo = { name: string; about: string; stars: number; forks: number; language: string; licence: string; changed: string; home: string; topics: string[]; state: string };
const words = (value: unknown) => (typeof value === "string" ? oneLine(visible(value)) : "");
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

export function readRepo(raw: unknown): Repo | undefined {
  if (!isObject(raw) || !/^[\w-]+\/[\w.-]+$/.test(words(raw.full_name))) return undefined;
  const [licence] = list([raw.license]);
  const home = URL.parse(words(raw.homepage));
  return {
    name: words(raw.full_name), about: words(raw.description), stars: count(raw.stargazers_count), forks: count(raw.forks_count), language: words(raw.language),
    // GitHub's own word for a licence that it does not know.
    licence: licence ? (words(licence.spdx_id) === "NOASSERTION" ? "Not a standard one" : words(licence.spdx_id) || words(licence.name)) : "",
    changed: day(raw.pushed_at), home: home && /^https?:$/.test(home.protocol) ? home.href : "",
    topics: Array.isArray(raw.topics) ? raw.topics.map(words).filter(Boolean).slice(0, 20) : [],
    state: [raw.archived === true && "archived, so nothing changes any more", raw.fork === true && "a copy of another repository"].filter(Boolean).join(", "),
  };
}

export type Readme = { text: string } | { missing: string };
export function readReadme(raw: unknown): Readme {
  if (!isObject(raw) || raw.encoding !== "base64" || typeof raw.content !== "string") return { missing: "The README is too large to be read here." };
  return { text: new TextDecoder().decode(Buffer.from(raw.content, "base64")) };
}

// Not toLocaleString: it can need files of the system that a sealed script cannot read.
export const grouped = (value: number) => String(value).replace(/\B(?=(\d{3})+$)/g, ",");
const MOST_README = 100_000;

export function textOfRepo(repo: Repo, readme: Readme): LinkText {
  const { name, about, stars, forks, language, licence, changed, home, topics, state } = repo;
  const address = `https://github.com/${name}`;
  const facts = [
    { label: "Stars", value: grouped(stars) },
    { label: "Language", value: language },
    { label: "Licence", value: licence || "None named" },
    { label: "Last change", value: changed },
  ].filter(({ value }) => value);
  const lines = [
    `Repository on GitHub${state && `, ${state}`}`,
    about && `What it says of itself: ${plain(about, 1000)}`,
    ...facts.map(({ label, value }) => `${label}: ${plain(value, 100)}`),
    `Forks: ${grouped(forks)}`,
    topics.length && `Topics: ${topics.map((one) => plain(one, 60)).join(", ")}`,
    home && `Home page: ${home}`,
    address,
  ].filter(Boolean);
  const words = "missing" in readme ? readme.missing : quote(readme.text, MOST_README, address);
  return {
    title: name,
    text: `${[`# ${plain(name)}`, lines.map((one) => `- ${one}`).join("\n"), "## README", words].join("\n\n")}\n`,
    card: { title: name, ...(state && { subtitle: state[0]!.toUpperCase() + state.slice(1) }), summary: about, facts, links: home ? [{ label: "Home page", address: home }] : [] },
  };
}
