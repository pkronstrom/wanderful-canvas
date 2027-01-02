import { shortId } from "./items.ts";
import { nameFor } from "./names.ts";
import { badgesOf, type Canvas, endIn, leadsTo, relationLine } from "./overview.ts";
import type { Exchange, Item } from "./shared.ts";

/** The note a scratch canvas starts with. Its id follows from the canvas, so it is known later what was there at the start. */
export const briefOf = (tab: string) => `${tab}-brief`;

/** Who a box is from. It decides whether its words count as the user's. */
export const byWhom = (item: Item) =>
  item.outside === "added" ? "added by an agent in another program" : item.outside === "folder" ? "from a file that appeared in the folder, by the user or another program" : `${item.madeBy ? "made by an agent" : "added by the user"}${item.outside ? ", changed by an agent in another program" : ""}`;

const line = (text: string, length: number) => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > length ? `${one.slice(0, length)}…` : one;
};
const said = (exchange: Exchange) => exchange.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" ");
const STATE: Partial<Record<Exchange["state"], string>> = { queued: "working", running: "working", waiting: "waits for the user", held: "waits for the user", failed: "failed", stopped: "stopped" };

type Branch = { text: string[]; below: Branch[] };
const draw = (branches: Branch[], pad = ""): string[] =>
  branches.flatMap(({ text, below }, index) => {
    const last = index === branches.length - 1;
    const [own, next] = last ? ["└─ ", "   "] : ["├─ ", "│  "];
    return [`${pad}${own}${text[0]}`, ...text.slice(1).map((more) => `${pad}${next}${below.length ? "│  " : "   "}${more}`), ...draw(below, pad + next)];
  });

/**
 * One canvas for an agent outside the app: conversations by how they branched, each with what came of it.
 * `all`: also what was there from the start. Without it, only what the user and the agents did since.
 */
export function treeOf(canvas: Canvas, tab: string, all: boolean): string {
  const asked = (id: string) => canvas.exchanges.filter((one) => one.conversationId === id).sort((a, b) => a.number - b.number);
  const conversations = canvas.conversations.filter((one) => one.tab === tab && (all || asked(one.id).length));
  const here = new Set(conversations.map((one) => one.id));
  const items = canvas.items.filter((one) => one.tab === tab && (all || one.id !== briefOf(tab) || one.version > 1));
  const madeIn = (item: Item) => item.madeBy && canvas.exchanges.find((one) => one.id === item.madeBy)?.conversationId;
  const home = (item: Item) => [madeIn(item), ...(item.id === briefOf(tab) ? [] : item.attached)].find((id) => id && here.has(id));
  const parent = (from: { exchange: string } | undefined) => {
    const id = from && canvas.exchanges.find((one) => one.id === from.exchange)?.conversationId;
    return id && here.has(id) ? id : undefined;
  };
  const box = (item: Item): Branch => {
    const brief = item.id === briefOf(tab);
    const did = all ? "" : item.version > 1 ? "Revised " : "Added ";
    const about = [brief ? item.outside && "changed by an agent in another program" : byWhom(item), item.pinned && !brief && "pinned by the user", item.suggested && "the agent suggests pinning it", item.colour && `coloured ${item.colour}`].filter(Boolean).join(", ");
    const words = item.kind === "note" ? line(item.text.replace(/^#+\s.*\n/, ""), 200) : item.kind === "link" ? item.text : item.kind === "ref" ? leadsTo(canvas, item) : "";
    return {
      text: [`${did}${brief ? "brief" : item.kind === "ref" ? "reference" : item.kind} ${shortId(item.id)} "${line(nameFor(item.title), 80)}"${about ? ` [${about}]` : ""}`, ...(words ? [words] : []), ...(item.path && item.kind !== "note" ? [`File: ${item.path}`] : [])],
      below: [],
    };
  };
  const branch = (id: string): Branch => {
    const one = conversations.find((it) => it.id === id)!;
    const own = asked(id);
    const state = own.length ? STATE[own.at(-1)!.state] : "nothing asked yet";
    const answer = own.findLast((it) => said(it).trim());
    return {
      text: [
        `Conversation ${shortId(id)} "${line(nameFor(one.name) || "New conversation", 80)}" [${[`${own.length} question${own.length === 1 ? "" : "s"}`, state].filter(Boolean).join(", ")}]`,
        ...(one.from?.quote ? [`About: "${line(one.from.quote, 120)}"`] : []),
        ...(answer ? [`Last answer: ${line(said(answer), 240)}`] : []),
      ],
      below: [...items.filter((item) => home(item) === id).map(box), ...conversations.filter((it) => parent(it.from) === id).map((it) => branch(it.id))],
    };
  };
  const top = [...items.filter((item) => !home(item)).map(box), ...conversations.filter((one) => !parent(one.from)).map((one) => branch(one.id))];
  const hidden = canvas.private.get(tab);
  const shown = new Set([...here, ...items.map((one) => one.id)]);
  // Without the boxes of the start, one that holds only those says nothing.
  const frames = (canvas.framesOn?.(tab) ?? []).map((one) => ({ ...one, boxes: one.boxes.filter((id) => shown.has(id)) })).filter((one) => all || one.boxes.length);
  const relations = (canvas.linesOn?.(tab) ?? []).filter((one) => all || shown.has(one.from) || shown.has(one.to));
  return [
    `${line(canvas.tabs.find((one) => one.id === tab)?.name ?? "", 60)} — ${all ? "everything on it" : "changes since launch"}`,
    ...(!all && canvas.items.some((one) => one.id === briefOf(tab) && one.version === 1) ? [`The brief is as it was at launch: ${shortId(briefOf(tab))}`] : []),
    ...(top.length ? draw(top) : ["(Nothing yet.)"]),
    ...(frames.length ? ["Frames and columns around boxes that belong together:", ...frames.map(({ title, colour, column, boxes }) => `* "${line(nameFor(title), 80)}"${column ? " [column, in this order]" : ""}${colour ? ` [coloured ${colour}]` : ""}: ${boxes.map(shortId).join(", ") || "no listed boxes"}`)] : []),
    ...(relations.length ? ["Lines that say how these relate:", ...relations.map((one) => `* ${relationLine(one, endIn(canvas, tab))}`)] : []),
    ...(all ? badgesOf(canvas, tab) : []),
    ...(hidden ? [`${hidden} more ${hidden === 1 ? "is" : "are"} hidden from agents by the user.`] : []),
  ].join("\n");
}
