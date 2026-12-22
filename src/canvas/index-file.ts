import type { Canvas } from "../overview.ts";
import type { Exchange, Item } from "../shared.ts";

/** The first line of the index. A file without it is not ours. */
export const MARK = "<!-- Made by Wanderful. Changes to this file are overwritten. -->";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string, length: number) => (text.length > length ? `${text.slice(0, length + 1).replace(/\s\S*$/, "").slice(0, length)}…` : text);
const safe = (text: string) => oneLine(text).replace(/[\\[\]<>*_`#|]/g, "\\$&");
const target = (path: string) => `<${path.replace(/[%<>]/g, (sign) => encodeURIComponent(sign))}>`;
const said = (exchange: Exchange) => exchange.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");

/** Markdown as plain words. */
const plain = (text: string) => oneLine(text.replace(/```[^]*?(```|$)/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*([#>]+|[-*+]|\d+\.)\s+/gm, "").replace(/[*_`|]+/g, ""));

/** What is on the canvas, for reading it in another program. `pathTo` gives where a box's file is from here. */
export function indexOf(canvas: Canvas, pathTo: (item: Item) => string | undefined): string {
  // With one canvas there is nothing to tell apart.
  const where = (tab: string) => (canvas.tabs.length > 1 ? ` · ${safe(canvas.tabs.find((one) => one.id === tab)?.name ?? "")}` : "");
  const hidden = [...canvas.private.values()].reduce((sum, one) => sum + one, 0);
  const boxes = canvas.items.map((item) => {
    const path = item.kind === "link" ? item.text : pathTo(item);
    return `- ${path ? `[${safe(item.title)}](${target(path)})` : safe(item.title)}${where(item.tab)}`;
  });
  const conversations = canvas.conversations.flatMap(({ id, name, tab }) => {
    const answer = canvas.exchanges.findLast((item) => item.conversationId === id && item.closed && said(item).trim());
    if (!canvas.exchanges.some((item) => item.conversationId === id)) return [];
    return [`- ${safe(name)}${where(tab)}${answer ? ` · ${safe(cut(plain(said(answer)), 120))}` : ""}`];
  });
  return [
    MARK, "", `# ${safe(canvas.name)}`,
    ...(boxes.length ? ["", "## Notes and files", "", ...boxes] : []),
    ...(conversations.length ? ["", "## Conversations", "", ...conversations] : []),
    ...(hidden ? ["", `${hidden} hidden`] : []), "",
  ].join("\n");
}

/** A conversation as a document: what was asked and answered, without the steps in between. */
export function transcriptOf(name: string, exchanges: Exchange[]): string {
  const parts = exchanges.filter((item) => item.closed).map((item) => {
    const short = cut(oneLine(item.question), 100);
    const full = short === item.question.trim() ? "" : `${item.question.trim().split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
    return `## ${safe(short)}\n\n${full}${said(item).trim() || "(No answer)"}`;
  });
  return `# ${safe(name)}\n\n${parts.join("\n\n")}\n`;
}
