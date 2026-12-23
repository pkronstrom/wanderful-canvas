import type { PageData } from "./plugin-api.ts";

/** What of a page a plugin may get at most. `text`: characters of all blocks of data together. */
export const PAGE_DATA = { names: 100, name: 80, value: 2000, blocks: 20, text: 500_000, deep: 30 };
/** They stand for a visit or an account, and say nothing about the page. */
const SECRET = /csrf|xsrf|token|nonce|verif|session/i;

/** Whether something is nested so deep that writing it out again could fail. */
function isDeep(value: unknown): boolean {
  let level = [value];
  for (let at = 0; level.length; at++) {
    if (at > PAGE_DATA.deep) return true;
    level = level.flatMap((one) => (typeof one === "object" && one !== null ? Object.values(one) : []));
  }
  return false;
}

/** What a page offers to machines about itself: its title, its `<meta>` and its JSON-LD. The first of each name counts. */
export function dataOf(document: Document): PageData {
  const meta = new Map<string, string>();
  for (const one of document.querySelectorAll("meta[content]")) {
    if (meta.size >= PAGE_DATA.names) break;
    const name = (one.getAttribute("property") || one.getAttribute("name") || one.getAttribute("itemprop") || "").trim().toLowerCase();
    const value = one.getAttribute("content")!.trim();
    if (/^[a-z][\w:.-]*$/.test(name) && name.length <= PAGE_DATA.name && !SECRET.test(name) && value && value.length <= PAGE_DATA.value && !meta.has(name)) meta.set(name, value);
  }
  const data: unknown[] = [];
  let left = PAGE_DATA.text;
  for (const one of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, PAGE_DATA.blocks)) {
    const text = one.textContent ?? "";
    if (text.length > left) continue;
    left -= text.length;
    try {
      const block: unknown = JSON.parse(text);
      if (!isDeep(block)) data.push(block);
    } catch {
      // Broken data is common, and the rest still counts.
    }
  }
  return { title: (document.querySelector("title")?.textContent ?? "").trim().slice(0, PAGE_DATA.value), meta: Object.fromEntries(meta), data };
}

/** Whether these exact words stand in the data. So a plugin can only name what the page itself named, and send nothing along. */
export const isIn = (data: PageData, words: string): boolean => !!words && JSON.stringify(data).includes(JSON.stringify(words));
