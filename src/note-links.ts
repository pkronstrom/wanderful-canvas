/** Links in notes, `[[Name]]` as Obsidian writes them. Used by the page and the server. */

/** Something that a link can lead to. `path`: its file, whose name counts too, since that is what other programs go by. */
export type Linkable = { id: string; tab: string; title: string; path?: string };
export type Named = { id: string; name: string };
/** One link in a text. `name`: where it leads, without the part of the note after `#`. `says`: what it shows. */
export type NoteLink = { from: number; to: number; name: string; part: string; says: string; as?: string };

const LINK = /(?<!!)\[\[([^[\]|#\n]+)(#[^[\]|\n]*)?(?:\|([^[\]\n]*))?\]\]/g;

/** Where code is, in which nothing is a link. */
function codeIn(text: string): [number, number][] {
  const found: [number, number][] = [];
  let fence: { sign: string; from: number } | undefined;
  let start = 0;
  for (const line of text.split("\n")) {
    const sign = /^\s*(?:>\s*)*(```+|~~~+)/.exec(line)?.[1];
    if (sign && !fence) fence = { sign, from: start };
    else if (fence && sign && sign[0] === fence.sign[0] && sign.length >= fence.sign.length) found.push([fence.from, start + line.length]), (fence = undefined);
    else if (!fence) for (const one of line.matchAll(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g)) found.push([start + one.index, start + one.index + one[0].length]);
    start += line.length + 1;
  }
  if (fence) found.push([fence.from, text.length]);
  return found;
}

export function linksOf(text: string): NoteLink[] {
  if (!text.includes("[[")) return [];
  const code = codeIn(text);
  return [...text.matchAll(LINK)].flatMap((one) => {
    const [whole, name, part = "", as] = one;
    if (!name!.trim() || code.some(([from, to]) => one.index >= from && one.index < to)) return [];
    return [{ from: one.index, to: one.index + whole.length, name: name!.trim(), part, says: as?.trim() || `${name!.trim()}${part}`, as }];
  });
}

/** As a name can stand in a link and in the name of a file. */
const plain = (name: string) => name.normalize("NFC").replace(/[/\\:*?"<>|#^[\]\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. …]+$/g, "");
const keyOf = (name: string) => plain(name.replace(/\.md$/i, "")).toLowerCase();
const stemOf = ({ path }: Linkable) => path?.split("/").at(-1)!.replace(/\.md$/i, "");

/**
 * The box that a name leads to, from a note on `tab`. One whose file has this name comes before one that is only called so,
 * and one on the same canvas before others. `Canvas/Name` is only on that canvas.
 */
export function leadsTo<T extends Linkable>(name: string, tab: string, boxes: readonly T[], tabs: readonly Named[]): T | undefined {
  const find = (wanted: string, among: readonly T[]) => {
    const key = keyOf(wanted);
    if (!key) return undefined;
    const by = (is: (one: T) => boolean) => among.find((one) => one.tab === tab && is(one)) ?? among.find(is);
    return by((one) => keyOf(stemOf(one) ?? "") === key) ?? by((one) => keyOf(one.title) === key);
  };
  const steps = name.split("/");
  const last = steps.pop()!;
  const canvas = steps.length ? keyOf(steps.at(-1)!) : "";
  const on = canvas ? tabs.filter((one) => keyOf(one.name) === canvas).map((one) => one.id) : [];
  return on.length ? find(last, boxes.filter((one) => on.includes(one.tab))) : find(name, boxes);
}

/** What to write in a note on `tab` so that it leads to this box: its name, with its canvas only when it is needed. Nothing when no name does. */
export function nameTo(box: Linkable, tab: string, boxes: readonly Linkable[], tabs: readonly Named[]): string | undefined {
  const canvas = plain(tabs.find((one) => one.id === box.tab)?.name ?? "");
  const names = [stemOf(box) ?? "", box.title].map(plain).filter(Boolean);
  return [...names, ...(canvas ? names.map((one) => `${canvas}/${one}`) : [])].find((one) => leadsTo(one, tab, boxes, tabs)?.id === box.id);
}

/** The text with some of its links leading to another name. `next` gives nothing for those that stay. What a link shows by its own words stays too. */
export function relinked(text: string, next: (link: NoteLink) => string | undefined): string {
  let [made, at] = ["", 0];
  for (const link of linksOf(text)) {
    const name = next(link);
    if (name === undefined || name === link.name) continue;
    made += `${text.slice(at, link.from)}[[${name}${link.part}${link.as === undefined ? "" : `|${link.as}`}]]`;
    at = link.to;
  }
  return made + text.slice(at);
}
