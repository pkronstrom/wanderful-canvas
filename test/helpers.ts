import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, Exchange, LiveEvent, MapState, Part, Place, Helpers } from "../src/shared.ts";
import { Project } from "../src/runs.ts";
import type { Connections } from "../src/connections/connections.ts";
import type { Hears } from "../src/fetch-text.ts";
import type { Answers } from "../src/services/model-servers.ts";
import type { Skills } from "../src/skills.ts";
import { fakeModels } from "./fake.ts";
import { UserError } from "../src/errors.ts";

// No test asks the real web.
Project.still = async () => { throw new UserError("Not in tests."); };
Project.reader = async () => { throw new UserError("Not in tests."); };
export const real = Project.trash;
Project.hasTrash = true;
Project.trash = async () => { throw new UserError("Not in tests."); };
Project.web = { through: async () => undefined, search: async () => { throw new UserError("Not in tests."); } };

export function folders() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "wanderful-")));
  const root = join(base, "project");
  process.env.WANDERFUL_HOME = join(base, "home");
  process.env.WANDERFUL_CANVASES = join(base, "canvases");
  mkdirSync(root);
  mkdirSync(process.env.WANDERFUL_HOME);
  return { base, root };
}

/** A project with the fake model, and what the page would show. */
export async function openProject(base: string, speed?: number, onFailed?: () => void, place: Place = "contained", summaries?: Helpers, skills?: Skills, hears?: Hears, answers?: Answers, connections?: Connections) {
  const fake = fakeModels(speed);
  const problems: string[] = [];
  const info = { id: "p", name: "project", path: join(base, "project"), openedAt: 0, place };
  const project = await Project.open(info, join(base, "home/projects/p"), fake.models, (message) => problems.push(message), onFailed, async () => summaries, skills, hears, answers, connections);
  const id = await project.conversation(fake.model);
  let map!: MapState;
  const put = <T extends { id: string }>(list: T[], item: T) => {
    const at = list.findIndex((one) => one.id === item.id);
    list[at < 0 ? list.length : at] = structuredClone(item);
  };
  const show = (event: LiveEvent) => {
    if (event.type === "snapshot") map = structuredClone(event);
    else if (event.type === "conversation") put(map.conversations, event.conversation);
    else if (event.type === "item") put(map.items, event.item);
    else if (event.type === "frame") put(map.frames, event.frame);
    else if (event.type === "relations") event.relations.forEach((one) => put(map.relations, one));
    else if (event.type === "badges") map.badges = structuredClone(event.badges);
    else if (event.type === "marks") { for (const mark of event.marks) put(map.marks, mark); map.marks = map.marks.filter((mark) => !mark.removed); }
    else if (event.type === "tabs") map.tabs = structuredClone(event.tabs);
    else if (event.type === "commands") map.commands = event.commands;
    else if (event.type === "layout") for (const node of event.nodes) put(map.layout, node);
    else if (event.type === "exchange") put(map.exchanges, event.exchange);
  };
  project.watch({ send: show, end: () => {} });
  /** The first conversation, or another one. */
  const view = (of = id): { conversation: ConversationInfo & Pick<MapState, "commands">; exchanges: Exchange[] } => ({
    conversation: { ...map.conversations.find((item) => item.id === of)!, commands: map.commands },
    exchanges: map.exchanges.filter((item) => item.conversationId === of),
  });
  const until = async <T>(what: string, find: () => T | undefined | false, limit = 4000): Promise<T> => {
    for (const end = Date.now() + limit; Date.now() < end; await Bun.sleep(15)) {
      const found = find();
      if (found) return found;
    }
    throw new Error(`Timed out: ${what}\n${JSON.stringify(map.exchanges, null, 1)}\n${problems.join("\n")}`);
  };
  const last = () => view().exchanges.at(-1)!;
  type Tool = Extract<Part, { type: "tool" }>;
  return {
    project, id, problems, until, last, fake,
    view,
    map: () => map,
    ask: (question: string) => project.ask(id, crypto.randomUUID(), question),
    do: (...calls: [string, Record<string, unknown>][]) => project.ask(id, crypto.randomUUID(), `DO ${JSON.stringify(calls)}`),
    ended: () => until("the end", () => !["queued", "running", "waiting", "held"].includes(last()?.state) && last()),
    asked: () => until("a question", () => last()?.parts.find((part): part is Tool => part.type === "tool" && !!part.ask)),
    tools: () => last().parts.filter((part): part is Tool => part.type === "tool"),
    answer: () => last().parts.filter((part) => part.type === "text").at(-1)?.text,
  };
}

/** A small PDF with these words on its pages. */
export const pdf = (...pages: string[]) => {
  const parts = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, at) => `${4 + at * 2} 0 R`).join(" ")}]>>`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  pages.forEach((words, at) => {
    const draw = `BT /F1 12 Tf 50 700 Td (${words}) Tj ET`;
    parts.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + at * 2} 0 R>>`, `<</Length ${draw.length}>>stream\n${draw}\nendstream`);
  });
  let text = "%PDF-1.4\n";
  const at = parts.map((part, index) => { const start = text.length; text += `${index + 1} 0 obj${part}endobj\n`; return start; });
  const xref = text.length;
  text += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((one) => `${String(one).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${parts.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(text);
};
