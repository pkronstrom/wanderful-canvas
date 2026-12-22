import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Part, Snapshot } from "../src/shared.ts";
import { Project } from "../src/runs.ts";
import { fakeModels } from "./fake.ts";

export function folders() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "wanderful-")));
  const root = join(base, "project");
  process.env.WANDERFUL_HOME = join(base, "home");
  mkdirSync(root);
  mkdirSync(process.env.WANDERFUL_HOME);
  return { base, root };
}

/** A project with the fake model, and what the page would show. */
export async function openProject(base: string, speed?: number) {
  const fake = fakeModels(speed);
  const problems: string[] = [];
  const info = { id: "p", name: "project", path: join(base, "project"), openedAt: 0 };
  const project = await Project.open(info, join(base, "home/projects/p"), fake.models, (message) => problems.push(message));
  const id = await project.conversation(fake.model);
  let view!: Snapshot;
  project.watch(id, (event) => {
    if (event.type === "snapshot") view = structuredClone(event);
    else if (event.type === "conversation") view.conversation = structuredClone(event.conversation);
    else if (event.type === "exchange") {
      const at = view.exchanges.findIndex((item) => item.id === event.exchange.id);
      view.exchanges[at < 0 ? view.exchanges.length : at] = structuredClone(event.exchange);
    }
  });
  const until = async <T>(what: string, find: () => T | undefined | false, limit = 4000): Promise<T> => {
    for (const end = Date.now() + limit; Date.now() < end; await Bun.sleep(15)) {
      const found = find();
      if (found) return found;
    }
    throw new Error(`Timed out: ${what}\n${JSON.stringify(view.exchanges, null, 1)}\n${problems.join("\n")}`);
  };
  const last = () => view.exchanges.at(-1)!;
  type Tool = Extract<Part, { type: "tool" }>;
  return {
    project, id, problems, until, last, fake,
    view: () => view,
    ask: (question: string) => project.ask(id, crypto.randomUUID(), question),
    do: (...calls: [string, Record<string, unknown>][]) => project.ask(id, crypto.randomUUID(), `DO ${JSON.stringify(calls)}`),
    ended: () => until("the end", () => !["queued", "running", "waiting", "held"].includes(last()?.state) && last()),
    asked: () => until("a question", () => last()?.parts.find((part): part is Tool => part.type === "tool" && !!part.ask)),
    tools: () => last().parts.filter((part): part is Tool => part.type === "tool"),
    answer: () => last().parts.filter((part) => part.type === "text").at(-1)?.text,
  };
}
