import type { Board, BoardBox, Made } from "../../../src/plugin-api.ts";
import { leadsTo, outlineOf } from "./outline.ts";
import { bodyOf, isWeb } from "./text.ts";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const plain = (text: string) => oneLine(text).replace(/[\\[\]<>*_`#|~]/g, "\\$&");
const target = (path: string) => `<${path.replace(/[<>\\]/g, (sign) => encodeURIComponent(sign))}>`;
const block = (text: string) => { const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([one]) => one.length + 1))); return `${fence}\n${text}\n${fence}`; };

/** Headings in a text go below the one that it stands under. What is in a block of code is no heading. */
export function lower(text: string, by: number): string {
  let fence = "";
  return text.split("\n").map((line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = "";
    else if (!fence) return line.replace(/^(#{1,6})(?=\s)/, (signs) => "#".repeat(Math.min(6, signs.length + by)));
    return line;
  }).join("\n");
}

function page(board: Board, shown: (box: BoardBox, level: number) => string): string {
  const parts = outlineOf(board).flatMap(({ title, boxes }) => {
    const level = title === undefined ? 2 : 3;
    return [...(title === undefined ? [] : [`## ${plain(title)}`]), ...boxes.flatMap((box) => {
      const lines = leadsTo(board, box.id).map(({ says, title }) => `- ${plain(says)}: ${plain(title)}`);
      return [`${"#".repeat(level)} ${plain(box.title)}`, shown(box, level), lines.join("\n")];
    })];
  });
  return `${[`# ${plain(board.name)}`, ...parts].filter(Boolean).join("\n\n")}\n`;
}

/** The whole canvas as one text. */
export const markdownOf = (board: Board): string => page(board, (box, level) => {
  const text = bodyOf(box);
  if (box.kind === "note" || box.kind === "conversation") return lower(text, level);
  if (box.address) return isWeb(box.address) ? target(box.address) : plain(box.address);
  return [box.path && `File: ${plain(box.path)}`, text && block(text)].filter(Boolean).join("\n\n");
});

/** Names that are the same on some computers. */
const same = (name: string) => name.normalize("NFC").toLowerCase();
/** A place for each box in the archive: where it is in the folder, so that links between notes go on working. And one for the page that leads to them. */
function places(board: Board): { paths: Map<string, string>; index: string } {
  const taken = new Set<string>();
  const free = (path: string) => {
    const [, stem, end] = /^(.*?)(\.[^./]*)?$/s.exec(path)!;
    for (let number = 1; ; number++) {
      const wanted = number === 1 ? path : `${stem} ${number}${end ?? ""}`;
      if (!taken.has(same(wanted))) return taken.add(same(wanted)), wanted;
    }
  };
  const named = (title: string, end: string) => `${[...oneLine(title.replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, " "))].slice(0, 80).join("").replace(/^[. ]+|[. ]+$/g, "") || "Untitled"}${end}`;
  const paths = new Map(board.boxes.flatMap((box) => {
    const isText = box.kind === "note" || box.kind === "conversation";
    if (!isText && !box.path) return [];
    const inside = box.path && !/(^|\/)\.|\\/.test(box.path) ? box.path : `${box.kind === "conversation" ? "conversations/" : isText ? "" : "files/"}${named(box.path?.split("/").at(-1) ?? box.title, "").replace(isText ? /\.md$/i : /$^/, "")}${isText ? ".md" : ""}`;
    return [[box.id, free(inside)] as const];
  }));
  return { paths, index: free(named(board.name, ".md")) };
}

/** A folder to unpack: one page that leads to everything, notes and conversations as they are, and all files. */
export function archiveOf(board: Board): Made {
  const { paths, index } = places(board);
  const isText = ({ kind }: BoardBox) => kind === "note" || kind === "conversation";
  const text = page(board, (box) => {
    const path = paths.get(box.id);
    if (box.address) return isWeb(box.address) ? target(box.address) : plain(box.address);
    return path ? `${box.mime?.startsWith("image/") ? "!" : ""}[${plain(path)}](${target(path)})` : "";
  });
  return { files: [{ name: index, text }, ...board.boxes.flatMap((box) => { const path = paths.get(box.id); return !path ? [] : [isText(box) ? { name: path, text: box.text ?? "" } : { name: path, box: box.id }]; })] };
}
