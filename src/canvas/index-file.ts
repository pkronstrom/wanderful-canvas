import type { Canvas } from "../overview.ts";
import type { Item } from "../shared.ts";
import { cut, oneLine, safe, said, target } from "./transcript.ts";

/** The first line of the index. A file without it is not ours. */
export const MARK = "<!-- Made by Wanderful. Changes to this file are overwritten. -->";


/** Markdown as plain words. */
const plain = (text: string) => oneLine(text.replace(/```[^]*?(```|$)/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*([#>]+|[-*+]|\d+\.)\s+/gm, "").replace(/[*_`|]+/g, ""));

/** What is on the canvas, for reading it in another program. `pathTo` gives where a box's file is from here, and `pictureOf` that of a picture of a tab. */
export function indexOf(canvas: Canvas, pathTo: (item: Item) => string | undefined, pictureOf: (tab: string) => string | undefined = () => undefined): string {
  // With one canvas there is nothing to tell apart.
  const many = canvas.tabs.length > 1;
  const level = many ? "###" : "##";
  const lines = canvas.tabs.flatMap(({ id: tab, name }) => {
    const hidden = canvas.private.get(tab);
    const picture = pictureOf(tab);
    const boxes = canvas.items.filter((item) => item.tab === tab).map((item) => {
      const path = item.kind === "link" ? item.text : pathTo(item);
      return `- ${path ? `[${safe(item.title)}](${target(path)})` : safe(item.title)}`;
    });
    const conversations = canvas.conversations.filter((one) => one.tab === tab).flatMap(({ id, name }) => {
      const answer = canvas.exchanges.findLast((item) => item.conversationId === id && item.closed && said(item).trim());
      if (!canvas.exchanges.some((item) => item.conversationId === id)) return [];
      return [`- ${safe(name)}${answer ? ` · ${safe(cut(plain(said(answer)), 120))}` : ""}`];
    });
    return [
      ...(many ? ["", `## ${safe(name)}`] : []),
      ...(picture ? ["", `![${safe(name)}](${target(picture)})`] : []),
      ...(boxes.length ? ["", `${level} Notes and files`, "", ...boxes] : []),
      ...(conversations.length ? ["", `${level} Conversations`, "", ...conversations] : []),
      ...(hidden ? ["", `${hidden} hidden`] : []),
    ];
  });
  return [MARK, "", `# ${safe(canvas.name)}`, ...lines, ""].join("\n");
}
