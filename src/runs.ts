import { Boxes, MAX_KEPT, readNote } from "./canvas/boxes.ts";
import { around, COLUMN, GRID, grouped, ITEM_WIDTH, type Rect, shift, stack } from "./page/layout.ts";
import { isOnlyAddress } from "./page/links.ts";
import { nameFor } from "./names.ts";
import type { Connections } from "./connections/connections.ts";
import { beside, boardOf, framed, inside, othersOf, roomFor, type Side, SIDES, type Spots, spots } from "./board.ts";
import type { Board } from "./plugin-api.ts";
import { inGit, rootOf } from "./canvas/folder.ts";
import { briefOf, byWhom, treeOf } from "./pickup.ts";
import { stampOf } from "./outside.ts";
import { indexOf } from "./canvas/index-file.ts";
import { fileOf, type Names, safe, target, transcriptOf, unheaded } from "./canvas/transcript.ts";
import { Changed, UserError } from "./errors.ts";
import { leadsTo, type Linkable, nameTo, relinked } from "./note-links.ts";
import { changedLines, merge } from "./merge.ts";
import { stillOf, webPicture } from "./pictures.ts";
import { NO_VIDEO, videoOf } from "./video.ts";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileName } from "./canvas/names.ts";
import { Engine, ENGINE_VERSION, type Live, projectInstructions } from "./engine/index.ts";
import { debug } from "./debug.ts";
import { check } from "./engine/checker.ts";
import { summarise } from "./engine/summary.ts";
import { searchesThrough, searchWeb } from "./engine/websearch.ts";
import type { Models } from "./engine/models.ts";
import { type Answers, isServed } from "./services/model-servers.ts";
import { type BoxChange, type Colouring, type BadgeWanted, type ColourWanted, type Grouping, type GroupWanted, type LineWanted, type Marking, type PlaceWanted, type Placing, type Passed, type Put, type PutDone, type Relocation, type Removal, type RemovedGroup, type Unlining, type WebPicture, REFUSED, type Waiting } from "./engine/tools.ts";
import { markOf, MAX_GONE, MAX_MARKS } from "./marks.ts";
import { AGENTS, BESIDE, noteId, type NotesChange, type PdfNotes, readNotes, withNotes } from "./pdf-notes.ts";
import { compose, Files, fit, formsOf, give, giveLines, giveName, type Given, imageType, MAX_IMAGE, MAX_NOTE, MAX_SENT, textOf, titleOf, isHtml, pageWidth, shortId } from "./items.ts";
import { lockedSays, withLock } from "./lock.ts";
import { type AgentStep, type Change, type UserAnswer, inTheOpen, isPdf, isTextFile, type PluginHelp, type PluginInfo, MAX_DATA, MAX_READ_ONLY, wordsRef, type ConversationInfo, type Exchange, type FileRef, type Frame, type Item, type LiveEvent, type MapState, type Mark, type Mode, type ModelRef, type NewItem, type NodeLayout, type Place, type ProjectInfo, type Relation, type RunningCommand, type SeenItem, type Helpers, type Tab, type SkillsState, type Hearing, isSound, type Tint, TINTS } from "./shared.ts";
import { amountOf } from "./amount.ts";
import { type Canvas, type Doc, followed, type How, open as openBox, originalOf, overview, search, type Seen, titleNow } from "./overview.ts";
import { targetOf, targetText } from "./ref-link.ts";
import { canvasForms, fromPlace, giveLost, refForms } from "./refs.ts";
import { printOf, type Range, rangesOf, seenOf, together } from "./reading.ts";
import { type Hears, hearsWith, Texts } from "./fetch-text.ts";
import { sectionsOf } from "./sections.ts";
import { plain, readApart } from "./parse.ts";
import { isPlainPath } from "./names.ts";
import { drawnFor, madeName } from "./drawn.ts";
import { helpFor } from "./plugin-state.ts";
import { type FileTextOf, type Keeping, Plugins } from "./plugins.ts";
import { type LinkFound, readLink } from "./readable.ts";
import { pinsFor, pinText } from "./pins.ts";
import type { Source } from "./services/jobs.ts";
import { joined, saidIn } from "./services/text.ts";
import { dueOf, lasts, newsOf, pathOf } from "./path.ts";
import { Skills } from "./skills.ts";
import { type ConversationRow, type ExchangeRow, ProjectDb, type Tie } from "./store/project-db.ts";
import { addAllowed } from "./tools/allowed.ts";
import { Leftovers } from "./tools/leftovers.ts";
import { type Hidden, hiddenFiles, holdsSecrets, reading, realPath } from "./tools/rules.ts";
import { Turn } from "./tools/turn.ts";

export { UserError };

type Listener = { send(event: LiveEvent): void; end(): void };

const toExchange = (row: ExchangeRow): Exchange => ({
  id: row.id,
  conversationId: row.conversationId,
  number: row.number,
  question: row.question,
  state: row.state,
  parts: row.parts,
  wait: row.state === "running" ? row.wait : undefined,
  error: row.error,
  tokens: row.tokens,
  model: row.model,
  createdAt: row.createdAt,
  closed: row.closed,
  sent: row.firstEntry !== undefined || (!row.closed && row.state !== "queued" && row.state !== "failed"),
  used: row.used.length ? row.used.map(({ sent: _, image: __, ...one }) => one) : undefined,
  skill: row.skill && { name: row.skill.name, from: row.skill.from },
  told: row.told,
  seen: row.seen,
});

/** What was read of a conversation, up to where it does not change any more. */
const said = (doc: Doc, ranges: readonly Range[]): [Doc & { length: number }, Range[]] => {
  const text = doc.text.slice(0, doc.stable);
  return [{ ...doc, version: printOf(text), text, length: doc.stable }, ranges.flatMap(([from, to]): Range[] => (from < doc.stable ? [[from, Math.min(to, doc.stable)]] : []))];
};
const MAX_QUOTE = 4000;
const GIT = "git";
/** Whether conversations are kept as files too, once the user chose. */
const TALKS = "conversations";
/** Whether what plugins export stays up to date, once the user chose. */
const EXPORTS = "exports";
/** Whether new files get a box by themselves, once the user chose. */
const ARRIVALS = "arrivals";
/** So many boxes come by themselves in so much time, in milliseconds. A sync can bring hundreds of files. */
const [MOST_ARRIVALS, ARRIVING] = [20, 600_000];
/** Exports are written when nothing changed for so long, and at least so often while things change. In milliseconds. */
const [QUIET, AT_LEAST] = [10_000, 60_000];
/** A canvas that closes waits no longer for them. The next start goes on. */
const LAST = 5000;
const OUTSIDE = "outside";
/** The columns that agents made and the user did not change since, each with its conversation. */
const GROUPED = "grouped";
/** The note with what agents marked boxes, frames and lines with, by id. */
const BADGES = "badges";
const MAX_BADGE = 24;
/** Whether there may be text to fetch for a box. */
const canRead = (item: Item) => item.kind === "link" || isPdf(item) || !!readerOf(item);
/** The plugin that knows what stands in a file. */
const readerOf = (item: Item): FileTextOf | undefined => (item.kind === "file" && !isPdf(item) && !isSound(item) ? Project.fileReader(item.title) : undefined);
/** What only Wanderful itself says about a new box. */
type More = Partial<Pick<Item, "tab" | "private" | "pinned" | "madeBy" | "suggested">>;
const MAX_PICTURE = 20_000_000;
const shortName = (question: string) => {
  // A quoted passage before the question is not its name.
  const line = (question.replace(/^>.*$/gm, "").trim() || question.trim()).replace(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 60).replace(/\s\S*$/, "")}…` : line;
};
/** A question without what it quotes: passages from answers, files and plugins are somebody else's words. */
export const ownWords = (question: string) => question.replace(/\r\n?|[\v\f\x85\u2028\u2029]/g, "\n").replace(/(?:^>.*(?:\n|$))+/gm, "(a quoted passage)\n").trim();
/** What the agent is sent. A branch about a passage starts with it. Always the same for the same question. */
const wording = (exchange: ExchangeRow, from: ConversationRow["from"]) =>
  exchange.number === 1 && from?.quote
    ? `About this passage from your earlier answer:\n\n${from.quote.replace(/^/gm, "> ")}\n\n${exchange.question}`
    : exchange.question;

/** Said with the first question on an empty canvas, so its agent does not look there in vain. */
const NOTHING_ELSE = "(From Wanderful: there is nothing else on the canvas yet, so do not look there for this question.)";
/** The same when only other canvases of the project have something, because a search looks in those too. */
const NOTHING_HERE = "(From Wanderful: there is nothing else on this canvas yet, so do not look it over. Search also finds what is on the other canvases of the project: use it only when the question points to earlier work.)";

const MAX_GALLERY = 24;
const MAX_PAGE = 400_000;
const MAX_BOARD = 4_000_000;
const MAX_TABS = 200;
const MAX_FRAMES = 2000;
/** Of those that an agent is told the place of. */
const MAX_PLACES = 300;
const titleOfGroup = (title: string) => title.replace(/\s+/g, " ").trim().slice(0, 80);
/** In one step. */
const MAX_MOVED = 500;
/** `nodes`: where they are on that canvas. `attach`: what they are connected to there. */
type Moving = { items: readonly string[]; frames?: readonly string[]; to: string; nodes?: NodeLayout[]; by?: string; attach?: readonly Tie[] };
/** Each with the id of its copy. Without `to` they stay on their canvas. */
type Copying = { items: readonly (readonly [from: string, id: string])[]; frames?: readonly (readonly [from: string, id: string])[]; to?: string; nodes?: NodeLayout[]; by?: string };
/** With those that were removed. */
const MAX_RELATIONS = 5000;
const MAX_LABEL = 200;
/** That an agent draws in one call. */
const MAX_LINES = 30;
/** Answers with fewer characters than this in all are not summarised. */
const SHORT = 300;
const foldersIn = (dir: string) => {
  try {
    return readdirSync(dir, { withFileTypes: true }).flatMap((one) => (one.isDirectory() && !one.name.startsWith(".") ? [join(dir, one.name)] : []));
  } catch {
    return [];
  }
};
/** The same id for the same words. */
const idFrom = (words: string) => {
  const hash = createHash("sha256").update(words).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
};
const tabName = (wanted: string) => wanted.replace(/\s+/g, " ").trim().slice(0, 60) || "Canvas";
/** One part of an address in Markdown, where brackets would end it. */
const addressed = (part: string) => encodeURIComponent(part).replace(/[()]/g, (one) => (one === "(" ? "%28" : "%29"));

function tintOf(colour: string | null | undefined): Tint | undefined {
  if (colour === null || colour === undefined) return undefined;
  if (!TINTS.includes(colour as Tint)) throw new UserError("Unknown colour.");
  return colour as Tint;
}

/** One open project: its conversations, what is running in them, and who is watching. */
export class Project {
  private conversations = new Map<string, ConversationRow>();
  private exchanges = new Map<string, ExchangeRow[]>();
  private items = new Map<string, Item>();
  private tabs: Tab[] = [];
  private frames = new Map<string, Frame>();
  private grouped = new Map<string, string>();
  private badges = new Map<string, string>();
  private relations = new Map<string, Relation>();
  private marks = new Map<string, Mark>();
  private layout = new Map<string, NodeLayout>();
  private listeners = new Set<Listener>();
  private runExchange = new Map<string, string>();
  /** Questions are taken one at a time per conversation, so their order is the order they were sent in. */
  private line: Promise<unknown> = Promise.resolve();
  private stale = new Set<string>();
  /** Questions answered since the start, so a second answer from another page is refused. */
  private answered = new Set<string>();
  private commandsSeen = "";
  private timer?: Timer;
  private closing = false;
  /** Up to which question a summary is being written, by conversation. */
  private summing = new Map<string, string>();
  private left = new AbortController();
  private helpers: () => Promise<Helpers | undefined> = async () => undefined;
  private models!: Models;
  private answers!: Answers;
  private checking?: Promise<void>;
  /** Whether the index may say something else now. */
  private changed = true;
  /** What agents in other programs added or changed, by box. */
  private outside = new Map<string, NonNullable<Item["outside"]>>();
  private boxes!: Boxes;
  /** Whether the user knows that this canvas is in a repository, or chose it that way. */
  private knowsGit = true;

  private constructor(
    public info: ProjectInfo,
    private db: ProjectDb,
    private engine: Engine,
    private leftovers: Leftovers,
    private waiting: Map<number, Waiting>,
    private person: string,
    private files: Files,
    private turn: Turn,
    private skills: Skills,
  ) {}

  static async open(info: ProjectInfo, dir: string, models: Models, onProblem: (message: string) => void, onFailed: () => void = () => {}, helpers?: () => Promise<Helpers | undefined>, skills = new Skills(), hears: Hears = hearsWith(() => undefined, info.id), answers: Answers = () => () => {}, connections?: Connections): Promise<Project> {
    const db = await ProjectDb.open(dir, ENGINE_VERSION);
    const leftovers = new Leftovers(join(dir, "commands"));
    const waiting = new Map<number, Waiting>();
    let project: Project | undefined;
    const byEngine = (id: number) => [...(project?.conversations.values() ?? [])].find((row) => row.engineId === id);
    const stale = new Set(leftovers.running().map((item) => item.id));
    const turn = new Turn(() => leftovers.running(), (id) => db.setTurn(id));
    let engine: Engine;
    try {
      engine = await Engine.open({
        db: db.db,
        models,
        tools: {
          root: realPath(info.path),
          leftovers,
          connections,
          waiting,
          lockedBy: () => (stale.size ? leftovers.running().find((item) => stale.has(item.id))?.command : undefined),
          takeTurn: async (id, command) => {
            const other = await turn.take(id, command);
            if (!other) return undefined;
            const name = byEngine(other.id)?.name || "another conversation";
            return other.command === undefined
              ? `Waiting for “${name}” to finish changing files`
              : `Waiting for a command from “${name}” to end: ${shortName(other.command)}`;
          },
          autos: new Map(),
          look: (id, what) => project!.look(id, what),
          texts: { wanted: (id, call, box, more) => project!.wantsText(byEngine(id)!.id, call, box, more), now: (started) => project!.texts.now(started) },
          hidden: (id) => project!.hidden(byEngine(id)!.id),
          boxFiles: () => project!.boxes.ownFiles(),
          keptBox: (id, path) => {
            const item = project!.items.get(project!.boxes.ownerOf(path) ?? "");
            return item && (item.kind === "note" || !project!.mayChange(byEngine(id)!.id, item)) ? { id: item.id, title: item.title, note: item.kind === "note" } : undefined;
          },
          boxChange: (id, wanted) => project!.boxChange(byEngine(id)!.id, wanted),
          newCanvases: (id, call, names) => project!.newCanvases(byEngine(id)!.id, call, names),
          toRemove: (id, wanted) => project!.toTakeOff(byEngine(id)!.id, wanted),
          remove: (id, boxes, groups, asked) => project!.removeFor(byEngine(id)!.id, boxes, groups, asked),
          toMove: (id, wanted, canvas, copy) => project!.toMove(byEngine(id)!.id, wanted, canvas, copy),
          move: (id, call, boxes, to, copy, asked) => project!.moveFor(byEngine(id)!.id, call, boxes, to, copy, asked),
          toGroup: (id, groups) => project!.toGroup(byEngine(id)!.id, groups),
          group: (id, call, groups, asked) => project!.groupFor(byEngine(id)!.id, call, groups, asked),
          toPlace: (id, moves) => project!.toPlace(byEngine(id)!.id, moves),
          place: (id, steps, asked) => project!.placeFor(byEngine(id)!.id, steps, asked),
          badge: (id, wanted) => project!.badgeFor(byEngine(id)!.id, wanted),
          point: (id, what, text) => project!.pointFor(byEngine(id)!.id, what, text),
          toColour: (id, wanted) => project!.toColour(byEngine(id)!.id, wanted),
          colour: (id, all, asked) => project!.colourFor(byEngine(id)!.id, all, asked),
          toUnline: (id, wanted) => project!.toUnline(byEngine(id)!.id, wanted),
          drawLines: (id, call, wanted, gone, asked) => project!.drawFor(byEngine(id)!.id, call, wanted, gone, asked),
          mark: (id, call, wanted) => project!.mark(byEngine(id)!.id, call, wanted),
          put: (id, call, wanted, passed) => project!.putFor(byEngine(id)!.id, call, wanted, passed),
          mode: (id) => byEngine(id)?.mode ?? "ask",
          check: async (id, command, signal) => {
            const row = byEngine(id);
            if (!row?.model) return { allow: false, why: "There is no model to check it with." };
            const helpers = await project!.helpers().catch(() => undefined);
            const request = { model: row.model, all: helpers?.judge, root: realPath(info.path), command, ...project!.told(row) };
            const start = Date.now();
            const checked = await check(models, request, signal);
            debug("checker", { ...request, ...checked, ms: Date.now() - start });
            return checked;
          },
          webThrough: async (id) => Project.web.through(models, byEngine(id)?.model?.provider ?? ""),
          webSearch: async (question, signal) => {
            const helpers = await project!.helpers().catch(() => undefined);
            return Project.web.search(models, question, signal, helpers?.search, helpers?.levels?.search);
          },
          skill: (id, name, file, from) => project!.readSkill(byEngine(id)!.id, name, file, from),
          interrupted: async (id) => {
            const row = byEngine(id);
            if (row) await project!.setMode(row, "ask");
          },
        },
        onLive: (live) => project?.showLive(live),
        onProblem,
        onFailed: () => {
          project?.leave();
          onFailed();
        },
      });
    } catch (error) {
      await db.db.close();
      throw error;
    }
    const files = new Files(join(dir, "files"), (hash) => project!.boxes.byHash(hash));
    project = new Project(info, db, engine, leftovers, waiting, await db.person(), files, turn, skills);
    project.stale = stale;
    project.models = models;
    project.answers = answers;
    project.texts = project.textsWith(hears);
    if (helpers) project.helpers = helpers;
    project.outside = new Map(Object.entries(JSON.parse((await db.note(OUTSIDE)) ?? "{}")));
    project.badges = new Map(Object.entries(JSON.parse((await db.note(BADGES)) ?? "{}")));
    project.grouped = new Map(Object.entries(JSON.parse((await db.note(GROUPED)) ?? "{}")));
    try {
      await project.openFolder(dir);
      await project.recover(onProblem);
    } catch (error) {
      await engine.close(); // also closes the database file they share
      throw error;
    }
    project.timer = setInterval(() => {
      project!.watchCommands();
      project!.checkSoon();
      project!.exportSoon();
    }, 2000);
    return project;
  }

  private async openFolder(dir: string): Promise<void> {
    const before = await this.db.note(GIT);
    if (before === undefined) await this.gitKnown(inGit(this.info.path));
    else this.knowsGit = before === "yes";
    const keeps = await this.db.note(TALKS);
    this.keepsTalks = keeps === undefined ? undefined : keeps === "yes";
    const exported = await this.db.note(EXPORTS);
    this.keepsExported = exported === undefined ? undefined : exported === "yes";
    const takes = await this.db.note(ARRIVALS);
    this.takes = takes === undefined ? undefined : takes === "yes";
    this.boxes = await Boxes.open(this.info.path, dir, this.info.place, this.db, this.files, {
      items: this.items,
      put: async (item, store) => {
        if (store) await this.db.setItem(item);
        this.setItem(item);
      },
      renamed: (item, before) => this.relink(item.id, { title: item.title, path: before }),
    });
  }
  /** Gives the links in notes that led to a box its new name. `before`: what it was called. In the project's line. */
  private async relink(id: string, before: { title: string; path?: string }): Promise<void> {
    const { boxes, tabs } = this.linkable();
    const old = boxes.map((one) => (one.id === id ? { ...one, ...before } : one));
    const box = boxes.find((one) => one.id === id);
    if (!box) return;
    for (const note of [...this.items.values()]) {
      if (note.kind !== "note" || note.removed || note.problem) continue;
      const text = relinked(note.text, ({ name }) => (leadsTo(name, note.tab, old, tabs)?.id === id && leadsTo(name, note.tab, boxes, tabs)?.id !== id ? nameTo(box, note.tab, boxes, tabs) : undefined));
      if (text === note.text) continue;
      try {
        await this.write(note, text, note.stamp, this.isKnown(note) || this.boxes.wroteElsewhere(note));
      } catch (error) {
        // Another program is writing it, or its file is gone. The link then leads nowhere, and says so.
        if (!(error instanceof UserError) && !(error instanceof Changed)) throw error;
      }
    }
  }
  /** What links in notes can lead to. */
  private linkable(): { boxes: Linkable[]; tabs: { id: string; name: string }[] } {
    const tabs = this.tabs.filter((one) => !one.removed);
    const on = (one: { removed: boolean; tab: string }) => !one.removed && tabs.some(({ id }) => id === one.tab);
    return { tabs, boxes: [...[...this.items.values()].filter((one) => on(one) && one.kind !== "ref"), ...[...this.conversations.values()].filter((one) => on(one) && one.name).map(({ id, tab, name }) => ({ id, tab, title: name }))] };
  }

  /** The user was told that the canvas is in a repository. */
  async gitKnown(yes = true): Promise<void> {
    await this.db.setNote(GIT, yes ? "yes" : "no");
    this.knowsGit = yes;
  }

  /** Looks at the canvas's files on the timer, one look at a time. */
  private checkSoon(): void {
    if (this.checking) return;
    this.checking = this.inLine(async () => {
      if (this.closing) return;
      const before = this.trouble;
      await this.boxes.check();
      if (++this.looks % 3 === 0) await this.takeIn();
      this.readFiles();
      await this.writeConversations();
      if (this.trouble !== before) this.tell({ type: "snapshot", ...this.snapshot() });
      await this.writeIndex();
    })
      .catch((error) => void (this.closing || console.error("files", error)))
      .finally(() => (this.checking = undefined));
  }
  private get trouble(): string | undefined {
    return this.boxes.trouble ?? this.talkTrouble;
  }
  private talkTrouble?: string;
  /** Conversations whose file may have to say something else. */
  private unwritten = new Set<string>();
  /** What the user chose, or else only where the files are in the open and Git does not take them. */
  private keepsTalks?: boolean;
  private get keeps(): boolean {
    return this.keepsTalks ?? (inTheOpen(this.info.place) && !inGit(this.info.path));
  }
  async keepConversations(on: boolean): Promise<void> {
    await this.inLine(async () => {
      await this.db.setNote(TALKS, on ? "yes" : "no");
      this.keepsTalks = on;
      this.tell({ type: "snapshot", ...this.snapshot() });
      await this.writeConversations();
    });
  }
  private takes?: boolean;
  private looks = 0;
  /** When boxes came by themselves, and how many files got none because there were too many. */
  private came: number[] = [];
  private leftOut = 0;
  /** At first only where the folder is for the canvas alone. In a folder with other things, any new file would become a box. */
  private get takesArrivals(): boolean {
    return inTheOpen(this.info.place) && (this.takes ?? this.info.place !== "expanded");
  }
  async takeArrivals(on: boolean): Promise<void> {
    await this.inLine(async () => {
      await this.db.setNote(ARRIVALS, on ? "yes" : "no");
      this.takes = on;
      this.leftOut = 0;
      await this.takeIn(); // what is there now is not new
      this.tell({ type: "snapshot", ...this.snapshot() });
    });
  }
  /** The user knows that some files got no box. */
  arrivalsSeen(): void {
    this.leftOut = 0;
    this.tell({ type: "snapshot", ...this.snapshot() });
  }
  /** Gives new files in the canvas folder a box. In the project's line. */
  private async takeIn(): Promise<void> {
    const news = await this.boxes.arrived(!this.takesArrivals);
    if (!news.length) return;
    const now = Date.now();
    this.came = this.came.filter((at) => now - at < ARRIVING);
    const many = this.came.length + news.length > MOST_ARRIVALS;
    if (many) this.leftOut += news.length;
    for (const { path, tab } of many ? [] : news) {
      // On a canvas that the user removed, nobody would see it.
      if (!this.tabs.some((one) => one.id === tab && !one.removed)) continue;
      const id = crypto.randomUUID();
      try {
        await this.fromOutside(id, "folder", () => this.addExisting(id, path, { tab: tab! }));
        this.came.push(now);
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        continue;
      }
      this.readItem(id, true);
    }
    await this.boxes.leave(news.map(({ path }) => path));
    if (many) this.tell({ type: "snapshot", ...this.snapshot() });
  }
  private keepsExported?: boolean;
  /** Where the files are kept apart it is off at first: other programs seldom look there. */
  private get keepsExports(): boolean {
    return this.keepsExported ?? inTheOpen(this.info.place);
  }
  async keepExports(on: boolean): Promise<void> {
    await this.inLine(async () => {
      await this.db.setNote(EXPORTS, on ? "yes" : "no");
      this.keepsExported = on;
      this.tell({ type: "snapshot", ...this.snapshot() });
    });
    await this.writeExports();
  }
  /** What plugins that are on keep up to date. Tests put their own here. */
  static keeping: () => Keeping[] = () => new Plugins().keeping();
  /** Since when the exports may have to say something else, and when that was last so. After a start always. */
  private behind?: { since: number; last: number } = { since: Date.now(), last: Date.now() };
  private fallBehind(now = Date.now()): void {
    this.behind = { since: this.behind?.since ?? now, last: now };
  }
  /** What each script was given last, so none runs twice for the same. */
  private exported = new Map<string, string>();
  private exporting?: Promise<void>;
  private exportProblem?: string;
  /** Once its files are done, nothing is written any more. */
  private done = false;
  private exportSoon(now = Date.now()): void {
    if (!this.behind || this.exporting || this.closing || (now - this.behind.last < QUIET && now - this.behind.since < AT_LEAST)) return;
    this.exporting = this.writeExports()
      .catch((error) => void (this.closing || console.error("exports", error)))
      .finally(() => (this.exporting = undefined));
  }
  /** Brings what plugins make of each canvas up to date, or takes it away where the user does not want it. The scripts run beside other work. */
  async writeExports(): Promise<void> {
    this.behind = undefined;
    // A folder that is gone is not made again for this.
    if (!existsSync(this.info.path)) return;
    let problem: string | undefined;
    const one = async (work: () => Promise<void>) => {
      if (this.done) return;
      try {
        await work();
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        problem ??= error.message;
      }
    };
    if (!this.keepsExports) {
      this.exported.clear();
      for (const { id } of this.boxes.exports.all()) await one(async () => { if (!this.keepsExports) await this.dropExport(id); });
    } else for (const format of Project.keeping()) for (const { id } of format.on ? this.tabs.filter((tab) => !tab.removed) : this.boxes.exports.all().filter((file) => file.id.endsWith(` ${format.id}`))) await one(() => (format.on ? this.writeExport(format, id) : this.dropExport(id)));
    if (this.done || problem === this.exportProblem) return;
    this.exportProblem = problem;
    // Telling this is no change of the canvas.
    const { behind } = this;
    this.tell({ type: "snapshot", ...this.snapshot() });
    this.behind = behind;
  }
  private dropExport(id: string): Promise<void> {
    return this.inLine(async () => {
      if (this.done) return;
      await this.boxes.dropExport(id);
      this.exported.delete(id);
      this.changed = true;
    });
  }
  private async writeExport({ id: by, version, format, make }: Keeping, tab: string): Promise<void> {
    const isThere = () => this.keepsExports && this.tabs.some((one) => one.id === tab && !one.removed);
    if (!isThere()) return;
    const id = `${tab} ${by}`;
    const board = await this.describeTab(tab, { root: format.root });
    const given = createHash("sha256").update(JSON.stringify([version, board])).digest("hex");
    if (this.exported.get(id) === given) return;
    // Nothing is left of a canvas where all is hidden or removed.
    const file = board.boxes.length ? (await make(board))[0] : undefined;
    await this.inLine(async () => {
      if (this.done || !isThere()) return;
      if (file) await this.boxes.writeExport(id, tab, file, format.end);
      else await this.boxes.dropExport(id);
      this.exported.set(id, given);
      // The index shows pictures.
      this.changed = true;
    });
  }

  /** Brings the files of conversations up to date, and takes those away that are hidden, removed or not wanted. */
  async writeConversations(): Promise<void> {
    if (!this.unwritten.size) return;
    const ids = [...this.conversations.keys()].filter((id) => this.unwritten.has(id));
    this.talkTrouble = undefined;
    const { keeps } = this;
    const names = this.namesIn(this.canvas());
    for (const id of ids) {
      const row = this.conversations.get(id)!;
      this.unwritten.delete(id);
      try {
        if (!keeps || row.removed || row.private) await this.boxes.dropTalk(id);
        // The files of a canvas that was removed stay as they are.
        else if (this.tabs.some((one) => one.id === row.tab && !one.removed) && this.exchanges.get(id)!.some((one) => one.closed))
          await this.boxes.writeTalk(id, row.tab, unheaded(row.name) || "Conversation", (from) => this.conversationText(id, names(from)));
      } catch (error) {
        this.unwritten.add(id);
        if (!(error instanceof UserError)) throw error;
        this.talkTrouble ??= error.message;
      }
    }
  }
  /** A conversation as its file shows it. */
  private conversationText(id: string, names: Names & { linked(id: string): string | undefined }): string {
    const row = this.conversations.get(id)!;
    const list = this.exchanges.get(id)!.map(toExchange);
    const closed = list.filter((one) => one.closed);
    const day = (at: number) => { const date = new Date(at); return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((one) => String(one).padStart(2, "0")).join("-"); };
    const parent = row.from && this.find(row.from.exchange)?.conversationId;
    const { model } = row;
    return fileOf({
      type: "conversation", canvas: this.info.name, tab: this.tabs.find((one) => one.id === row.tab)?.name,
      provider: model?.provider, model: model?.modelId, thinking: model?.thinking, mode: { ask: "ask first", edits: "file changes", auto: "auto" }[row.mode],
      created: day(closed[0]!.createdAt), updated: day(closed.at(-1)!.createdAt), branched_from: parent && names.linked(parent),
    }, transcriptOf(row.name, list, names, model));
  }
  /** How files name what is on the canvas: as Obsidian does, or with an ordinary link where such a name would not be clear. Nothing for what is hidden. */
  private namesIn(canvas: Canvas) {
    const items = new Map(canvas.items.map((one) => [one.id, one]));
    const talks = new Map(canvas.conversations.map((one) => [one.id, one.name]));
    const stem = (path: string) => basename(path).replace(/\.md$/i, "");
    const count = new Map<string, number>();
    for (const path of this.boxes.shown()) count.set(stem(path).toLowerCase(), (count.get(stem(path).toLowerCase()) ?? 0) + 1);
    const hidden = new Set([...this.items.values()].flatMap((one) => (one.private && !one.removed ? (this.boxes.pathOf(one.id) ?? []) : [])));
    const wiki = (path: string, title: string) => {
      const name = stem(path);
      if (/[[\]|#^\\]/.test(name) || (count.get(name.toLowerCase()) ?? 0) > 1) return undefined;
      const words = title.replace(/[[\]|\s]+/g, " ").trim();
      return !words || words === name ? `[[${name}]]` : `[[${name}|${words}]]`;
    };
    return (from: string) => {
      const link = (path: string, title: string) => wiki(path, title) ?? `[${safe(title)}](${target(relative(from, path))})`;
      const of = (id: string, title: string): string | undefined => {
        const item = items.get(id);
        const path = item ? this.boxes.linkTo(id) : talks.has(id) ? this.boxes.talks.pathOf(id) : undefined;
        if (path) return link(path, item?.title ?? talks.get(id)!);
        if (item?.kind === "link") return `[${safe(item.title)}](${target(item.text)})`;
        const known = this.items.get(id) ?? this.conversations.get(id);
        return known?.private ? undefined : safe(item?.title ?? talks.get(id) ?? title);
      };
      return {
        of,
        hides: (path: string) => hidden.has(resolve(this.info.path, path)) || hidden.has(resolve(realPath(this.info.path), path)),
        made: (exchange: string) => canvas.items.flatMap((one) => (one.madeBy === exchange ? (of(one.id, one.title) ?? []) : [])),
        linked: (id: string) => {
          const [path, name] = [this.boxes.talks.pathOf(id), talks.get(id)];
          return name === undefined ? undefined : ((path && wiki(path, name)) ?? name);
        },
      };
    };
  }
  /** Conversations whose words name this box or conversation, or that made it. */
  private naming(id: string): string[] {
    const maker = this.items.get(id)?.madeBy;
    return [...this.conversations.keys()].filter((one) => {
      const row = this.conversations.get(one)!;
      if (row.from && this.exchanges.get(id)?.some((exchange) => exchange.id === row.from!.exchange)) return true;
      return this.exchanges.get(one)?.some((exchange) => exchange.id === maker || exchange.used.some((it) => it.id === id) || exchange.parts.some((part) => part.type === "tool" && part.box?.id === id));
    });
  }

  /** Not before there is something to write down, so a folder that was only opened stays as it is. */
  async writeIndex(): Promise<void> {
    if (!this.changed) return;
    this.changed = false;
    const canvas = this.canvas();
    if (canvas.items.length || canvas.exchanges.length) await this.boxes.writeIndex(indexOf(canvas, (item) => this.boxes.linkTo(item.id), (tab) => this.boxes.pictureOf(tab)));
  }

  /** Looks at them now, for what is about to be sent. */
  checkFiles(): Promise<void> {
    return this.inLine(() => this.boxes.check(true));
  }
  /** Looks for new files now. One counts at the second look. */
  lookForNew(): Promise<void> {
    return this.inLine(async () => {
      await this.boxes.check(true);
      await this.takeIn();
    });
  }

  /** Reads what is stored and picks up every run that had not ended. */
  private async recover(onProblem: (message: string) => void): Promise<void> {
    this.tabs = await this.db.tabs(this.person);
    for (const frame of await this.db.frames()) this.frames.set(frame.id, frame);
    for (const one of await this.db.relations()) this.relations.set(one.id, one);
    for (const mark of await this.db.marks()) this.marks.set(mark.id, mark);
    for (const node of await this.db.layout(this.person)) this.layout.set(node.id, node);
    for (const item of await this.db.items()) this.items.set(item.id, { ...item, outside: this.outside.get(item.id) });
    await this.boxes.settle().catch((error) => {
      // A folder that cannot be written now is no reason to keep the conversations closed.
      if (!(error instanceof UserError)) throw error;
      onProblem(error.message);
    });
    if (this.boxes.trouble) onProblem(this.boxes.trouble);
    for (const row of await this.db.conversations(this.person)) {
      this.conversations.set(row.id, row);
      this.exchanges.set(row.id, await this.db.exchanges(row.id));
      await this.engine.track(row.engineId);
      // From before thinking levels were stored. The engine took that for no thinking.
      if (row.model && !row.model.thinking) await this.useModel(row, row.model);
    }
    for (const id of this.conversations.keys()) this.unwritten.add(id);
    const turn = await this.db.turn();
    for (const run of await this.db.openRuns()) {
      const exchange = this.find(run.exchangeId);
      // It was in the middle of its changes, so it goes on first.
      if (exchange && turn !== undefined && this.conversations.get(exchange.conversationId)?.engineId === turn) this.turn.restore(turn);
      if (exchange) await this.start(run.id, exchange, run.again);
    }
    this.engine.resume();
  }

  /** The first conversation on a canvas, made if there is none. Without `on`, on the first one. */
  async conversation(defaultModel: ModelRef | undefined, on?: string): Promise<string> {
    return this.inLine(async () => {
      const tab = this.tab(on);
      const known = [...this.conversations.values()].find((row) => !row.removed && row.tab === tab);
      return known?.id ?? this.add(crypto.randomUUID(), this.usual(defaultModel), undefined, tab);
    });
  }

  /** A canvas that is there. Without an id, the first one. */
  private tab(id?: string): string {
    const found = this.tabs.find((one) => !one.removed && (id === undefined || one.id === id));
    if (!found) throw new UserError("This canvas was removed.");
    return found.id;
  }
  private async setTabs(tabs: Tab[]): Promise<void> {
    await this.db.setTabs(tabs);
    this.tabs = tabs;
    this.tell({ type: "tabs", tabs });
  }
  /** One more canvas, with nothing on it. The page makes the id, so sending it twice is harmless. */
  async addTab(id: string, wanted: string): Promise<void> {
    await this.inLine(async () => {
      if (this.tabs.some((one) => one.id === id)) return;
      if (this.tabs.length >= MAX_TABS) throw new UserError(`A project can have ${MAX_TABS} canvases.`);
      const tab = { id, name: tabName(wanted), removed: false };
      await this.db.addTab(tab, this.tabs.length, this.person);
      this.tabs = [...this.tabs, tab];
      this.tell({ type: "tabs", tabs: this.tabs });
    });
  }
  /** Empty canvases that an agent makes. The ids follow from the call, so running it again after a crash makes none twice. */
  private async newCanvases(me: string, call: string, names: readonly string[]): Promise<{ id: string; name: string }[]> {
    if (!names.length || names.length > 30 || names.some((name) => !name.trim())) throw new UserError("Give 1 to 30 names. Nothing was made.");
    const ids = names.map((_, at) => idFrom(`${me} ${call} canvas ${at}`));
    // All or none, so nobody is left with half of them.
    if (this.tabs.length + ids.filter((id) => !this.tabs.some((one) => one.id === id)).length > MAX_TABS) throw new UserError(`A project can have ${MAX_TABS} canvases, with those that were removed. Nothing was made.`);
    for (const [at, id] of ids.entries()) await this.addTab(id, names[at]!);
    return ids.map((id) => this.tabs.find((one) => one.id === id)!);
  }
  /** A canvas for exploring something on the side, for an agent in another program. Its brief goes with the first question, and nothing is sent. */
  async scratch(name: string, brief: string, defaultModel: ModelRef | undefined): Promise<{ tab: string; conversation: string }> {
    if (!brief.trim()) throw new UserError("Give the canvas a brief.");
    const tab = crypto.randomUUID();
    const title = tabName(name);
    const text = /^#\s/.test(brief) ? brief : `# Brief: ${title}\n\n${brief}`;
    if (text.length > MAX_NOTE) throw new UserError("This brief is too long.");
    await this.addTab(tab, title);
    const conversation = await this.conversation(defaultModel, tab);
    await this.addItem({ id: briefOf(tab), tab, kind: "note", text, attach: conversation, pin: true });
    return { tab, conversation };
  }
  /** The canvas whose id starts like this. */
  tabLike(start: string): string {
    const found = this.tabs.filter((one) => start.length >= 8 && one.id.startsWith(start));
    if (found.length !== 1) throw new UserError("There is no such canvas.");
    if (found[0]!.removed) throw new UserError(`The canvas "${found[0]!.name}" was removed. The user can restore it in Settings, at the top right.`);
    return found[0]!.id;
  }
  /** What is on one canvas, for an agent in another program. It sees no more than the agents here. */
  async pickup(tab: string, what: { all: boolean } | { open: string; from?: number }): Promise<string> {
    await this.inLine(() => this.boxes.check(true));
    // Full paths: the one that reads this does not know where the canvas keeps its files.
    const seen = { ...this.canvas(), pathOf: undefined, asks: false };
    const canvas = { ...seen, items: seen.items.map((one) => ({ ...one, path: this.boxes.pathOf(one.id) })) };
    if ("all" in what) return treeOf(canvas, tab, what.all);
    const own = { ...canvas, conversations: canvas.conversations.filter((one) => one.tab === tab), items: canvas.items.filter((one) => one.tab === tab) };
    const { text, box } = await openBox(own, what.open, { from: what.from }).catch((error) => {
      throw new UserError(error instanceof Error ? error.message : String(error));
    });
    const path = own.items.find((one) => one.id === box?.id)?.path;
    const item = own.items.find((one) => one.id === box?.id);
    const by = item && [item.id === briefOf(tab) ? `the brief${item.outside ? ", changed by an agent in another program" : ""}` : byWhom(item), item.pinned && item.id !== briefOf(tab) && "pinned by the user"].filter(Boolean).join(", ");
    return [path && `File: ${path}`, by && `[${by}]`, item?.kind === "note" && `Stamp: ${stampOf(item.stamp)}`, text].filter(Boolean).join("\n");
  }
  /** One box or conversation that agents may see on this canvas, by the start of its id. What is hidden counts as not there. `removed`: in the bin. */
  outsideBox(tab: string, ref: string, removed = false): { id: string; title: string; item?: Item } {
    const wanted = ref.trim().toLowerCase();
    const fits = (one: { id: string; tab: string; private: boolean; removed: boolean; trashed?: boolean }) => one.tab === tab && !one.private && one.removed === removed && !one.trashed && wanted.length >= 4 && one.id.toLowerCase().startsWith(wanted);
    const found = [
      ...[...this.items.values()].filter(fits).map((one) => {
        // The name that is stored can be that of something hidden.
        const item = one.kind === "ref" ? { ...one, title: titleNow(one, originalOf(this.canvas(), one)) } : one;
        return { id: item.id, title: item.title, item };
      }),
      ...[...this.conversations.values()].filter((row) => fits({ ...row, private: !!row.private, trashed: !!row.trashed })).map((row) => ({ id: row.id, title: row.name || "New conversation" })),
    ];
    if (found.length !== 1) throw new UserError(found.length ? `Several boxes start with ${ref}. Give more of the id.` : `There is no ${ref} ${removed ? "in the bin of this canvas" : "on the canvas"}.`);
    return found[0]!;
  }
  outsideItem(tab: string, ref: string): Item {
    const { item } = this.outsideBox(tab, ref);
    if (!item) throw new UserError(`${ref} is a conversation.`);
    return item;
  }
  outsideConversation(tab: string, ref: string): { id: string; title: string } {
    const one = this.outsideBox(tab, ref);
    if (one.item) throw new UserError(`${ref} is not a conversation.`);
    return one;
  }
  /** With the words that are in its file now. */
  async outsideNote(tab: string, ref: string): Promise<Item> {
    await this.inLine(() => this.boxes.check(true));
    const item = this.outsideItem(tab, ref);
    if (item.kind !== "note") throw new UserError("Only notes can be updated. Add a new box, and remove this one if the user wants that.");
    return item;
  }
  /** Does something for an agent in another program, and remembers that it was not the user. */
  async fromOutside(id: string, how: NonNullable<Item["outside"]>, run: () => Promise<unknown>): Promise<void> {
    const before = this.outside.get(id);
    const keep = (now: typeof before) => {
      if (now) this.outside.set(id, now);
      else this.outside.delete(id);
      return this.db.setNote(OUTSIDE, JSON.stringify(Object.fromEntries(this.outside)));
    };
    // Before it is done: cut off in between, nothing passes for the user's own words.
    await keep(before ?? how);
    try {
      await run();
    } catch (error) {
      await keep(before);
      throw error;
    }
  }
  async renameTab(id: string, wanted: string): Promise<void> {
    await this.inLine(async () => {
      this.tab(id);
      const name = tabName(wanted);
      if (this.turn.taken && (await this.boxes.hasFolder(id))) throw new UserError("An agent is changing files. Wait until it is done, then rename the canvas.");
      await this.boxes.renameFolder(id, name);
      await this.setTabs(this.tabs.map((one) => (one.id === id ? { ...one, name } : one)));
    });
  }
  /** Everything on it stays as it is, files too, and comes back with it. */
  async removeTab(id: string, removed: boolean): Promise<void> {
    await this.inLine(async () => {
      if (!this.tabs.some((one) => one.id === id)) throw new UserError("This canvas is not here.");
      if (removed) {
        if (!this.tabs.some((one) => !one.removed && one.id !== id)) throw new UserError("This is the only canvas of the project.");
        const working = [...this.conversations.values()].some((row) => row.tab === id && this.exchanges.get(row.id)!.some((item) => !item.closed && item.state !== "failed"));
        if (working) throw new UserError("An agent is still working there. Stop it first.");
      }
      await this.setTabs(this.tabs.map((one) => (one.id === id ? { ...one, removed } : one)));
      await this.shownAnew([...this.conversations.values(), ...this.items.values()].flatMap((one) => (one.tab === id ? [one.id] : [])));
    });
  }
  /** Those that are not named keep their order, at the end. */
  async orderTabs(ids: string[]): Promise<void> {
    await this.inLine(async () => {
      const place = (tab: Tab) => (ids.includes(tab.id) ? ids.indexOf(tab.id) : ids.length);
      await this.setTabs([...this.tabs].sort((a, b) => place(a) - place(b)));
    });
  }
  /** What a new conversation gets when nobody picks a model. */
  private usual = (defaultModel?: ModelRef) => [...this.conversations.values()].findLast((row) => row.model)?.model ?? defaultModel;

  /**
   * Starts a conversation with its first question: from the end of an exchange, or with no history. The page makes both
   * ids, so sending the same one twice is harmless.
   */
  async branch(b: { id: string; from?: string; quote?: string; questionId: string; question: string; items?: string[]; named?: string[]; model?: ModelRef; tab?: string; /** A branch goes on `tab` too, and not beside its parent. */ here?: boolean }, defaultModel?: ModelRef): Promise<void> {
    if (!b.question.trim()) throw new UserError("Write a question first.");
    // Before anything is made: a box may be removed while its text is on the way.
    await this.textsOf(b.items?.filter((one) => !b.named?.includes(one)));
    await this.inLine(async () => {
      if (this.conversations.has(b.id)) return;
      if (b.from === undefined) {
        const model = b.model ?? this.usual(defaultModel);
        const tab = this.tab(b.tab);
        await this.boxes.check(true);
        // Before anything is made, so a refused question leaves no empty conversation behind.
        await this.gather(b.items, model, undefined, [], b.named);
        return this.add(b.id, model, undefined, tab);
      }
      const exchange = this.find(b.from);
      if (!exchange) throw new UserError("This answer is not here.");
      const parent = this.get(exchange.conversationId);
      if (!exchange.closed) throw new UserError("Wait until this answer has ended, then branch from it.");
      if (exchange.lastEntry === undefined) throw new UserError("This question was never sent, so there is nothing to branch from.");
      const quote = b.quote?.trim().slice(0, MAX_QUOTE) || undefined;
      const model = b.model ?? parent.model;
      await this.gather(b.items, model, undefined, [], b.named);
      // It has all of the history of a private one, so it is private too.
      return this.add(b.id, model, { exchange, quote }, b.here ? this.tab(b.tab) : parent.tab, parent.private);
    });
    await this.ask(b.id, b.questionId, b.question, b.items, b.named);
  }

  /**
   * Asks a question again with other words, in its place. The conversation goes back to just before it. What was
   * answered from there on moves to a conversation of its own: out of sight, unless something visible branched from it or points to an answer in it.
   * Files that an agent changed stay changed. Sending the same one twice is harmless.
   */
  async rewind(exchangeId: string, b: { questionId: string; question: string; items?: string[]; named?: string[] }): Promise<{ earlier?: string; removed?: boolean }> {
    if (!b.question.trim()) throw new UserError("Write a question first.");
    await this.textsOf(b.items?.filter((one) => !b.named?.includes(one)));
    return this.inLine(async () => {
      if (this.find(b.questionId)) return {};
      const first = this.find(exchangeId);
      if (!first) throw new UserError("This question is not here.");
      const row = this.get(first.conversationId);
      const all = this.exchanges.get(row.id)!;
      if (all.some((item) => !item.closed && item.state !== "failed")) throw new UserError("An agent is still working there. Stop it first.");
      if (!row.model) throw new UserError("Sign in and pick a model first.");
      // Before anything is changed, so a refused question leaves all as it was.
      await this.boxes.check(true);
      await this.gather(b.items, row.model, undefined, [], b.named);
      const stay = all.filter((item) => item.number < first.number);
      const go = all.filter((item) => item.number >= first.number);
      const before = stay.findLast((item) => item.lastEntry !== undefined);
      const origin = row.from && this.find(row.from.exchange);
      let made: { id: number; instructionsHash: string };
      if (before) made = await this.engine.fork(row.engineId, before.lastEntry!, row.model);
      else if (origin) made = await this.engine.fork(this.conversations.get(origin.conversationId)!.engineId, origin.lastEntry!, row.model);
      else {
        const { text, hash } = this.instructions();
        made = { id: await this.engine.create(row.model, text), instructionsHash: hash };
      }
      const moved = new Set(go.map((item) => item.id));
      const branched = [...this.conversations.values()].some((one) => !one.removed && one.from && moved.has(one.from.exchange)) || [...this.items.values()].some((one) => {
        const to = one.kind === "ref" && !one.removed ? targetOf(one.text) : undefined;
        return !!to && "box" in to && to.answer !== undefined && moved.has(to.answer);
      });
      const old: ConversationRow = { ...row, id: crypto.randomUUID(), name: shortName(first.question), from: before ? { exchange: before.id } : row.from, mode: "ask", unread: false, pinned: false, removed: !branched };
      // One that was named after its first question gets its name from the new one.
      const name = !stay.length && row.name === shortName(first.question) ? "" : row.name;
      const next: ConversationRow = { ...row, engineId: made.id, instructionsHash: made.instructionsHash, name };
      await this.db.rewind(next, old, first.number, this.info.path, this.person);
      Object.assign(row, next);
      this.cuts.delete(row.id);
      for (const item of go) Object.assign(item, { conversationId: old.id, closed: true });
      this.exchanges.set(row.id, stay);
      this.exchanges.set(old.id, go);
      this.conversations = new Map([...this.conversations].flatMap(([id, one]) => (id === row.id ? [[id, one], [old.id, old]] : [[id, one]]) as [string, ConversationRow][]));
      this.tell({ type: "snapshot", ...this.snapshot() });
      this.isNew(row.id);
      await this.takeNow(row.id, b.questionId, b.question, b.items, b.named);
      return { earlier: old.id, removed: old.removed };
    });
  }

  private async add(id: string, wanted: ModelRef | undefined, from: { exchange: ExchangeRow; quote?: string } | undefined, tab: string, isPrivate = false): Promise<string> {
    const model = wanted && this.engine.complete(wanted);
    let made: { id: number; instructionsHash: string };
    if (from) {
      const parent = this.get(from.exchange.conversationId);
      made = await this.engine.fork(parent.engineId, from.exchange.lastEntry!, model);
    } else {
      const { text, hash } = this.instructions();
      made = { id: await this.engine.create(model, text), instructionsHash: hash };
    }
    const row: ConversationRow = {
      id,
      tab,
      name: "",
      engineId: made.id,
      from: from && { exchange: from.exchange.id, quote: from.quote },
      model,
      instructionsHash: made.instructionsHash,
      // A yes to file changes was given to the other conversation, not to this one.
      mode: "ask",
      unread: false,
      removed: false,
      private: isPrivate, pinned: false,
    };
    await this.db.addConversation(row, this.info.path, this.person);
    this.conversations.set(row.id, row);
    this.exchanges.set(row.id, []);
    this.tellInfo(row);
    return row.id;
  }

  async rename(conversationId: string, name: string): Promise<void> {
    const row = this.get(conversationId);
    const clean = name.trim().replace(/\s+/g, " ").slice(0, 120);
    if (!clean) throw new UserError("Give it a name.");
    const before = row.name;
    await this.db.setName(row.id, clean);
    row.name = clean;
    this.tellInfo(row);
    if (before) await this.inLine(() => this.relink(row.id, { title: before }));
  }

  async seen(conversationId: string): Promise<void> {
    const row = this.get(conversationId);
    if (!row.unread) return;
    row.unread = false;
    await this.db.setSeen(row.id, this.person);
    this.tellInfo(row);
  }

  /** These, and everything that branched from them on the same canvas, as far as `counts` says so. One on another canvas has all of its history itself. */
  private withBranches(ids: string[], counts: (row: ConversationRow) => boolean): Set<string> {
    const all = new Set(ids);
    // Oldest first, so a branch is always reached after its parent.
    for (const row of this.conversations.values()) {
      const parent = row.from && this.find(row.from.exchange)?.conversationId;
      if (counts(row) && parent && all.has(parent) && this.conversations.get(parent)!.tab === row.tab) all.add(row.id);
    }
    return all;
  }

  /** Moves a conversation and everything that branched from it to the bin. Returns what was moved. */
  async remove(conversationId: string, outside = false): Promise<string[]> {
    return this.inLine(async () => {
      const gone = this.withBranches([this.get(conversationId).id], (row) => !row.removed);
      if (outside) this.noneHidden(gone);
      for (const id of gone)
        if (this.exchanges.get(id)!.some((item) => !item.closed && item.state !== "failed"))
          throw new UserError("An agent is still working there. Stop it first.");
      for (const id of gone) this.mustBeFree(id, this.conversations.get(id)!.name || "New conversation");
      await this.setRemoved([...gone], true);
      return [...gone];
    });
  }

  /** An agent in another program does not see these, so it cannot know what it would do to them. */
  private noneHidden(ids: Iterable<string>): void {
    if ([...ids].some((id) => this.conversations.get(id)!.private)) throw new UserError("Conversations that the user hid from agents belong to this. Only the user can do this, in Wanderful.");
  }

  /** Brings conversations back, with whatever they branched from on the same canvas. */
  async restore(ids: string[], outside = false): Promise<void> {
    await this.inLine(async () => {
      const back = new Set<string>();
      for (const id of ids)
        for (let row = this.conversations.get(id); row; ) {
          if (row.removed) back.add(row.id);
          const parent: string | undefined = row.from && this.find(row.from.exchange)?.conversationId;
          const next: ConversationRow | undefined = parent === undefined ? undefined : this.conversations.get(parent);
          row = next?.tab === row.tab ? next : undefined;
        }
      if (outside) this.noneHidden(back);
      await this.setRemoved([...back], false);
    });
  }

  /**
   * Takes conversations out of the bin for good, with the branches of them that are there: those could not come back without them. The engine
   * cannot erase what was said, so it stays in the project's database, where nothing shows it.
   */
  async trash(ids: string[]): Promise<void> {
    await this.inLine(async () => {
      const gone = [...this.withBranches(ids.filter((id) => this.conversations.get(id)?.removed), (row) => row.removed)];
      await this.db.setTrashed(gone);
      for (const id of gone) {
        const row = this.conversations.get(id)!;
        row.trashed = true;
        this.tellInfo(row);
      }
    });
  }

  private async setRemoved(ids: string[], removed: boolean): Promise<void> {
    await this.db.setRemoved(ids, removed);
    for (const id of ids) {
      const row = this.conversations.get(id)!;
      row.removed = removed;
      row.trashed = undefined;
      this.tellInfo(row);
    }
    await this.shownAnew(ids);
  }

  /** Writes what a collapsed conversation says, when the user wants that and it is not there yet. Without one, its last answer shows. */
  private async sum(id: string): Promise<void> {
    const wanted = await this.helpers().catch(() => undefined);
    const [row, list] = [this.conversations.get(id), this.exchanges.get(id)];
    const last = list?.at(-1);
    if (!wanted?.on || this.closing || !row?.model || row.removed || !last?.closed || last.state !== "finished") return;
    // Those from before had no title, or were a list. Others were written with other instructions.
    const old = row.summary?.title === undefined || row.summary.words !== wanted.words || (!wanted.words && row.summary.text.startsWith("- "));
    if ((row.summary?.upTo === last.id && !old) || this.summing.get(id) === last.id) return;
    const said = list!.filter((one) => one.closed).map((one) => ({ question: one.question, answer: one.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n").trim() }));
    // A short answer says it best itself.
    if (said.reduce((sum, one) => sum + one.answer.length, 0) < SHORT) return;
    this.summing.set(id, last.id);
    try {
      const written = await summarise(this.models, row.model, wanted, row.name, said, this.left.signal);
      const summary = { ...written, upTo: last.id, words: wanted.words };
      await this.inLine(async () => {
        // It went on, or back to an earlier question, in the meantime.
        if (this.closing || this.exchanges.get(id)?.at(-1)?.id !== last.id) return;
        await this.db.setSummary(id, summary);
        row.summary = summary;
        // Until now it was called after its first question. A name that the user gave stays, and so does this one from now on.
        if (summary.title && row.name === shortName(list![0]!.question)) {
          const before = row.name;
          await this.db.setName(id, summary.title);
          row.name = summary.title;
          await this.relink(id, { title: before });
        }
        this.tellInfo(row);
      });
    } catch (error) {
      if (!this.closing) console.error(`No summary of "${row.name}":`, error instanceof Error ? error.message : error);
    } finally {
      if (this.summing.get(id) === last.id) this.summing.delete(id);
    }
  }

  /** Adds a frame, or changes its title, its colour or whether it is there. It never goes to another canvas. `colour`: null takes it off, and left out, as from a page of before there were colours, it stays. `boxes`: makes it a column with these. Null makes it a frame, and left out, it stays what it is. `maker`: the conversation whose agent does it. */
  async setFrame({ id, tab, title, removed, colour, boxes }: Omit<Frame, "colour" | "boxes"> & { colour?: string | null; boxes?: string[] | null }, maker?: string): Promise<void> {
    const wanted = tintOf(colour);
    await this.inLine(async () => {
      const known = this.frames.get(id);
      if (!known && (this.conversations.has(id) || this.items.has(id))) throw new UserError("This is not a frame.");
      if (!known && this.frames.size >= MAX_FRAMES) throw new UserError(`A project can have ${MAX_FRAMES} frames.`);
      const frame = { id, tab: known?.tab ?? this.tab(tab), title: title.replace(/\s+/g, " ").trim().slice(0, 80) || "Frame", removed, colour: colour === undefined ? known?.colour : wanted };
      const held = boxes === null ? undefined : boxes ? [...new Set(boxes)].filter((one) => this.items.get(one)?.tab === frame.tab) : known?.boxes;
      // A box is in one column at most: the last one that it was put in. One that is taken away, as by an undo, claims nothing.
      const others = boxes && held?.length && !removed ? [...this.frames.values()].filter((one) => one.id !== id && one.boxes?.some((box) => held.includes(box))) : [];
      for (const one of [...others.map((other): Frame => ({ ...other, boxes: other.boxes!.filter((box) => !held!.includes(box)) })), { ...frame, ...(held && { boxes: held }) }]) {
        await this.db.setFrame(one, this.person);
        this.frames.set(one.id, one);
        this.tell({ type: "frame", frame: one });
      }
      // What the user changes is the user's from then on.
      if (maker ? known : !this.grouped.has(id)) return;
      if (maker) this.grouped.set(id, maker);
      else this.grouped.delete(id);
      await this.db.setNote(GROUPED, JSON.stringify(Object.fromEntries(this.grouped)));
    });
  }

  /** The canvas of a box or a frame that a line can end at. */
  private endOn = (id: string) => (this.conversations.get(id) ?? this.items.get(id) ?? this.frames.get(id))?.tab;
  /** Whether both ends of a line are there, on its canvas. */
  private isDrawn = ({ tab, from, to }: Relation) => [from, to].every((id) => { const end = this.conversations.get(id) ?? this.items.get(id) ?? this.frames.get(id); return end?.tab === tab && !end.removed; });
  /** Adds lines between boxes or frames of one canvas, or changes them: all or none. One that the user changed is no longer the agent's. */
  async setRelations(wanted: readonly Omit<Relation, "madeBy">[], madeBy?: string): Promise<void> {
    await this.inLine(async () => {
      if (new Set([...this.relations.keys(), ...wanted.map((one) => one.id)]).size > MAX_RELATIONS) throw new UserError(`A project can have ${MAX_RELATIONS} lines, with those that were removed.`);
      const relations = wanted.map(({ id, tab, from, to, label, plain, removed }): Relation => {
        const known = this.relations.get(id);
        const one = { id, tab: known?.tab ?? this.tab(tab), from, to, label: label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL), plain, removed };
        // One that is taken away can have lost its ends.
        if (!removed && (from === to || this.endOn(from) !== one.tab || this.endOn(to) !== one.tab)) throw new UserError("A line goes from one box to another on the same canvas.");
        const same = known && known.from === from && known.to === to && known.label === one.label && known.plain === plain;
        return { ...one, madeBy: known ? (same ? known.madeBy : undefined) : madeBy };
      });
      await this.db.setRelations(relations, this.person);
      for (const one of relations) this.relations.set(one.id, one);
      this.tell({ type: "relations", relations });
    });
  }

  /** Gives a note a colour, or takes it off. Nothing about its words changes, so no agent is told of a change. */
  async setColour(id: string, colour: string | null): Promise<void> {
    const wanted = tintOf(colour);
    await this.inLine(async () => {
      const item = this.items.get(id);
      if (!item || item.removed) throw new UserError("This is not here.");
      if (item.kind !== "note") throw new UserError("Only notes and frames can have a colour.");
      await this.db.setColour(id, wanted);
      this.setItem({ ...item, colour: wanted });
    });
  }

  /** Marks boxes, frames and lines with a sign or a word. Null takes it off. */
  setBadges(wanted: readonly (readonly [id: string, text: string | null])[]): Promise<void> {
    return this.inLine(async () => {
      const next = new Map(this.badges);
      for (const [id, text] of wanted) {
        const words = text?.replace(/\s+/g, " ").trim();
        if (!words) next.delete(id);
        else if ([...words].length > MAX_BADGE) throw new UserError(`A mark has at most ${MAX_BADGE} letters.`);
        else if (![this.items, this.conversations, this.frames, this.relations].some((all) => all.has(id))) throw new UserError("This is not here.");
        else next.set(id, words);
      }
      await this.db.setNote(BADGES, JSON.stringify(Object.fromEntries(next)));
      this.badges = next;
      this.tell({ type: "badges", badges: Object.fromEntries(next) });
    });
  }

  /** Adds marks, or changes what they look like or whether they are there. They never go to another box or canvas. */
  async setMarks(sent: unknown[]): Promise<void> {
    if (sent.length > 500) throw new UserError("These are too many marks at once.");
    const wanted = sent.map(markOf);
    await this.inLine(async () => {
      const all = new Map([...this.marks.values(), ...wanted].map((one) => [one.id, one.removed]));
      const there = [...all.values()].filter((removed) => !removed).length;
      // Taking some away is always possible.
      if (wanted.some((one) => !one.removed) && (there > MAX_MARKS || all.size - there > MAX_GONE)) throw new UserError(`A project can have ${MAX_MARKS} drawings and comments.`);
      const marks = wanted.map((one): Mark => {
        const known = this.marks.get(one.id);
        if (known) return { ...known, look: one.look, removed: one.removed };
        const box = one.on === undefined ? undefined : this.conversations.get(one.on) ?? this.items.get(one.on);
        if (one.on !== undefined && !box) throw new UserError("The box for this mark is not there.");
        return { ...one, tab: this.tab(box?.tab ?? one.tab) };
      });
      await this.db.setMarks(marks, this.person);
      for (const mark of marks) this.marks.set(mark.id, mark);
      this.tell({ type: "marks", marks });
    });
  }

  /** A locked box is not removed, whoever asks. */
  private mustBeFree(id: string, title: string): void {
    if (this.layout.get(id)?.locked) throw new UserError(lockedSays(title));
  }

  /** Stores where things are on the map. `by` is the page that moved them. */
  /** How big boxes are on a page, for agents that arrange them. Nothing is stored: another page may show them another way. */
  private sizes = new Map<string, { w: number; h: number }>();
  setSizes(nodes: readonly NodeLayout[]): void {
    for (const { id, w, h } of nodes) if (w && h && (this.items.has(id) || this.conversations.has(id))) this.sizes.set(id, { w, h });
  }
  async setLayout(nodes: NodeLayout[], by: string): Promise<void> {
    const known = nodes.filter((node) => this.conversations.has(node.id) || this.items.has(node.id) || this.frames.has(node.id)).map((node) => withLock(this.layout.get(node.id), node));
    await this.db.setLayout(known, this.person);
    const folded = known.filter((node) => node.open === false && (this.layout.get(node.id)?.open ?? true) && this.conversations.has(node.id));
    for (const node of known) this.layout.set(node.id, node);
    for (const node of folded) void this.sum(node.id);
    if (known.length) this.tell({ type: "layout", nodes: known, by });
  }

  /** Stores a file's content and returns its name there. */
  addFile(bytes: Uint8Array): { hash: string } {
    if (!bytes.length) throw new UserError("This file is empty.");
    return { hash: this.files.add(bytes) };
  }
  file(hash: string): Promise<Uint8Array | undefined> {
    return this.files.read(hash);
  }

  /** A picture that an answer or a note names: a path from the project or the canvas folder, or a web address that the user asked to see. */
  async picture(address: string): Promise<Uint8Array> {
    if (/^https?:/i.test(address)) return webPicture(address);
    let named = address.replace(/^file:\/\//i, "");
    try {
      named = decodeURIComponent(named);
    } catch {} // a file name with a percent sign
    const root = realPath(this.info.path);
    // Also where the canvas kept its files before the user moved them out of there.
    const places = [root, this.boxes.dir, join(root, ".wanderful")];
    // Those of a gallery are beside its note, in the folder of its tab, whatever that is called now.
    const tabs = /^(\.\/)?files\//.test(named) ? places.flatMap((place) => foldersIn(place)) : [];
    for (const from of [...places, ...tabs]) {
      const path = realPath(resolve(from, named));
      if (reading(root, path) !== "allowed") continue;
      const file = Bun.file(path);
      if (!(await file.exists())) continue;
      if (file.size > MAX_PICTURE) throw new UserError("this picture is too large.");
      const bytes = await file.bytes();
      if (!imageType(bytes)) throw new UserError("this is not a PNG, JPEG, GIF or WebP picture.");
      return bytes;
    }
    throw new UserError("there is no such picture in the project.");
  }

  /** How a picture is taken from the web. Tests put their own here. */
  webPicture: (address: string) => Promise<Uint8Array> = webPicture;
  /** Saves pictures from the web with the canvas's files, and gives the note that shows them. */
  private async gallery(id: string, tab: string, text: string, pictures: WebPicture[]): Promise<{ text: string; missing: string[] }> {
    if (!pictures.length || pictures.length > MAX_GALLERY) throw new UserError(`A gallery takes 1 to ${MAX_GALLERY} pictures.`);
    const plain = (words: string) => words.replace(/[\[\]\s]+/g, " ").trim().slice(0, 120);
    const words = text.trim() || "# Pictures";
    const home = (await this.inLine(() => this.boxes.folderOf(tab))) ?? "";
    // From the note, which is in the same folder.
    const beside = join("files", `${fileName(titleOf("note", words), "")} ${id.slice(0, 4)}`);
    const folder = join(home, beside);
    const got = await Promise.all(
      pictures.map(async ({ address, name, from }, index) => {
        try {
          const bytes = await this.webPicture(address);
          const path = join(beside, `${index + 1} ${fileName(plain(name), `.${imageType(bytes)!.slice(6).replace("jpeg", "jpg")}`)}`);
          const target = join(this.boxes.dir, home, path);
          await mkdir(dirname(target), { recursive: true });
          // Not through a link that leads out of the canvas's folder.
          if (realPath(dirname(target)) !== join(realPath(this.boxes.dir), folder)) throw new UserError("The folder for pictures leads somewhere else.");
          await writeFile(target, bytes);
          const page = from && URL.canParse(from) && /^https?:$/.test(new URL(from).protocol) ? new URL(from).href : undefined;
          return { picture: `![${plain(name)}](${path.split("/").map(addressed).join("/")})`, page: page && `[${plain(name)}](${page.replaceAll("(", "%28").replaceAll(")", "%29")})` };
        } catch (error) {
          return { problem: `${plain(name)}: ${error instanceof Error ? error.message : error}` };
        }
      }),
    );
    const shown = got.flatMap((one) => one.picture ?? []);
    const missing = got.flatMap((one) => one.problem ?? []);
    if (!shown.length) throw new UserError(`None of the pictures could be loaded. ${missing.join("; ")}`);
    const pages = [...new Set(got.flatMap((one) => one.page ?? []))];
    return { text: [words, shown.join("\n"), pages.length ? `From: ${pages.join(", ")}` : ""].filter(Boolean).join("\n\n"), missing };
  }

  /** Puts something on the map. The page makes the id, so sending it twice is harmless. */
  async addItem(wanted: NewItem, more: More = {}): Promise<void> {
    await this.inLine(async () => {
      const maker = more.madeBy && this.find(more.madeBy)?.conversationId;
      const there = this.items.get(wanted.id);
      // Cut off between making it and remembering that its agent knows it.
      if (maker && there?.kind === "note" && wanted.kind === "note" && there.text === wanted.text?.replaceAll("\r\n", "\n")) await this.sees(maker, there);
      if (there || this.conversations.has(wanted.id)) return;
      if (wanted.from !== undefined) return this.addExisting(wanted.id, wanted.from, { ...more, tab: this.tab(more.tab ?? wanted.tab), pinned: wanted.pin === true });
      const { id } = wanted;
      const tab = this.tab(more.tab ?? wanted.tab);
      let text = wanted.text?.replaceAll("\r\n", "\n") ?? "";
      let gives: Item["gives"] = "all";
      let file: FileRef | undefined, small: FileRef | undefined;
      const stored = async (hash: string) => {
        const bytes = await this.files.read(hash);
        if (!bytes) throw new UserError("This file did not arrive. Add it again.");
        return bytes;
      };
      // A Markdown file is a note: shown and changed like the ones that were written here.
      const words = wanted.kind === "file" && /\.(md|markdown)$/i.test(wanted.name ?? "") ? readNote(await stored(wanted.file?.hash ?? "")) : undefined;
      const fileName = words === undefined ? undefined : wanted.name;
      const kind = words === undefined ? wanted.kind : "note";
      text = words ?? text;
      if (kind === "note") {
        if (text.length > MAX_NOTE) throw new UserError("This text is too long for a note. Save it as a file and add that.");
        if (text.length > MAX_SENT) gives = "part";
      } else if (kind === "link") {
        const address = URL.parse(text.trim());
        if (!address || !/^https?:$/.test(address.protocol) || text.length > 4000) throw new UserError("This is not a web address.");
        text = address.href;
        gives = "name";
      } else if (kind === "ref") {
        text = this.pointed(text);
      } else {
        // A picture that can be drawn on is told apart by this word.
        text = kind === "image" && text === "sketch" && wanted.small ? text : "";
        const bytes = await stored(wanted.file?.hash ?? "");
        const seen = imageType(bytes);
        file = { hash: wanted.file!.hash, mime: seen ?? (wanted.file!.mime.slice(0, 100) || "unknown type"), size: bytes.length };
        if (kind === "image") {
          if (wanted.small) {
            const copy = await stored(wanted.small);
            small = { hash: wanted.small, mime: imageType(copy) ?? "", size: copy.length };
          }
          const sent = small ?? file;
          if (!imageType(small ? await stored(small.hash) : bytes)) throw new UserError("This kind of picture is not supported.");
          if (sent.size > MAX_IMAGE) throw new UserError("This picture is too large.");
        } else {
          const words = isPdf({ kind, file, title: titleOf(kind, "", wanted.name) }) ? undefined : textOf(bytes);
          gives = words === undefined ? "name" : words.length > MAX_SENT ? "part" : "all";
          if (words !== undefined) file.chars = words.length;
          if (words !== undefined && isHtml(wanted.name)) text = pageWidth(words);
        }
      }
      if (wanted.attach) this.mayAttach({ kind, text }, wanted.attach);
      const title = kind === "ref" ? titleNow({ title: "" }, originalOf(this.canvas(undefined, false, true), { text })).slice(0, 120) : titleOf(kind, text, fileName ? undefined : wanted.name);
      const item: Item = { id, tab, kind, title, text, file, small, version: 1, gives, attached: wanted.attach ? [wanted.attach] : [], removed: false, private: false, pinned: wanted.pin === true, ...more };
      await this.db.addItem(item, this.person);
      try {
        await this.boxes.add(item, { name: fileName });
      } catch (error) {
        await this.db.dropItem(id);
        throw error;
      }
      this.setItem(this.boxes.described(item));
      if (maker && kind === "note") await this.sees(maker, this.items.get(id)!);
    });
    // What the user brings is read right away. Of what an agent brings only links to sites that a plugin knows, because an address
    // can carry words to its site. All others wait for the user's click, unless the user chose otherwise.
    const item = this.items.get(wanted.id);
    if (item?.version === 1 && !item.removed && (!more.madeBy || (item.kind === "link" && (Project.previewed(item.text)?.agents || Project.known(item.text))))) this.readItem(wanted.id, true);
  }

  /** What a new reference points to, as its text. One to another reference points to the same as that one. */
  private pointed(text: string): string {
    const to = targetOf(text);
    if (!to) throw new UserError("This is not a reference.");
    const there = (tab: string) => this.tabs.some((one) => one.id === tab && !one.removed);
    const gone = new UserError("What this points to is not here any more.");
    if ("canvas" in to) {
      if (!there(to.canvas)) throw gone;
      return targetText(to);
    }
    const item = to.answer === undefined ? this.items.get(to.box) : undefined;
    if (item?.kind === "ref" && !item.removed) return this.pointed(item.text);
    const exchange = to.answer === undefined ? undefined : this.find(to.answer);
    if (exchange && (!exchange.closed || exchange.lastEntry === undefined)) throw new UserError("Wait until this answer has ended.");
    const found = item ?? this.conversations.get(to.answer === undefined ? to.box : (exchange?.conversationId ?? ""));
    if (!found || found.removed || !there(found.tab)) throw gone;
    return targetText({ ...to, box: found.id });
  }
  /** Fails when a box cannot go with the questions of a conversation. */
  private mayAttach({ kind, text }: Pick<Item, "kind" | "text">, conversationId: string): void {
    this.get(conversationId);
    // It would send itself again after each of its answers.
    if (kind === "ref" && text === targetText({ box: conversationId })) throw new UserError("This is a reference to this same conversation.");
  }

  /** Boxes and conversations with something new since the last `renew`. */
  private outdated = new Set<string>();
  /** A box has a new version, or a conversation a new answer. */
  private isNew(id: string): void {
    const text = targetText({ box: id });
    if (![...this.items.values()].some((one) => one.kind === "ref" && one.text === text)) return;
    this.outdated.add(id);
    void this.inLine(() => this.renew()).catch((error) => {
      if (!this.closing) console.error("references", error);
    });
  }
  /** References to them get a new version, so that what is there now goes with the next question. One that nobody was given yet has it anyway. */
  private async renew(): Promise<void> {
    if (!this.outdated.size) return;
    const changed = new Set(this.outdated);
    this.outdated.clear();
    for (const item of [...this.items.values()]) {
      const to = item.kind === "ref" ? targetOf(item.text) : undefined;
      if (!to || !("box" in to)) continue;
      // An answer never changes, but it can be hidden or removed.
      if (!changed.has(to.answer === undefined ? to.box : to.answer) || !this.wasGiven(item)) continue;
      const next = { ...item, version: item.version + 1 };
      await this.db.setItem(next);
      this.setItem(next);
    }
  }
  /** Whether an agent knows a box as it is now. */
  private wasGiven = ({ id, version }: Item) => [...this.exchanges.values()].flat().some((exchange) => [...exchange.used, ...(exchange.seen ?? []), ...(exchange.told ?? [])].some((one) => one.id === id && one.version === version));
  /** The same, also when it knows it by a reference. */
  private isKnown = (item: Item) => this.wasGiven(item) || [...this.items.values()].some((one) => one.kind === "ref" && one.text === targetText({ box: item.id }) && this.wasGiven(one));
  /** What was hidden, removed or brought back is something else for who has a reference to it. */
  private async shownAnew(ids: Iterable<string>): Promise<void> {
    for (const id of ids) {
      this.outdated.add(id);
      for (const one of this.exchanges.get(id) ?? []) this.outdated.add(one.id);
    }
    await this.renew();
  }

  /** The text of a file or of what a link leads to, when there is any. */
  /** Its text as agents get it: that of a PDF with the notes on it. */
  private async givenOf(item: Item): Promise<string | undefined> {
    const text = await this.wordsOf(item);
    if (!item.layer) return text;
    try {
      return withNotes(text, readNotes(this.boxes.notesOf(item.id)?.text ?? '{"notes":[]}').notes);
    } catch (error) {
      if (error instanceof UserError) return text;
      throw error;
    }
  }
  private async wordsOf(item: Item): Promise<string | undefined> {
    const from = wordsRef(item);
    const bytes = from && (await this.files.read(from.hash));
    return bytes && textOf(bytes);
  }

  /** Reads what is behind an address. Tests put their own here. */
  static reader: (address: string, only?: boolean) => Promise<LinkFound> = (address, only) => readLink(address, { reader: (address) => new Plugins().reader(address), previewer: (address) => new Plugins().previewer(address) }, only);
  /** Whether a plugin that is on names the site of an address. Tests put their own here. */
  static known = (address: string) => !!new Plugins().reader(address);
  /** What the plugins would do with an address. Tests put their own here. */
  static previewed = (address: string) => new Plugins().previewed(address);
  /** Who gives the text of a file with this name. Tests put their own here. */
  static fileReader = (name: string): FileTextOf | undefined => new Plugins().fileReader(name);
  /** What could read boxes, when it were on. */
  static help = (): { on: PluginInfo[]; help: PluginHelp } => { const plugins = new Plugins(); return { on: plugins.list(), help: plugins.help() }; };
  /** The plugin that could read a box whose content nobody knows, for agents. */
  private helpFor(item: Item): string | undefined {
    if (item.kind !== "file" && item.kind !== "link") return undefined;
    const { on, help } = Project.help();
    const found = helpFor(item, on, help);
    return found?.reads ? found.plugin.name : undefined;
  }
  private reader = Project.reader;
  /** Searches the web for agents. Tests put their own here. */
  static web = { through: searchesThrough, search: searchWeb };
  static still: (id: string) => Promise<Uint8Array> = stillOf;
  private still = Project.still;

  /** Texts that are being fetched. A question waits for those that go with it. */
  private readings = new Map<string, Promise<void>>();
  /** What the page says about them. Kept apart, so that another change to the box cannot bring an older one back. */
  private readState = new Map<string, NonNullable<Item["reading"]>>();
  private async textsOf(items: readonly string[] = []): Promise<void> {
    const texts = items.flatMap((one) => {
      const item = this.items.get(one);
      const to = item?.kind === "ref" ? targetOf(item.text) : undefined;
      return this.readings.get(to && "box" in to ? to.box : one) ?? [];
    });
    if (texts.length) await Promise.race([Promise.all(texts), Bun.sleep(20_000)]);
  }
  /** Gets the text of a link or a PDF. Takes a while, and nothing else waits for it. `added`: by itself, for a new box. */
  readItem(id: string, added = false): void {
    const item = this.item(id);
    if (!canRead(item) || this.readings.has(id)) return;
    const say = (state: Item["reading"]) => {
      if (state) this.readState.set(id, state);
      else this.readState.delete(id);
      const now = this.items.get(id);
      if (now && !this.closing) this.setItem(now);
    };
    const quiet = item.kind === "link" && Project.previewed(item.text)?.quiet ? { quiet: true as const } : {};
    say(quiet);
    const work = this.fetchText(item, added)
      .then(() => say(undefined), (error) => {
        if (!(error instanceof UserError)) console.error("read", error);
        say({ problem: error instanceof UserError ? error.message : "The text could not be fetched.", ...quiet });
      })
      .finally(() => this.readings.delete(id));
    this.readings.set(id, work);
  }
  private async fetchText(item: Item, added: boolean): Promise<void> {
    const video = item.kind === "link" ? videoOf(item.text) : undefined;
    // Also when there are no captions. Without the still, the box is only plainer.
    const still = video && this.addStill(item.id, video.id).catch(() => {});
    try {
      await this.fetchWords(item, added);
    } finally {
      await still;
    }
  }
  private async addStill(id: string, video: string): Promise<void> {
    const bytes = await this.still(video);
    if (this.closing) return;
    await this.inLine(async () => {
      const now = this.items.get(id)!;
      if (now.removed) return;
      // Not a new version: for an agent nothing changed.
      const next: Item = { ...now, small: { hash: this.files.add(bytes), mime: imageType(bytes)!, size: bytes.length } };
      await this.db.setItem(next);
      this.setItem(next);
    });
  }
  private async fetchWords(item: Item, added: boolean): Promise<void> {
    if (item.kind === "file" && !isPdf(item) && item.file!.size > MAX_READ_ONLY) throw new UserError(`Plugins read files of up to ${MAX_READ_ONLY / 1e6} MB, and this one is larger.`);
    const bytes = item.kind === "file" ? await this.files.read(item.file!.hash) : undefined;
    if (item.kind === "file" && !bytes) throw new UserError("The file is not there any more.");
    const made = readerOf(item);
    if (made && bytes) return this.keepMade(item, await made(bytes));
    const { title, text, problem, card, sound, plain }: LinkFound = bytes ? await readApart({ kind: "pdf", name: item.title }, bytes) : await this.reader(item.text, added && item.madeBy !== undefined && !Project.previewed(item.text)?.agents);
    if (this.closing) return;
    // What a plugin got before is better than what is found without it.
    await (text && !(problem && item.file) ? this.keepWords(item, title, text, { card, sound, plain }) : this.keepTitle(item, title));
    if (problem) throw new UserError(problem);
    if (!text && !added && videoOf(item.text)) throw new UserError(NO_VIDEO);
  }
  /** Only the name was found. A text that is there from before stays. */
  private async keepTitle(item: Item, title: string): Promise<void> {
    await this.inLine(async () => {
      const now = this.items.get(item.id)!;
      if (now.removed || !title || now.title !== titleOf("link", now.text)) return;
      const next: Item = { ...now, title: titleOf("link", now.text, title), version: now.version + 1 };
      await this.db.setItem(next);
      this.setItem(next);
    });
  }
  /** What a plugin says of a file. The file stays as it is, and so does what is known of it. */
  private async keepMade(item: Item, text: string | undefined): Promise<void> {
    await this.inLine(async () => {
      const now = this.items.get(item.id);
      if (this.closing || !now || now.removed || now.file!.hash !== item.file!.hash) return;
      const small = text === undefined ? undefined : this.markdown(text);
      if (small?.hash === now.small?.hash) return;
      const next: Item = { ...now, small, version: now.version + (this.isKnown(now) ? 1 : 0) };
      await this.db.setItem(next);
      this.setItem(next);
    });
  }
  /** Files that a plugin was asked about, with the content they had then. */
  private asked = new Map<string, string>();
  /** Reads files that a plugin knows and that nobody read yet: after a change, or because the plugin is new. */
  private readFiles(): void {
    for (const item of this.items.values()) {
      if (item.kind !== "file" || item.removed || item.small || item.problem || this.asked.get(item.id) === item.file!.hash || this.readings.has(item.id)) continue;
      this.asked.set(item.id, item.file!.hash);
      if (readerOf(item)) this.readItem(item.id, true);
    }
  }
  private async keepWords(item: Item, title: string, facts: string, { card: found, sound: offer, plain }: Pick<LinkFound, "card" | "sound" | "plain">): Promise<void> {
    await this.inLine(async () => {
      await this.boxes.check(true); // what was written in the file by hand is saved first
      const now = this.items.get(item.id)!;
      // Removed or changed in the meantime.
      if (now.removed || (item.kind === "file" && now.file!.hash !== item.file!.hash)) return;
      // What was made of its sound stays when only the page is read again. It took time, and maybe money.
      const said = now.sound?.said && now.file ? saidIn(textOf((await this.files.read(now.file.hash)) ?? new Uint8Array()) ?? "") : undefined;
      const text = said === undefined ? facts : joined(facts, said);
      const from = offer ?? (said === undefined ? undefined : now.sound);
      const sound = from && { ...from, said: said === undefined ? undefined : (true as const) };
      const ref = { ...this.markdown(text), ...(plain && { plain }) };
      // The card goes with this text. An earlier one would say something else.
      const card = found && { ...found, picture: found.picture && { hash: this.files.add(found.picture), mime: imageType(found.picture)!, size: found.picture.length } };
      const next: Item = { ...now, ...(now.kind === "link" ? { file: ref, card, sound, title: now.title === titleOf("link", now.text) ? titleOf("link", now.text, title) : now.title } : { small: ref }), gives: text.length > MAX_SENT ? "part" : "all", version: now.version + 1 };
      if (next.kind === "link") return this.boxes.fill(next);
      await this.db.setItem(next);
      this.setItem(next);
    });
  }

  private markdown(text: string): FileRef {
    const words = new TextEncoder().encode(text);
    return { hash: this.files.add(words), mime: "text/markdown", size: words.length, chars: text.length };
  }

  /** The text of what a reference leads to is asked for as that of the box itself. */
  private wantsText = (me: string, call: string, box: string, more: boolean) => this.texts.wanted(me, call, followed(this.canvas(me), box), more);
  /** Texts that agents ask for. */
  private texts!: Texts;
  private textsWith = (hears: Hears) => new Texts({
    seen: (me) => {
      const { tab } = this.get(me);
      const { items } = this.canvas(me);
      return [...items.filter((one) => one.tab === tab), ...items.filter((one) => one.tab !== tab)];
    },
    get: (id) => this.items.get(id),
    add: (me, id, address) => {
      const { tab, private: hidden } = this.get(me);
      return this.addItem({ id, kind: "link", text: address }, { tab, private: hidden, madeBy: this.running(me)?.id });
    },
    read: (id) => this.readItem(id),
    isRead: (id) => this.readings.has(id),
    soundOf: (id) => this.soundOf(id),
  }, hears);
  /** Whether the user did meanwhile what an agent is asking for. */
  private lookAtTexts({ id, kind, text }: Item): void {
    if (![...this.waiting.values()].some((one) => one.text)) return;
    void this.lookAgain(({ text: of }) => !!of && (of.box === id || (kind === "link" && of.address === text))).catch(() => {});
  }

  /** How far the sound of a box is on its way to text. The jobs say it. */
  hearing: (id: string) => Hearing | undefined = () => undefined;
  /** There is something new about that. */
  heard(id: string): void {
    const item = this.items.get(id);
    if (item && !this.closing) this.setItem(item);
  }
  has = (id: string): boolean => this.items.get(id)?.removed === false;
  /** Where the sound of a box is. */
  soundOf(id: string): { title: string; from: Source } {
    const { title, text, kind, file, sound } = this.item(id);
    if (sound) return { title, from: { kind: "link", address: text, plugin: sound.plugin, want: sound.want, values: sound.values } };
    if (isSound({ kind, file, title })) return { title, from: { kind: "file", hash: file!.hash } };
    throw new UserError("There is no sound here that is known.");
  }
  /** Puts what is said below the facts of a link, or makes it the text of a recording. */
  async keepSaid(id: string, from: Source, said: string): Promise<void> {
    await this.inLine(async () => {
      await this.boxes.check(true);
      const now = this.item(id);
      if (from.kind === "file") {
        if (now.file?.hash !== from.hash) throw new UserError("The recording was changed in the meantime.");
        const next: Item = { ...now, small: this.markdown(joined(`# ${plain(now.title)}`, said)), gives: said.length > MAX_SENT ? "part" : "all", version: now.version + 1 };
        await this.db.setItem(next);
        return this.setItem(next);
      }
      const facts = now.file && textOf((await this.files.read(now.file.hash)) ?? new Uint8Array());
      const text = joined(facts ?? `# ${plain(now.title)}\n\n${now.text}`, said);
      const sound = { plugin: from.plugin, want: from.want, values: from.values, ...now.sound, said: true as const };
      await this.boxes.fill({ ...now, file: this.markdown(text), sound, gives: text.length > MAX_SENT ? "part" : "all", version: now.version + 1 });
    });
  }

  /** Files in the project that are not on the canvas. Without those that may hold secrets. */
  others(): string[] {
    return this.boxes.others().filter((path) => !holdsSecrets(path));
  }

  /** Puts a file that is already in the project on the map. It stays where it is, and the box follows it. */
  private async addExisting(id: string, path: string, more: More & { tab: string }): Promise<void> {
    const found = !holdsSecrets(path) && this.boxes.isFree(path) ? await this.boxes.inProject(path) : undefined;
    if (!found) throw new UserError("There is no such file in the project that can be shown, or it is on the canvas already. A new file has to be written first.");
    const { bytes, stamp } = found;
    const name = basename(path);
    const words = bytes && /\.(md|markdown)$/i.test(name) ? readNote(bytes) : undefined;
    const base = { id, version: 1, attached: [], removed: false, private: false, pinned: false, ...more };
    let item: Item;
    if (words !== undefined) item = { ...base, kind: "note", title: titleOf("note", words), text: words, gives: words.length > MAX_SENT ? "part" : "all" };
    else {
      const picture = bytes && imageType(bytes);
      const text = bytes && !picture && !/\.pdf$/i.test(name) ? textOf(bytes) : undefined;
      const gives = picture ? (stamp.size > MAX_IMAGE ? "name" : "all") : text === undefined ? "name" : text.length > MAX_SENT ? "part" : "all";
      if (bytes && stamp.size <= MAX_KEPT) this.files.add(bytes);
      item = { ...base, kind: picture ? "image" : "file", title: name, text: text !== undefined && isHtml(name) ? pageWidth(text) : "", file: { hash: stamp.hash, mime: picture ?? (Bun.file(name).type || "unknown type"), size: stamp.size, chars: text?.length }, gives };
    }
    await this.db.addItem(item, this.person);
    await this.boxes.follow(id, path);
    this.setItem(this.boxes.described(item));
    // Its agent knows of it, but may not have read it.
    const maker = more.madeBy && this.find(more.madeBy)?.conversationId;
    if (maker && item.kind === "note") await this.sees(maker, item, []);
  }

  /** A conversation that names boxes by their titles, and not what is hidden. */
  private plainText(id: string, { of, hides }: Names): string {
    return transcriptOf(this.get(id).name, this.exchanges.get(id)!.map(toExchange), { of: (id, title) => of(id, title) && safe(title), hides, made: () => [] });
  }

  /** A canvas for an export. `ids`: only these boxes, and with `hidden` also those that are hidden. `root`: what the folder holds that paths start from. */
  async board(tab: string, which: { ids?: readonly string[]; hidden?: boolean; root?: string } = {}): Promise<Board> {
    const board = await this.describeTab(tab, which);
    if (!board.boxes.length) throw new UserError("There is nothing here to export.");
    return board;
  }
  /** The file of a box for an export, if it has one that is still there. */
  contentOf = async (id: string, small = false): Promise<Uint8Array | undefined> => {
    const item = this.items.get(id);
    const file = (small && item?.small) || item?.file;
    if (!item || item.removed || !file) return undefined;
    try {
      return await this.file(file.hash);
    } catch (error) {
      if (error instanceof UserError) return undefined;
      throw error;
    }
  };
  private async describeTab(tab: string, { ids, hidden, root }: { ids?: readonly string[]; hidden?: boolean; root?: string }): Promise<Board> {
    const canvas = this.canvas();
    const on = canvas.tabs.find((one) => one.id === tab);
    if (!on) throw new UserError("This canvas is not there any more.");
    const wanted = (one: { id: string; tab: string; removed: boolean; private: boolean }) => one.tab === tab && !one.removed && (ids ? ids.includes(one.id) && (!one.private || !!hidden) : !one.private);
    const start = rootOf(this.boxes.dir, root);
    const from = (path: string | undefined) => (path && existsSync(path) ? relative(start, path) : undefined);
    const names = this.namesIn(canvas)("");
    const talks = [...this.conversations.values()].filter(wanted);
    const kept = (id: string) => { const path = this.boxes.talks.pathOf(id); return path && join(this.boxes.dir, path); };
    const board = boardOf({
      project: this.info.name, name: on.name, part: !!ids,
      conversations: talks.map(({ id, name, from: start }) => ({ id, name, from: start, path: from(kept(id)), text: this.exchanges.get(id)!.some((one) => one.closed) ? this.plainText(id, names) : "" })),
      items: await Promise.all([...this.items.values()].filter(wanted).map(async (item) => ({
        ...item, found: await this.wordsOf(item), path: from(this.boxes.pathOf(item.id)),
        // The name of a reference is that of what it points to, and that can be hidden.
        title: item.kind === "ref" ? titleNow(item, originalOf(canvas, item)) : item.title,
      }))),
      exchanges: talks.flatMap(({ id }) => this.exchanges.get(id)!.map(toExchange)),
      frames: [...this.frames.values()].filter((one) => one.tab === tab && !one.removed),
      relations: this.relationsOn(tab, () => true),
      layout: this.layout,
    });
    if (JSON.stringify(board).length > MAX_BOARD) throw new UserError("This is too much to export at once. Choose fewer boxes.");
    return board;
  }

  /** Makes a note of a conversation: what was asked and answered. */
  async saveConversation(conversationId: string, id: string): Promise<void> {
    // Agents can read it on the canvas, so it does not name what is hidden from them.
    const text = this.plainText(conversationId, this.namesIn(this.canvas())(""));
    if (text.length > MAX_NOTE) throw new UserError("This conversation is too long for one note.");
    // A note of a hidden conversation is hidden too.
    await this.addItem({ id, kind: "note", text }, { tab: this.get(conversationId).tab, private: this.get(conversationId).private });
  }

  /** Changes a note. What an agent was already given stays as it was. `stamp`: which content of its file was changed. `keep`: the words before stay in any case. `check`: throws when a plugin may not change a note with these words. */
  async editItem(id: string, wanted: string, stamp?: string, keep = false, check?: (words: string) => void): Promise<{ stamp?: string }> {
    return this.inLine(async () => {
      const item = this.item(id);
      const text = wanted.replaceAll("\r\n", "\n");
      if (item.kind !== "note") throw new UserError("Only notes can be edited.");
      check?.(item.text);
      if (text === item.text && !item.problem) return { stamp: item.stamp };
      await this.write(item, text, stamp, keep || this.isKnown(item) || this.boxes.wroteElsewhere(item));
      return { stamp: this.items.get(id)!.stamp };
    });
  }
  /** `keep`: the words before stay as a version. */
  /** Takes what was drawn on a sketch: the file with its strokes, and the picture of it that agents are sent. */
  async redraw(id: string, hash: string, small: string, based: string): Promise<{ hash: string }> {
    return this.inLine(async () => {
      const item = this.item(id);
      if (item.kind !== "image" || item.text !== "sketch") throw new UserError("Only sketches can be drawn on.");
      const [bytes, picture] = await Promise.all([this.files.read(hash), this.files.read(small)]);
      if (!bytes || !picture) throw new UserError("This sketch did not arrive. Draw something to try again.");
      if (!textOf(bytes)?.startsWith("<svg ") || imageType(picture) !== "image/png" || picture.length > MAX_IMAGE) throw new UserError("This sketch cannot be saved.");
      const given = [...this.exchanges.values()].flat().flatMap((exchange) => exchange.used);
      const known = this.isKnown(item);
      const next: Item = { ...item, file: { hash, mime: "image/svg+xml", size: bytes.length }, small: { hash: small, mime: "image/png", size: picture.length }, gives: "all", version: item.version + (known ? 1 : 0) };
      await this.boxes.redraw(next, bytes, based);
      // Nobody was given what was there before, and it would be one more copy for every pause of the pen.
      const used = new Set([...[...this.items.values()].flatMap((one) => [one.file?.hash, one.small?.hash, one.card?.picture?.hash]), ...given.map((one) => one.image?.hash)]);
      if (!known) for (const old of [item.file, item.small]) if (old && !used.has(old.hash)) this.files.drop(old.hash);
      return { hash };
    });
  }

  /** Takes new words for a text file on the canvas, from a plugin. `based`: the content that was changed. `check`: throws when this plugin may not change a file of this name. */
  async rewrite(id: string, words: string, based: string, check?: (name: string) => void): Promise<{ hash: string }> {
    return this.inLine(async () => {
      const item = this.item(id);
      check?.(item.title);
      if (!isTextFile(item)) throw new UserError("Only text files can be changed like this.");
      const bytes = new TextEncoder().encode(words);
      if (bytes.length > MAX_DATA) throw new UserError("This has become too big to save.");
      const { hash } = this.addFile(bytes);
      const old = item.file!.hash;
      if (hash === old) return { hash };
      const all = [...this.exchanges.values()].flat();
      const known = this.isKnown(item);
      const used = (one: string) => [...this.items.values()].some((item) => item.file?.hash === one || item.small?.hash === one || item.card?.picture?.hash === one) || all.some((exchange) => exchange.used.some(({ image }) => image?.hash === one));
      try {
        await this.boxes.redraw({ ...item, file: { ...item.file!, hash, size: bytes.length, chars: words.length }, small: undefined, gives: words.length > MAX_SENT ? "part" : "all", version: item.version + (known ? 1 : 0) }, bytes, based, "file");
      } catch (error) {
        if (!used(hash)) this.files.drop(hash);
        throw error;
      }
      // Nobody was given what was there before, and it would be one more copy for every change.
      if (!known && !used(old)) this.files.drop(old);
      return { hash };
    });
  }

  private async write(item: Item, text: string, stamp: string | undefined, keep: boolean): Promise<void> {
    if (text.length > MAX_NOTE) throw new UserError("This text is too long for a note.");
    await this.boxes.edit({ ...item, text, title: titleOf("note", text), gives: text.length > MAX_SENT ? "part" : "all", version: item.version + (keep ? 1 : 0) }, stamp);
  }

  /** Remembers what an agent has read of a box or a conversation, with the question it works on. `ranges`: all that it has of it. */
  private async sees(me: string, of: { id: string; version: number; title: string; text: string; length?: number }, ranges: readonly Range[] = [[0, of.text.length]]): Promise<void> {
    const exchange = this.running(me);
    if (!exchange) return;
    const now = { ...this.seenAs(me, of, ranges), length: of.length };
    // An earlier version that it has all of is what changes are shown against.
    exchange.seen = [...(exchange.seen ?? []).filter((one) => one.id !== of.id || (one.all && !now.all && one.version !== now.version)), now];
    this.tell({ type: "exchange", exchange: toExchange(exchange) });
    await this.db.setExchangeSeen(exchange.id, exchange.seen);
  }
  private seenAs(me: string | undefined, { id, version, title, text, sections }: { id: string; version: number; title: string; text: string; sections?: Doc["sections"] }, ranges: readonly Range[]): SeenItem {
    const whole = ranges.some(([from, to]) => from === 0 && to >= text.length);
    return seenOf({ id, version, title, length: text.length }, whole ? [] : (sections ?? sectionsOf(text)), ranges, me === undefined ? undefined : this.cuts.get(me));
  }
  /** What an agent still has of a box in its version now, as given or opened. */
  private hasOf(me: string, id: string, version: number): Range[] {
    return this.lineFor(me).flatMap((one) => {
      const seen = (one.seen ?? []).filter((it) => it.id === id);
      if (seen.length) return seen.filter((it) => it.version === version).flatMap(rangesOf);
      // From before that was stored: a long one was given only up to here.
      return (one.used ?? []).some((it) => it.id === id && it.version === version && !it.named && !it.card) ? [[0, MAX_SENT] as Range] : [];
    });
  }
  /** The same for anything that it opens. Of a conversation it also knows what it took part in itself, or branched from. */
  private hasRead(me: string, doc: Doc): Range[] {
    if (doc.kind !== "conversation") return this.hasOf(me, doc.id, doc.version).map(([from, to]) => [from, Math.min(to, doc.text.length)]);
    const cut = this.cuts.get(me) ?? 0;
    const own = new Set(this.lineFor(me).filter(({ id }) => (this.find(id)!.firstEntry ?? Infinity) >= cut).map((one) => one.id));
    const opened = this.lineFor(me).flatMap((one) => one.seen ?? []).filter((one) => one.id === doc.id && one.length !== undefined && one.length <= doc.text.length && printOf(doc.text.slice(0, one.length)) === one.version);
    return [...doc.sections.filter((one) => own.has(one.id!)).map(({ from, to }): Range => [from, to]), ...opened.flatMap(rangesOf)];
  }
  private running = (me: string) => this.exchanges.get(me)!.find((one) => !one.closed && ["running", "waiting", "held"].includes(one.state));
  /** The exchanges that an agent knows, oldest first. */
  private lineFor = (me: string) => pathOf(me, [...this.conversations.values()], this.remembered(me));
  /** Where each conversation was last shortened, as far as was looked. */
  private cuts = new Map<string, number>();
  private async lookForCut(me: string): Promise<void> {
    this.cuts.set(me, await this.engine.shortened(this.get(me).engineId));
  }
  /** All exchanges, without what the agent of one conversation got before its conversation was shortened: it may not have that any more. */
  private remembered(me: string): Exchange[] {
    const cut = this.cuts.get(me) ?? 0;
    return [...this.exchanges.values()].flat().map((row) => {
      const one = toExchange(row);
      if (!cut) return one;
      const gone = row.firstEntry !== undefined && row.firstEntry < cut;
      const seen = one.seen?.filter(({ after = 0 }) => after >= cut);
      // It may have gone out as only the changed lines, and what they changed is forgotten.
      const lost = new Set(one.seen?.filter((it) => !seen!.includes(it)).map((it) => it.id));
      return { ...one, used: gone ? undefined : one.used?.filter((it) => !lost.has(it.id)), told: gone ? undefined : one.told, seen };
    });
  }
  /** The newest version of a note that an agent has all of. */
  /** Whether an agent had a note as it is now, even if that was shortened away. It can open it again. */
  private everSaw = (me: string, { id, version }: Item) =>
    pathOf(me, [...this.conversations.values()], [...this.exchanges.values()].flat().map(toExchange)).some((one) => one.seen?.some((seen) => seen.id === id && seen.version === version && seen.all));
  private lastSeen = (me: string, id: string) => this.lineFor(me).flatMap((one) => one.seen ?? []).findLast((one) => one.id === id && one.all);

  /** Writes the last saved version of a file that is gone. */
  async recoverItem(id: string): Promise<void> {
    await this.inLine(() => this.boxes.recover(id));
  }

  setName(name: string): void {
    this.info = { ...this.info, name };
    this.tell({ type: "snapshot", ...this.snapshot() });
  }

  /** Moves the canvas's files. `store` remembers the place in the list of projects. */
  async setPlace(place: Place, store: () => Promise<unknown>): Promise<void> {
    await this.inLine(async () => {
      if (this.turn.taken) throw new UserError("An agent is changing files. Wait until it is done, then move the canvas.");
      try {
        await this.boxes.move(place, async () => {
          await store();
          this.info = { ...this.info, place };
        });
      } finally {
        if (inGit(this.info.path)) await this.gitKnown();
        this.tell({ type: "snapshot", ...this.snapshot() });
      }
    });
  }

  /** A server has none that anybody could open. */
  static hasTrash = process.platform === "darwin";
  /** Moves a file to the computer's own Trash, or deletes it where there is none. The page asked before. */
  static trash = async (path: string): Promise<void> => {
    if (!Project.hasTrash) return rmSync(path);
    if (!existsSync("/usr/bin/trash")) throw new UserError("This needs macOS 15 or newer. Until then, the file stays in Wanderful's own bin.");
    const child = Bun.spawn(["/usr/bin/trash", path], { stdout: "ignore", stderr: "ignore" });
    if ((await child.exited) !== 0) throw new UserError("The file could not be moved to the Trash.");
  };
  /** Takes a box off the canvas for good. Its file goes to the Trash when Wanderful made it. Others are only not listed any more. What agents were given stays in their conversations. */
  async trashItem(id: string): Promise<void> {
    if (!this.items.get(id)?.removed) await this.removeItem(id, true);
    await this.inLine(async () => {
      const item = this.items.get(id)!;
      if (item.trashed || !item.removed) return;
      const path = this.boxes.binned(id);
      const { own, path: had } = this.boxes.described(item);
      if (!path && own && had) throw new UserError(`Its file is not there any more, so nothing ${Project.hasTrash ? "went to the Trash" : "was deleted"}. It is still in the bin.`);
      if (path) await Project.trash(path);
      if (path && existsSync(`${path}${BESIDE}`)) await Project.trash(`${path}${BESIDE}`);
      await this.db.setItemTrashed(id, true);
      this.setItem({ ...item, trashed: true });
    });
  }

  /** The notes on a PDF. */
  async pdfNotes(id: string): Promise<PdfNotes & { hash?: string }> {
    return this.inLine(async () => {
      const found = this.boxes.notesOf(id);
      return found ? { ...readNotes(found.text), hash: found.hash } : { notes: [] };
    });
  }
  async setPdfNotes(id: string, change: NotesChange): Promise<{ hash: string }> {
    return this.inLine(async () => ({ hash: await this.boxes.setNotes(id, change) }));
  }

  async removeItem(id: string, removed: boolean): Promise<void> {
    await this.inLine(async () => {
      const item = this.items.get(id);
      if (!item) throw new UserError("This is not here.");
      if (item.removed === removed) return;
      if (removed) this.mustBeFree(id, item.title);
      if (item.trashed) {
        const { own, path } = this.boxes.described(item);
        if (own && path) throw new UserError(Project.hasTrash ? "Its file is in the Trash of this computer. Put it back from there, and add it to the canvas." : "Its file was deleted.");
        await this.db.setItemTrashed(id, false);
        item.trashed = undefined;
      }
      if (removed) {
        await this.boxes.check(true); // what is in the file now is saved first
        await this.db.setItemRemoved(id, true);
        try {
          this.boxes.remove(id);
        } catch (error) {
          await this.db.setItemRemoved(id, false);
          throw error;
        }
      } else {
        await this.boxes.restore(item);
        await this.db.setItemRemoved(id, false);
      }
      this.setItem({ ...this.boxes.described(this.items.get(id)!), removed });
      await this.shownAnew([id]);
    });
  }

  /**
   * Puts boxes and frames on another canvas of the project, with their files and the lines between them. Connections to conversations stay behind,
   * and are given back so that this can be undone: then they are in `attach`. A line with one end elsewhere waits for the other end to follow or
   * come back. `parted`: how many of those there are now.
   */
  async moveBoxes({ items, frames = [], to, nodes = [], by = "", attach = [] }: Moving): Promise<{ cut: Tie[]; stayed: string[]; parted: number }> {
    if (items.length + frames.length > MAX_MOVED) throw new UserError(`At most ${MAX_MOVED} boxes can be moved at once.`);
    return this.inLine(async () => {
      const tab = this.tab(to);
      const boxes = [...new Set(items)].map((id) => this.item(id)).filter((one) => one.tab !== tab);
      for (const { id, title } of boxes) if (this.layout.get(id)?.locked) throw new UserError(`“${title}” is locked, so nothing was moved. Unlock it first.`);
      const areas = [...new Set(frames)].map((id) => this.frames.get(id)).filter((one) => !!one && one.tab !== tab) as Frame[];
      if (boxes.length) await this.boxes.check(true); // what is in the files now is saved first
      const cut = boxes.flatMap((one) => one.attached.filter((id) => this.conversations.get(id)?.tab !== tab).map((id): Tie => [one.id, id]));
      const tie = attach.filter(([item, id]) => { const talk = this.conversations.get(id); return talk && !talk.removed && talk.tab === tab && boxes.some((one) => one.id === item); });
      const moved = new Set([...boxes, ...areas].map((one) => one.id));
      const touched = [...this.relations.values()].filter((one) => moved.has(one.from) || moved.has(one.to));
      // Also one whose other end went there before, and one that was removed, so that taking that back still works.
      const lines = touched.filter((one) => [one.from, one.to].every((id) => moved.has(id) || this.endOn(id) === tab)).map((one): Relation => ({ ...one, tab }));
      const parted = touched.filter((one) => !one.removed && this.isDrawn(one) && !lines.some(({ id }) => id === one.id)).length;
      await this.db.moveTo(tab, boxes.map((one) => one.id), areas.map((one) => one.id), lines.map((one) => one.id), cut, tie, this.person);
      // Its place first, so that it does not show for a moment where it was.
      await this.setLayout(nodes.filter((node) => moved.has(node.id)), by);
      for (const frame of areas) {
        this.frames.set(frame.id, { ...frame, tab });
        this.tell({ type: "frame", frame: { ...frame, tab } });
      }
      const from = new Map(boxes.map((one) => [one.id, one.tab]));
      const stayed: string[] = [];
      for (const { id } of boxes) {
        const now = this.items.get(id)!;
        const attached = [...now.attached.filter((one) => !cut.some(([item, talk]) => item === id && talk === one)), ...tie.flatMap(([item, talk]) => (item === id && !now.attached.includes(talk) ? [talk] : []))];
        this.setItem({ ...now, tab, attached });
        if (!(await this.boxes.bring(id, from.get(id)!))) stayed.push(now.title);
        this.setItem(this.boxes.described(this.items.get(id)!, this.items.get(id)!.problem));
      }
      const marks = [...this.marks.values()].filter((one) => one.on !== undefined && from.has(one.on)).map((one) => ({ ...one, tab }));
      for (const mark of marks) this.marks.set(mark.id, mark);
      if (marks.length) this.tell({ type: "marks", marks });
      for (const line of lines) this.relations.set(line.id, line);
      if (lines.length) this.tell({ type: "relations", relations: lines });
      return { cut, stayed, parted };
    });
  }

  /** Makes copies of boxes and frames, each with an id that the caller made, and of the lines between them. A copy has a file of its own, and is connected to no conversation. */
  async duplicate({ items, frames = [], to, nodes = [], by = "" }: Copying, more: More = {}): Promise<void> {
    if (items.length + frames.length > MAX_MOVED) throw new UserError(`At most ${MAX_MOVED} boxes can be copied at once.`);
    await this.inLine(async () => {
      const known = (id: string) => this.items.has(id) || this.conversations.has(id) || this.frames.has(id);
      const wanted = items.filter(([, id]) => !known(id));
      const tab = to === undefined ? undefined : this.tab(to);
      if (wanted.length) await this.boxes.check(true);
      const boxes = wanted.map(([from, id]) => [this.item(from), id] as const);
      // A copied column holds the copies.
      const copies = new Map(items);
      const areas = frames.flatMap(([from, id]) => { const frame = this.frames.get(from); return frame && !known(id) ? [{ ...frame, id, tab: tab ?? frame.tab, removed: false, ...(frame.boxes && { boxes: frame.boxes.flatMap((box) => copies.get(box) ?? []) }) }] : []; });
      if (this.frames.size + areas.length > MAX_FRAMES) throw new UserError(`A project can have ${MAX_FRAMES} frames.`);
      // Before anything is made, so that nobody is left with half of them.
      for (const [one] of boxes) if (one.problem || (one.file && !(await this.files.read(one.file.hash)))) throw new UserError(`The file of “${one.title}” is gone or cannot be read, so nothing was copied.`);
      const drawn = boxes.flatMap(([one, id]) => [...this.marks.values()].filter((mark) => mark.on === one.id && !mark.removed).map((mark): Mark => ({ ...mark, id: crypto.randomUUID(), on: id, tab: tab ?? one.tab })));
      if (drawn.length && [...this.marks.values()].filter((one) => !one.removed).length + drawn.length > MAX_MARKS) throw new UserError(`A project can have ${MAX_MARKS} drawings and comments.`);
      const twin = new Map([...boxes.map(([one, id]) => [one.id, id] as const), ...frames.filter(([, id]) => areas.some((one) => one.id === id))]);
      const lines = [...this.relations.values()].flatMap((one): Relation[] => {
        const [start, end] = [twin.get(one.from), twin.get(one.to)];
        return start && end && !one.removed && this.isDrawn(one) ? [{ ...one, id: crypto.randomUUID(), tab: tab ?? one.tab, from: start, to: end, madeBy: more.madeBy }] : [];
      });
      if (lines.length && this.relations.size + lines.length > MAX_RELATIONS) throw new UserError(`A project can have ${MAX_RELATIONS} lines, with those that were removed.`);
      const made = new Set<string>(areas.map((one) => one.id));
      for (const frame of areas) {
        await this.db.setFrame(frame, this.person);
        this.frames.set(frame.id, frame);
      }
      const maker = more.madeBy && this.find(more.madeBy)?.conversationId;
      for (const [one, id] of boxes) {
        const item: Item = { ...one, ...more, id, tab: tab ?? one.tab, version: 1, attached: [], removed: false, pinned: false, suggested: false, madeBy: more.madeBy, private: one.private || more.private === true };
        await this.db.addItem(item, this.person);
        try {
          await this.boxes.add(item, { name: one.kind === "note" && one.path && this.boxes.isProjects(one.id) ? basename(one.path) : undefined });
          if (one.layer) this.boxes.copyNotes(one.id, id);
        } catch (error) {
          await this.db.dropItem(id);
          throw error;
        }
        if (one.colour) await this.db.setColour(id, one.colour);
        this.items.set(id, item);
        made.add(id);
      }
      await this.setLayout(nodes.filter((node) => made.has(node.id)), by);
      for (const frame of areas) this.tell({ type: "frame", frame });
      for (const [, id] of boxes) {
        this.setItem(this.boxes.described(this.items.get(id)!));
        if (maker && this.items.get(id)!.kind === "note") await this.sees(maker, this.items.get(id)!, []);
      }
      if (drawn.length) {
        await this.db.setMarks(drawn, this.person);
        for (const mark of drawn) this.marks.set(mark.id, mark);
        this.tell({ type: "marks", marks: drawn });
      }
      if (lines.length) {
        await this.db.setRelations(lines, this.person);
        for (const line of lines) this.relations.set(line.id, line);
        this.tell({ type: "relations", relations: lines });
      }
      const badges = [...twin].flatMap(([from, copy]) => (this.badges.has(from) ? [[copy, this.badges.get(from)!] as const] : []));
      if (badges.length) {
        for (const [copy, words] of badges) this.badges.set(copy, words);
        await this.db.setNote(BADGES, JSON.stringify(Object.fromEntries(this.badges)));
        this.tell({ type: "badges", badges: Object.fromEntries(this.badges) });
      }
    });
  }

  /** Whether agents see a conversation or a box when they look over the canvas. */
  setPrivate(id: string, isPrivate: boolean): Promise<void> {
    return this.setSeen(id, () => ({ private: isPrivate, pinned: false }));
  }
  /** Whether every conversation is told that this is there. */
  setPinned(id: string, pinned: boolean): Promise<void> {
    return this.setSeen(id, (now) => {
      if (pinned && now.private) throw new UserError("This is hidden from agents. Let them see it first.");
      return { private: now.private, pinned };
    });
  }
  private async setSeen(id: string, change: (now: { private: boolean; pinned: boolean }) => { private: boolean; pinned: boolean }): Promise<void> {
    await this.inLine(async () => {
      const row = this.conversations.get(id);
      const item = this.items.get(id);
      if (!row && !item) throw new UserError("This is not here.");
      const seen = change((item ?? row)!);
      await this.db.setShown(id, seen);
      const before = (item ?? row)!.private;
      if (item) this.setItem({ ...item, ...seen, suggested: false });
      else {
        Object.assign(row!, seen);
        this.tellInfo(row!);
      }
      // Nothing is to be told of what is hidden now.
      if (before && !seen.private) await this.shownAnew([id]);
      if (before !== seen.private) await this.writeConversations();
    });
  }

  /** Files of boxes that are hidden from one conversation, as real paths. */
  private hidden(me: string): Hidden {
    // A file is not hidden because its canvas was removed.
    const seen = new Set(this.canvas(me, true).items.map((item) => item.id));
    return hiddenFiles([...this.items.values()].flatMap((item) => (item.removed || seen.has(item.id) ? [] : (this.boxes.traceOf(item.id) ?? []))));
  }

  /** The canvas as the agent of one conversation may see it, or as everybody may. */
  /** What an agent can see: every canvas of the project. `all`: also those that were removed. `own`: with what is hidden, for the user. */
  private canvas(me?: string, all = false, own = false): Canvas {
    const there = new Set(this.tabs.filter((one) => all || !one.removed).map((one) => one.id));
    const conversations = [...this.conversations.values()].filter((row) => !row.removed && there.has(row.tab));
    const items = [...this.items.values()].filter((item) => !item.removed && there.has(item.tab));
    const seen = conversations.filter((row) => own || !row.private || row.id === me);
    // A private one that this conversation was given as it is now can be read on: long ones are sent only in part.
    const given = new Set((me === undefined ? [] : pathOf(me, [...this.conversations.values()], [...this.exchanges.values()].flat().map(toExchange))).flatMap((one) => one.used?.filter((it) => !it.named).map(({ id, version }) => `${id} ${version}`) ?? []));
    const open = items.filter((item) => own || !item.private || (me !== undefined && this.makerOf(item) === me) || given.has(`${item.id} ${item.version}`));
    const hidden = new Map<string, number>();
    for (const one of [...conversations.filter((row) => !seen.includes(row)), ...items.filter((item) => !open.includes(item))]) hidden.set(one.tab, (hidden.get(one.tab) ?? 0) + 1);
    const canvas: Canvas = {
      name: this.info.name,
      tabs: this.tabs.filter((one) => there.has(one.id)).map(({ id, name }) => ({ id, name })),
      conversations: seen.map(({ id, tab, name, from, summary }) => ({ id, tab, name, from, summary: summary && summary.upTo === this.exchanges.get(id)!.at(-1)?.id ? summary.text : undefined })),
      exchanges: seen.flatMap((row) => this.exchanges.get(row.id)!.map(toExchange)),
      items: open,
      private: hidden,
      framesOn: (tab) => {
        return [...this.frames.values()].some((one) => one.tab === tab && !one.removed) ? framed(this.spotsOn(tab, seen, open)) : [];
      },
      badges: this.badges,
      linesOn: (tab) => this.relationsOn(tab, (id) => [...seen, ...open].some((one) => one.id === id && one.tab === tab)),
      textOf: async (item) => {
        if (item.kind === "note") return item.text;
        return this.givenOf(item);
      },
      pathOf: (item) => this.pathFor(item),
      asks: true,
      helpFor: (item) => this.helpFor(item),
      hides: (to) => {
        if (!("box" in to)) return false;
        const id = to.answer === undefined ? to.box : (this.find(to.answer)?.conversationId ?? to.box);
        const one = this.conversations.get(id) ?? this.items.get(id);
        return !!one?.private && !seen.includes(one as ConversationRow) && !open.includes(one as Item);
      },
    };
    // The name of a reference is that of what it points to, and that can be hidden.
    canvas.items = open.map((item) => (item.kind === "ref" ? { ...item, title: titleNow(item, originalOf(canvas, item)) } : item));
    return canvas;
  }

  /** What an agent sees when it looks over the canvas. It can only read. */
  async look(engineId: number, what: { search?: string; places?: boolean } | ({ open: string } & How)): Promise<Seen> {
    const me = [...this.conversations.values()].find((row) => row.engineId === engineId)!.id;
    if ("open" in what)
      // In line, so that nobody changes a note between giving its words and remembering which they were.
      return this.inLine(async () => {
        await this.lookForCut(me);
        const seen = await openBox(this.canvas(me), what.open, what, (doc) => this.hasRead(me, doc));
        const { doc, read } = seen;
        // Its own conversation it knows by itself.
        if (!doc?.readable || !read || doc.id === me) return seen;
        // Otherwise it would take the parts of two versions for one text.
        const had = this.lineFor(me).flatMap((one) => one.seen ?? []).findLast((one) => one.id === doc.id);
        if (doc.kind !== "conversation" && had && had.version !== doc.version && (had.all || had.read?.length || had.end)) seen.text = `[Changed since you read ${had.all ? "it" : "parts of it"}. This is how it is now]\n${seen.text}`;
        const ranges = [...this.hasRead(me, doc), read];
        if (doc.kind !== "conversation") await this.sees(me, doc, ranges);
        else if (doc.stable) await this.sees(me, ...said(doc, ranges));
        return seen;
      });
    const canvas = this.canvas(me);
    return { text: what.search ? await search(canvas, me, what.search) : overview(canvas, me) + (what.places ? `\n${this.placesFor(me)}` : "") };
  }

  /** The conversation whose agent made a box. */
  private makerOf = (item: Item) => (item.madeBy === undefined ? undefined : this.find(item.madeBy)?.conversationId);
  /** Whether an agent may change a box without a question: its own, while the rest of the canvas does not rely on it. */
  private mayChange = (me: string, item: Item) => !item.pinned && this.makerOf(item) === me;
  /** Whether an agent has read all of a note as it is now. */
  private hasAll(me: string, { id, version, text }: Item): boolean {
    // The last it read counts: a question from the queue can tell of an older text than one that was opened before it.
    const last = this.lastSeen(me, id);
    if (last) return last.version === version;
    const [first] = together(this.hasOf(me, id, version));
    return !!first && first[0] === 0 && first[1] >= text.length;
  }

  private async boxChange(me: string, wanted: Put): Promise<BoxChange> {
    await this.lookForCut(me);
    const id = String(wanted.id).trim().toLowerCase();
    const found = this.canvas(me).items.filter((item) => id.length >= 4 && item.id.toLowerCase().startsWith(id));
    const item = found[0];
    if (!item || found.length > 1) return { refuse: `There is no single box ${wanted.id} on the canvas. Look at the canvas for the ids.` };
    if (item.kind !== "note") {
      const path = this.pathFor(item);
      return { refuse: path ? `This is a file, not a note. Change it with edit: ${path}` : "Only the text of notes can be changed. Make a new box instead, and take this one away with canvas_remove." };
    }
    if (wanted.canvas !== undefined && !item.tab.startsWith(wanted.canvas.trim().toLowerCase())) return { refuse: "This does not move a box. Leave canvas out to change this note where it is, or use canvas_move." };
    if (item.problem) return { refuse: "The file of this note is gone or cannot be read. Tell the user." };
    if (this.boxes.isProjects(item.id)) return { refuse: `This box shows ${item.path}, a file of the project. Change that file with edit or write.` };
    if (wanted.link !== undefined || wanted.path !== undefined || wanted.pictures || wanted.page || wanted.file || (wanted.text === undefined) === (wanted.replace === undefined)) return { refuse: "To change a note, give either text or replace." };
    let after = (wanted.text ?? item.text).replaceAll("\r\n", "\n");
    const whole = this.hasAll(me, item);
    if (wanted.text === undefined) {
      for (const { old, new: put } of wanted.replace!) {
        const words = old.replaceAll("\r\n", "\n");
        const at = words ? after.indexOf(words) : -1;
        if (at < 0) return { refuse: `These words are not in the note, or not any more: "${words.slice(0, 200)}". Open it with canvas_open and look at what it says now. Nothing was changed.` };
        if (after.indexOf(words, at + 1) >= 0) return { refuse: `These words are in the note more than once: "${words.slice(0, 200)}". Give more of the text around them. Nothing was changed.` };
        after = after.slice(0, at) + put.replaceAll("\r\n", "\n") + after.slice(at + words.length);
      }
    } else if (!whole) {
      // Written from an older version: only what it changed there goes in.
      const seen = this.lastSeen(me, item.id);
      const base = seen && (await this.db.textOf(item.id, seen.version));
      const both = base === undefined ? undefined : merge(base, after, item.text);
      if (both === undefined) return { refuse: "This is not the text you last saw. Open all of it with canvas_open, and then change what it says now." };
      after = both;
    }
    if (!after.trim()) return { refuse: "This would leave the note empty. Nothing was changed." };
    return { id: item.id, title: item.title, before: item.text, after, ask: !this.mayChange(me, item), whole };
  }

  private async toRemove(me: string, ids: readonly string[], locked = false): Promise<Removal> {
    const { items } = this.canvas(me);
    const boxes: Item[] = [];
    for (const wanted of new Set(ids.map((one) => one.trim().toLowerCase()))) {
      const found = wanted.length < 4 ? [] : items.filter(({ id }) => id.toLowerCase().startsWith(wanted));
      const item = found[0];
      if (!item || found.length > 1) return { refuse: `There is no single box ${wanted} on the canvas. Look at the canvas for the ids. Nothing was removed.` };
      if (!locked && this.layout.get(item.id)?.locked) return { refuse: `The user locked ${wanted}, so it stays. Nothing was removed.` };
      if (!boxes.includes(item)) boxes.push(item);
    }
    if (!boxes.length) return { refuse: "Give the ids of the boxes." };
    return { boxes: boxes.map(({ id, title, tab }) => ({ id, title, ...(tab !== this.get(me).tab && { on: this.tabs.find((one) => one.id === tab)!.name }) })), ask: !boxes.every((item) => this.mayChange(me, item)) };
  }
  /** Marks passages in a PDF for an agent, or takes marks of agents away. */
  private async mark(me: string, call: string, { id, marks = [], remove = [] }: Marking) {
    const canvas = this.canvas(me);
    const wanted = followed(canvas, id).trim().toLowerCase();
    const found = canvas.items.filter((one) => wanted.length >= 4 && one.id.toLowerCase().startsWith(wanted));
    const item = found[0];
    if (found.length !== 1 || !item) throw new UserError(`There is no ${id} on the canvas. Look at the canvas for the ids.`);
    if (!isPdf(item) || item.problem) throw new UserError(item.problem ? "The file of this PDF is not there, so nothing was marked." : "Only PDFs can be marked.");
    if (marks.length > 50) throw new UserError("That is too much for one time. Mark the 50 that matter most.");
    // Text of a PDF is given with a \\ before what Markdown would take for its own.
    const sought = marks.map(({ quote, page }) => ({ quote: quote.replace(/\\([\\`*_[\]<>#|~])/g, "$1"), page }));
    const bytes = sought.length ? await this.files.read(item.file!.hash) : undefined;
    if (sought.length && !bytes) throw new UserError("The file is not there any more.");
    const { places } = bytes ? await readApart({ kind: "places", sought }, bytes) : { places: [] };
    return this.inLine(async () => {
      const before = readNotes(this.boxes.notesOf(item.id)?.text ?? '{"notes":[]}');
      const drop = before.notes.filter((one) => one.by && remove.includes(noteId(one.id))).map((one) => one.id);
      const by = this.get(me).model?.modelId ?? "agent";
      const put = places.flatMap((place, at) => (place ? [{ ...place, id: `a${call}-${at}`, kind: "highlight" as const, colour: AGENTS, by, at: new Date().toISOString(), text: marks[at]!.comment }] : []));
      // The places of notes that are for an earlier version are looked up when the user opens it.
      if (put.length || drop.length) await this.boxes.setNotes(item.id, { put, drop, pdf: before.notes.length ? undefined : item.file!.hash });
      return { box: { id: item.id, title: item.title }, made: put.length, removed: drop.length, missing: places.flatMap((place, at) => (place ? [] : [marks[at]!.quote.slice(0, 80)])) };
    });
  }

  /** The lines on a canvas between what is there. `listed`: whether whoever looks may know of a box. Titles of frames are never hidden. */
  private relationsOn = (tab: string, listed: (id: string) => boolean) =>
    [...this.relations.values()].filter((one) => one.tab === tab && !one.removed && [one.from, one.to].every((id) => { const frame = this.frames.get(id); return frame ? !frame.removed : listed(id); }));
  /** Which lines an agent wants to take away, and whether the user has to be asked. */
  private async toUnline(me: string, ids: readonly string[]): Promise<Unlining> {
    const canvas = this.canvas(me);
    const all = canvas.tabs.flatMap((tab) => canvas.linesOn!(tab.id));
    const lines: Relation[] = [];
    for (const wanted of new Set(ids.map((one) => one.trim().toLowerCase()))) {
      const found = wanted.length < 4 ? [] : all.filter(({ id }) => id.toLowerCase().startsWith(wanted));
      if (found.length !== 1) return { refuse: `There is no single line ${wanted} on the canvas. Look at the canvas for the ids of lines. Nothing was changed.` };
      lines.push(this.relations.get(found[0]!.id)!);
    }
    const nameOf = (id: string) => this.frames.get(id)?.title ?? canvas.conversations.find((one) => one.id === id)?.name ?? canvas.items.find((one) => one.id === id)?.title ?? "";
    return { lines: lines.map(({ id, from, to, label, plain }) => ({ id, says: `${nameOf(from)} ${plain ? "—" : "→"} ${nameOf(to)}${label && `: ${label}`}` })), ask: lines.some((one) => !one.madeBy || this.find(one.madeBy)?.conversationId !== me) };
  }
  /** Draws lines for an agent, and takes others away, all or none. */
  private async drawFor(me: string, call: string, wanted: readonly LineWanted[], gone: readonly string[], asked: boolean): Promise<string[]> {
    if (wanted.length > MAX_LINES) throw new UserError(`Draw at most ${MAX_LINES} lines at once. Nothing was changed.`);
    if (!asked && gone.some((id) => { const one = this.relations.get(id)!; return !one.removed && (!one.madeBy || this.find(one.madeBy)?.conversationId !== me); })) throw new UserError("The user changed one of these lines just now, so nothing was done. Try again, and the user is asked.");
    const canvas = this.canvas(me);
    const boxes = [...canvas.conversations, ...canvas.items];
    const boxOf = (id: string) => {
      const start = id.trim().toLowerCase();
      const found = start.length < 4 ? [] : boxes.filter((one) => one.id.toLowerCase().startsWith(start));
      if (found.length !== 1) throw new UserError(`There is no single box ${id} on the canvas. Look at the canvas for the ids. Nothing was changed.`);
      return found[0]!;
    };
    const lines = wanted.map(({ from, to, label = "", plain = false }, at): Omit<Relation, "madeBy"> => {
      const [a, b, id] = [boxOf(from), boxOf(to), idFrom(`${me} ${call} line ${at}`)];
      const there = [...this.relations.values()].find((one) => one.from === a.id && one.to === b.id && !one.removed && one.id !== id && !gone.includes(one.id));
      if (there) throw new UserError(`There is a line from ${from} to ${to} already: ${shortId(there.id)}. To change it, remove it in the same call. Nothing was changed.`);
      return { id, tab: a.tab, from: a.id, to: b.id, label, plain, removed: false };
    });
    // Run again after a restart, those that were drawn are there, and the user may have changed them since.
    const fresh = lines.filter((one) => !this.relations.has(one.id));
    const were = [...gone.map((id) => this.relations.get(id)!), ...fresh.map((one) => ({ ...one, removed: true }))];
    await this.setRelations([...gone.map((id) => ({ ...this.relations.get(id)!, removed: true })), ...fresh], this.exchanges.get(me)!.at(-1)!.id);
    for (const tab of new Set(were.map((one) => one.tab))) {
      const back = were.filter((one) => one.tab === tab);
      this.did(me, "arranged", tab, { relations: back }, { relations: back.map(({ id }) => this.relations.get(id)!) });
    }
    return lines.map((one) => one.id);
  }

  /** Where things are on a canvas, of those that whoever looks may know of. `moved`: places that are not stored yet. */
  private spotsOn(tab: string, conversations: readonly { id: string }[], items: readonly Item[], moved: ReadonlyMap<string, NodeLayout> = new Map()): Spots {
    const maker = (exchange: string | undefined) => (exchange && this.find(exchange)?.conversationId) || undefined;
    return spots({
      frames: [...this.frames.values()].filter((one) => one.tab === tab && !one.removed),
      conversations: conversations.map(({ id }) => this.conversations.get(id)!).filter((row) => row.tab === tab).map((row) => ({ id: row.id, parent: maker(row.from?.exchange), text: this.exchanges.get(row.id)!.map((one) => `${one.question}\n${one.parts.map((part) => (part.type === "text" ? part.text : "")).join("\n")}`).join("\n") })),
      items: items.filter((item) => item.tab === tab).map((item) => ({ ...item, parent: maker(item.madeBy) })),
      sizes: this.sizes,
    }, moved.size ? new Map([...this.layout, ...moved]) : this.layout);
  }
  /** Where everything lies on the canvas of a conversation, in words. From the top, and in each row from the left. */
  private placesFor(me: string): string {
    const canvas = this.canvas(me);
    const { rects, areas } = this.spotsOn(this.get(me).tab, canvas.conversations, canvas.items);
    const name = new Map([...canvas.conversations.map((one) => [one.id, one.name] as const), ...canvas.items.map((one) => [one.id, one.title] as const)]);
    const round = (rect: Rect) => [rect.x, rect.y, rect.w, rect.h].map((one) => Math.round(one / 10) * 10);
    const says = (rect: Rect, what: string) => { const [x, y, w, h] = round(rect); return `${x}, ${y} · ${w}×${h} · ${what}`; };
    const all = [...areas.map((area) => ({ rect: area as Rect, what: `${area.boxes ? "column" : "frame"} "${nameFor(area.title)}"` })), ...[...rects].map(([id, rect]) => ({ rect, what: `${shortId(id)} "${nameFor(name.get(id) ?? "")}"` }))]
      .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    return ["", "Where they lie: from the left, from the top · width×height, in pixels. Heights are a guess. Boxes that are near each other or in a line may be so on purpose.", ...all.slice(0, MAX_PLACES).map(({ rect, what }) => says(rect, what)), ...(all.length > MAX_PLACES ? [`and ${all.length - MAX_PLACES} more`] : [])].join("\n");
  }

  /** Which boxes an agent may put into groups. Those of others, and those that stand where the user put them together, are asked about. */
  private async toGroup(me: string, wanted: readonly GroupWanted[]): Promise<Grouping> {
    const refuse = (why: string) => ({ refuse: `${why} Nothing was moved.` });
    if (!wanted.length || wanted.length > 30 || wanted.reduce((sum, one) => sum + one.ids.length, 0) > 200) return refuse("Give 1 to 30 groups, with at most 200 boxes in all.");
    const seen = new Set<string>();
    const titles = new Set<string>();
    const canvas = this.canvas(me);
    const groups: Extract<Grouping, { groups: unknown }>["groups"] = [];
    let [tab, ask]: [string | undefined, boolean] = [undefined, false];
    for (const { title, ids, colour, list } of wanted) {
      const name = titleOfGroup(title);
      if (!name || titles.has(name.toLowerCase())) return refuse(name ? `Two groups are called "${name}".` : "Each group needs a title.");
      titles.add(name.toLowerCase());
      if (colour !== undefined && !TINTS.includes(colour as Tint)) return refuse(`There is no colour ${colour}: use ${TINTS.join(", ")}.`);
      const there = this.groupsLike(me, name);
      // Without boxes it is only laid out anew, or made a column.
      if (!ids.length && (!there.length || list === undefined)) return refuse(`Say which boxes go into "${name}".`);
      if (there.length > 1) return refuse(`Several groups are called "${name}".`);
      if (there[0]) tab ??= there[0].tab;
      const found: Removal = ids.length ? await this.toRemove(me, ids) : { boxes: [], ask: false };
      if ("refuse" in found) return { refuse: found.refuse.replace("Nothing was removed.", "Nothing was moved.") };
      ask ||= found.ask;
      for (const { id } of found.boxes) {
        if (seen.has(id)) return refuse(`${shortId(id)} is in two groups.`);
        seen.add(id);
        tab ??= this.items.get(id)!.tab;
        if (this.items.get(id)!.tab !== tab) return refuse("These boxes are on different canvases. Group those of one canvas in one call.");
      }
      groups.push({ title: name, ...(colour && { colour }), ...(list !== undefined && { list }), boxes: found.boxes.map(({ id, title }) => ({ id, title })) });
    }
    const all = framed(this.spotsOn(tab!, canvas.conversations, canvas.items));
    for (const { title, boxes, list } of groups) {
      const there = this.groupsLike(me, title)[0];
      if (there && there.tab !== tab) return refuse(`The group "${title}" is on another canvas. Take another title, or move the boxes there first.`);
      if (there && this.grouped.get(there.id) !== me) ask = true;
      if (there && list !== undefined && all.find((one) => one.id === there.id)?.boxes.some((id) => this.layout.get(id)?.locked)) return refuse(`The user locked a box in "${title}", so it stays as it is.`);
      for (const box of boxes) {
        const from = all.find((one) => one.boxes.includes(box.id) && this.grouped.get(one.id) !== me && one.id !== there?.id);
        if (from) [box.from, ask] = [from.title, true];
      }
    }
    return { groups, ask };
  }
  /** The frames and columns with this title: those on the canvas of the conversation, or else on others. */
  private groupsLike(me: string, title: string): Frame[] {
    const all = [...this.frames.values()].filter((one) => !one.removed && one.title.toLowerCase() === title.trim().toLowerCase() && this.layout.get(one.id)?.x !== undefined);
    const near = all.filter((one) => one.tab === this.get(me).tab);
    return near.length ? near : all;
  }
  private async groupFor(me: string, call: string, groups: readonly Extract<Grouping, { groups: unknown }>["groups"][number][], asked: boolean): Promise<void> {
    const ids = groups.flatMap((one) => one.boxes.map(({ id }) => id));
    if (ids.some((id) => !this.items.get(id) || this.items.get(id)!.removed)) throw new UserError("One of these boxes was removed just now, so nothing was moved.");
    const [again, tab] = [await this.toGroup(me, groups.map(({ title, colour, list, boxes }) => ({ title, colour, list, ids: boxes.map(({ id }) => id) }))), (ids.length ? this.items.get(ids[0]!) : this.groupsLike(me, groups[0]!.title)[0])!.tab];
    if ("refuse" in again) throw new UserError(again.refuse);
    if (again.ask && !asked) throw new UserError("The user changed something here just now, so nothing was moved. Try again, and the user is asked.");
    const canvas = this.canvas(me);
    const spotsNow = (moved?: ReadonlyMap<string, NodeLayout>) => this.spotsOn(tab, canvas.conversations, canvas.items, moved);
    const here = spotsNow();
    const there = new Map([...this.frames.values()].filter((one) => one.tab === tab && !one.removed).map((one) => [one.id, one]));
    const had = new Map(framed(here).map((one) => [one.id, one.boxes]));
    const wanted = groups.map(({ title, colour, list, boxes }, at) => {
      const known = there.get(this.groupsLike(me, title)[0]?.id ?? "");
      const mine = boxes.map(({ id }) => id);
      const before = (known && had.get(known.id)) ?? [];
      return { id: known?.id ?? idFrom(`${me} ${call} group ${at}`), known, title: known?.title ?? title, colour, column: list ?? !!known?.boxes, anew: !known || (list !== undefined && list !== !!known.boxes) || list === false, mine, all: [...before.filter((id) => this.items.has(id) && !mine.includes(id)), ...mine] };
    });
    const moved = new Map<string, NodeLayout>();
    const size = (id: string) => ({ id, w: this.layout.get(id)?.[here.rects.get(id) && this.layout.get(id)?.open === false ? "lowW" : "w"] ?? ITEM_WIDTH, h: Math.max(here.rects.get(id)!.h, this.leastHigh(id)) });
    const lay = ({ rects }: { rects: ReadonlyMap<string, Rect> }, x: number, y: number) => { for (const [id, rect] of rects) moved.set(id, { ...this.layout.get(id), id, x: x + rect.x, y: y + rect.y, z: undefined }); };
    // Which boxes the columns hold comes first: a box that leaves one gets a place of its own.
    const leaves = new Set(wanted.flatMap((one) => (one.column ? [] : one.mine)));
    for (const one of there.values()) if (one.boxes?.some((id) => leaves.has(id)) && !wanted.some((it) => it.id === one.id)) await this.setFrame({ ...one, boxes: one.boxes.filter((id) => !leaves.has(id)) }, me);
    for (const { id, title, colour, column, all } of wanted) await this.setFrame({ id, tab, title, removed: false, colour, boxes: column ? all : null }, me);
    const blocks = new Map(wanted.filter((one) => one.anew).map((one) => {
      const sizes = one.all.map(size);
      return [one.id, one.column ? stack({ x: 0, y: 0, w: COLUMN.w }, one.all, (id) => sizes.find((it) => it.id === id)!.h) : grouped(sizes)] as const;
    }));
    const put = (id: string, at: { x: number; y: number }, column: boolean) => {
      const block = blocks.get(id)!;
      moved.set(id, { ...this.layout.get(id), id, ...at, w: block.area.w, h: column ? COLUMN.h : block.area.h });
      if (!column) lay(block, at.x, at.y);
    };
    // What there is already stays at its corner, or goes as far as it has to when it is bigger now.
    for (const one of wanted.filter((it) => it.known)) {
      const spots = spotsNow(moved);
      const { x, y, w, h } = here.areas.find((area) => area.id === one.id)!;
      const but = new Set([one.id, ...one.all, ...inside(one.id, here).areas, ...wanted.filter((it) => !it.known).flatMap((it) => [it.id, ...it.all])]);
      const free = (area: Rect) => { const by = shift([{ ...area, y: area.y - GRID * 2, h: area.h + GRID * 2 }], othersOf(spots, but)); return { x: area.x + by.x, y: area.y + by.y }; };
      if (one.anew) {
        const { area } = blocks.get(one.id)!;
        put(one.id, free({ x, y, w: area.w, h: area.h }), one.column);
      } else if (!one.column) {
        const fresh = one.mine.filter((id) => !had.get(one.id)!.includes(id));
        if (!fresh.length) continue;
        // Under what is there, which stays as it lies.
        const block = grouped(fresh.map(size));
        const area = { x, y, w: Math.max(w, block.area.w), h: h + block.area.h - GRID };
        const at = free(area);
        const { boxes, areas } = inside(one.id, here);
        for (const id of [...boxes, ...areas]) if (!moved.has(id) && !this.isHeld(id)) { const from = here.rects.get(id) ?? here.areas.find((it) => it.id === id)!; moved.set(id, { ...this.layout.get(id), id, x: from.x + at.x - x, y: from.y + at.y - y }); }
        moved.set(one.id, { ...this.layout.get(one.id), id: one.id, ...at, w: area.w, h: area.h });
        lay(block, at.x, at.y + h - GRID);
      }
    }
    const fresh = wanted.filter((one) => !one.known);
    const places = roomFor(fresh.map(({ id }) => ({ id, w: blocks.get(id)!.area.w, h: blocks.get(id)!.area.h })), fresh.flatMap((one) => one.mine.map((id) => here.rects.get(id)!)), spotsNow(moved), new Set(fresh.flatMap((one) => [one.id, ...one.all])));
    for (const { id, column } of fresh) put(id, places.get(id)!, column);
    const were = [...moved.keys()].filter((id) => !fresh.some((one) => one.id === id)).map(this.stands);
    if (moved.size) await this.setLayout([...moved.values()], "");
    // Nothing is left in it, and nobody else made it.
    const left = new Map(framed(spotsNow()).map((one) => [one.id, one.boxes]));
    for (const { id } of there.values()) if (this.grouped.get(id) === me && had.get(id)?.length && !left.get(id)?.length) await this.setFrame({ ...this.frames.get(id)!, removed: true }, me);
    const gone = (one: Frame) => Number(one.removed);
    const back = [...there.values(), ...fresh.map(({ id }): Frame => ({ ...this.frames.get(id)!, removed: true }))].filter((one) => this.frames.get(one.id) !== one);
    // One that is taken away comes first: it would keep what another one gets back.
    this.did(me, "arranged", tab, { frames: [...back].sort((a, b) => gone(b) - gone(a)), layout: were }, { frames: back.map(({ id }) => this.frames.get(id)!).sort((a, b) => gone(b) - gone(a)), layout: [...moved.keys()].map(this.stands) });
  }
  /** Whether a column holds a box, so that its own place does not count. */
  private isHeld = (id: string) => [...this.frames.values()].some((one) => !one.removed && one.boxes?.includes(id));

  /** As high as a box may well be, where the guess knows less: a card, a video, a drawn file or a small canvas. */
  private leastHigh = (id: string): number => {
    const item = this.items.get(id);
    if (!item || this.sizes.has(id) || this.layout.get(id)?.open === false) return 0;
    return item.kind === "link" ? (isOnlyAddress(item) ? 0 : 380) : item.kind === "file" || item.kind === "ref" ? 280 : 0;
  };
  /** What an agent means: a frame or a group by its title, everything else by the start of its id. */
  private named(me: string, words: string): { id: string; tab: string; name: string }[] {
    const wanted = words.trim().toLowerCase();
    const areas = this.groupsLike(me, words).map(({ id, tab, title }) => ({ id, tab, name: title }));
    if (areas.length) return areas;
    const canvas = this.canvas(me);
    return wanted.length < 4 ? [] : [...canvas.conversations.map(({ id, tab, name }) => ({ id, tab, name })), ...canvas.items.map(({ id, tab, title }) => ({ id, tab, name: title }))].filter((one) => one.id.toLowerCase().startsWith(wanted));
  }
  private toColour(me: string, wanted: readonly ColourWanted[]): Colouring {
    const refuse = (why: string) => ({ refuse: `${why} Nothing was coloured.` });
    const all = new Map<string, Extract<Colouring, { all: unknown }>["all"][number]>();
    let ask = false;
    for (const { what, colour } of wanted) {
      if (colour !== "none" && !TINTS.includes(colour as Tint)) return refuse(`There is no colour ${colour}: use ${TINTS.join(", ")}, or none.`);
      for (const words of what) {
        const found = this.named(me, words);
        const one = found[0];
        if (!one || found.length > 1) return refuse(one ? `Several things are called ${words}.` : `There is no note or group ${words} on the canvas. Look at the canvas for titles and ids.`);
        if (all.has(one.id)) return refuse(`${words} is there twice.`);
        const item = this.items.get(one.id);
        if (item ? item.kind !== "note" : !this.frames.has(one.id)) return refuse(`${words} cannot have a colour, only notes, groups and frames can.`);
        ask ||= item ? !this.mayChange(me, item) : this.grouped.get(one.id) !== me;
        all.set(one.id, { id: one.id, name: one.name, ...(colour !== "none" && { colour: colour as Tint }) });
      }
    }
    if (!all.size || all.size > 200) return refuse("Give 1 to 200 notes or groups.");
    return { all: [...all.values()], ask };
  }
  private async colourFor(me: string, all: readonly Extract<Colouring, { all: unknown }>["all"][number][], asked: boolean): Promise<void> {
    const gone = all.find(({ id }) => (this.items.get(id) ?? this.frames.get(id))?.removed !== false);
    if (gone) throw new UserError(`"${gone.name}" was removed just now, so nothing was coloured.`);
    if (!asked && all.some(({ id }) => { const item = this.items.get(id); return item ? !this.mayChange(me, item) : this.grouped.get(id) !== me; })) throw new UserError("The user changed something here just now, so nothing was coloured. Try again, and the user is asked.");
    const were = new Map(all.map(({ id }) => [id, this.frames.get(id) ?? this.items.get(id)!.colour ?? null]));
    for (const { id, colour } of all) {
      const frame = this.frames.get(id);
      await (frame ? this.setFrame({ ...frame, colour: colour ?? null }, me) : this.setColour(id, colour ?? null));
    }
    for (const [tab, ids] of this.byTab(all.map((one) => one.id))) {
      const [frames, notes] = [ids.filter((id) => this.frames.has(id)), ids.filter((id) => this.items.has(id))];
      this.did(me, "arranged", tab, { frames: frames.map((id) => were.get(id) as Frame), colours: notes.map((id) => [id, were.get(id) as Tint | null]) }, { frames: frames.map((id) => this.frames.get(id)!), colours: notes.map((id) => [id, this.items.get(id)!.colour ?? null]) });
    }
  }

  /** One thing on the canvas that an agent means, also a line, by the start of its id. */
  private oneNamed(me: string, words: string): { id: string; tab: string; name: string } {
    const [canvas, start] = [this.canvas(me), words.trim().toLowerCase()];
    const lines = start.length < 4 ? [] : canvas.tabs.flatMap((tab) => canvas.linesOn!(tab.id)).filter((one) => one.id.toLowerCase().startsWith(start));
    const found = [...this.named(me, words), ...lines.map(({ id, tab, label }) => ({ id, tab, name: label || "a line" }))];
    if (found.length !== 1) throw new UserError(found.length ? `Several things are called ${words}. Nothing was changed.` : `There is no ${words} on the canvas. Look at the canvas for titles and ids. Nothing was changed.`);
    return found[0]!;
  }
  /** Nobody is asked: it changes nothing of what is marked, and the user can take it off or back. */
  private async badgeFor(me: string, wanted: readonly BadgeWanted[]): Promise<{ name: string; badge: string }[]> {
    const all = new Map(wanted.flatMap(({ what, badge }) => what.map((words) => { const one = this.oneNamed(me, words); return [one.id, { ...one, badge: badge.replace(/\s+/g, " ").trim() }] as const; })));
    if (!all.size || all.size > 200) throw new UserError("Give 1 to 200 things. Nothing was changed.");
    const were = new Map([...all.keys()].map((id) => [id, this.badges.get(id) ?? null]));
    await this.setBadges([...all.values()].map(({ id, badge }) => [id, badge || null]));
    for (const tab of new Set([...all.values()].map((one) => one.tab))) {
      const ids = [...all.values()].filter((one) => one.tab === tab).map((one) => one.id);
      this.did(me, "arranged", tab, { badges: ids.map((id) => [id, were.get(id)!]) }, { badges: ids.map((id) => [id, this.badges.get(id) ?? null]) });
    }
    return [...all.values()].map(({ name, badge }) => ({ name, badge }));
  }
  /** Offers the user a way to something. The view never moves by itself. */
  private pointFor(me: string, what: string, text: string): { id: string; name: string; box: boolean } {
    const { id, tab, name } = this.oneNamed(me, what);
    this.tell({ type: "point", id, tab, name, text: text.replace(/\s+/g, " ").trim().slice(0, 160), conversation: me });
    return { id, name, box: this.items.has(id) || this.conversations.has(id) };
  }

  /** What an agent wants to put beside something else. A group goes by its title, everything else by its id. */
  private toPlace(me: string, moves: readonly PlaceWanted[]): Placing {
    const refuse = (why: string) => ({ refuse: `${why} Nothing was moved.` });
    if (!moves.length || moves.length > 50) return refuse("Give 1 to 50 moves.");
    const canvas = this.canvas(me);
    const steps: Extract<Placing, { steps: unknown }>["steps"] = [];
    let ask = false;
    for (const { what, side, of } of moves) {
      if (!SIDES.includes(side as Side)) return refuse(`There is no side ${side}: use ${SIDES.join(", ")}.`);
      const [mine, to] = [this.named(me, what), this.named(me, of)];
      for (const [found, words] of [[mine, what], [to, of]] as const) if (found.length !== 1) return refuse(found.length ? `Several things are called ${words}.` : `There is no group or box ${words} on the canvas. Look at the canvas for titles and ids.`);
      const [one, other] = [mine[0]!, to[0]!];
      if (one.id === other.id) return refuse(`${what} cannot be put beside itself.`);
      if (one.tab !== other.tab) return refuse(`${what} and ${of} are on different canvases.`);
      if (this.layout.get(one.id)?.locked) return refuse(`The user locked ${what}, so it stays.`);
      const [item, frame] = [this.items.get(one.id), this.frames.get(one.id)];
      if (!item && !frame) return refuse(`${what} is a conversation, and those stay where they are.`);
      const all = framed(this.spotsOn(one.tab, canvas.conversations, canvas.items));
      if (frame && all.find((area) => area.id === one.id)?.boxes.some((id) => this.layout.get(id)?.locked)) return refuse(`The user locked a box in ${what}, so it stays.`);
      const holders = all.filter((area) => area.boxes.includes(one.id));
      const column = holders.find((area) => area.column);
      if (item && column) return refuse(`${what} is in the group "${column.title}". Move that group, or put the box into another one with canvas_group.`);
      if (item ? !this.mayChange(me, item) || holders.some((area) => this.grouped.get(area.id) !== me) : this.grouped.get(one.id) !== me) ask = true;
      steps.push({ id: one.id, name: one.name, side: side as Side, of: other.id, to: other.name });
    }
    return { steps, ask };
  }
  private async placeFor(me: string, steps: readonly Extract<Placing, { steps: unknown }>["steps"][number][], asked: boolean): Promise<void> {
    const again = this.toPlace(me, steps.map(({ id, name, side, of, to }) => ({ what: this.items.has(id) ? id : name, side, of: this.frames.has(of) ? to : of })));
    if ("refuse" in again) throw new UserError(again.refuse);
    if (again.ask && !asked) throw new UserError("The user changed something here just now, so nothing was moved. Try again, and the user is asked.");
    const canvas = this.canvas(me);
    const places = new Map<string, NodeLayout>();
    for (const { id, side, of } of again.steps) {
      const on = (this.items.get(id) ?? this.frames.get(id))!.tab;
      const spots = this.spotsOn(on, canvas.conversations, canvas.items, places);
      const at = beside(id, side, of, spots, this.leastHigh);
      const area = spots.areas.find((one) => one.id === id);
      const put = (one: string, to: { x: number; y: number }) => places.set(one, { ...this.layout.get(one), ...places.get(one), id: one, ...to });
      if (area) {
        const along = inside(id, spots);
        for (const one of [...along.boxes, ...along.areas]) if (!this.isHeld(one)) { const from = spots.rects.get(one) ?? spots.areas.find((it) => it.id === one)!; put(one, { x: from.x + at.x - area.x, y: from.y + at.y - area.y }); }
      } else {
        // A frame of the agent that it goes to stand in grows with it.
        const mine = spots.rects.get(id)!;
        for (const one of spots.areas) if (!one.boxes && this.grouped.get(one.id) === me && inside(one.id, spots).boxes.includes(of)) { const { x, y, w, h } = around([{ ...mine, ...at }]); const [left, top] = [Math.min(x, one.x), Math.min(y, one.y)]; places.set(one.id, { ...this.layout.get(one.id), id: one.id, x: left, y: top, w: Math.max(x + w, one.x + one.w) - left, h: Math.max(y + h, one.y + one.h) - top }); }
      }
      put(id, at);
    }
    const were = new Map([...places.keys()].map((id) => [id, this.stands(id)]));
    await this.setLayout([...places.values()], "");
    for (const [tab, ids] of this.byTab([...places.keys()])) this.did(me, "arranged", tab, { layout: ids.map((id) => were.get(id)!) }, { layout: ids.map(this.stands) });
  }

  /** Everything that is on a canvas, also what this conversation does not see. */
  private allSpots = (tab: string) => this.spotsOn(tab, [...this.conversations.values()].filter((one) => !one.removed), [...this.items.values()].filter((one) => !one.removed));
  /** Boxes by their ids, and groups and frames by their title. */
  private async toTakeOff(me: string, wanted: readonly string[]): Promise<Removal> {
    const [ids, groups] = [[] as string[], new Map<string, RemovedGroup>()];
    for (const words of wanted) {
      const like = this.groupsLike(me, words).map((one): RemovedGroup => ({ id: one.id, title: one.title, keeps: inside(one.id, this.allSpots(one.tab)).boxes.length }));
      if (!like.length) { ids.push(words); continue; }
      // Of several with one title, those that are empty are meant.
      const meant = like.length === 1 ? like : like.filter((one) => !one.keeps);
      if (!meant.length) return { refuse: `Several groups are called "${words}", and none of them is empty. Nothing was removed.` };
      for (const one of meant) groups.set(one.id, one);
    }
    const found: Removal = ids.length || !groups.size ? await this.toRemove(me, ids) : { boxes: [], ask: false };
    if ("refuse" in found) return found;
    return { boxes: found.boxes, groups: [...groups.values()], ask: found.ask || [...groups.keys()].some((id) => this.grouped.get(id) !== me) };
  }
  private async removeFor(me: string, boxes: readonly { id: string }[], groups: readonly { id: string }[], asked: boolean): Promise<void> {
    const areas = groups.map(({ id }) => this.frames.get(id)!).filter((one) => !one.removed);
    if (!asked && areas.some(({ id }) => this.grouped.get(id) !== me)) throw new UserError("The user changed one of these groups just now, so nothing was done. Try again, and the user is asked.");
    if (!asked && boxes.some(({ id }) => !this.items.get(id)!.removed && !this.mayChange(me, this.items.get(id)!))) throw new UserError("The user pinned one of these just now, so nothing was done. Try again, and the user is asked.");
    const gone = boxes.map((one) => one.id).filter((id) => !this.items.get(id)!.removed);
    for (const id of gone) await this.removeItem(id, true);
    for (const frame of areas) {
      // The boxes of a column stay where it showed them.
      const spots = this.allSpots(frame.tab);
      const held = frame.boxes ? inside(frame.id, spots).boxes : [];
      const were = held.map(this.stands);
      await this.setLayout(held.map((id) => { const { x, y } = spots.rects.get(id)!; return { ...this.layout.get(id), id, x, y }; }), me);
      await this.setFrame({ ...frame, colour: frame.colour ?? null, removed: true }, me);
      this.did(me, "removed", frame.tab, { frames: [frame], layout: were }, { frames: [this.frames.get(frame.id)!], layout: held.map(this.stands) });
    }
    for (const [tab, ids] of this.byTab(gone)) this.did(me, "removed", tab, { restore: ids }, { remove: ids });
  }

  private async toMove(me: string, ids: readonly string[], canvas: string, copy: boolean): Promise<Relocation> {
    if (ids.length > 100) return { refuse: "At most 100 boxes at once. Nothing was done." };
    let to: Tab;
    try {
      const tab = this.tabLike(canvas.trim().toLowerCase());
      to = this.tabs.find((one) => one.id === tab)!;
    } catch (error) {
      if (error instanceof UserError) return { refuse: error.message };
      throw error;
    }
    // A copy leaves a locked box as it is.
    const found = await this.toRemove(me, ids, copy);
    if ("refuse" in found) return { refuse: found.refuse.replace("Nothing was removed.", "Nothing was done.") };
    if (!copy && found.boxes.some(({ id }) => this.items.get(id)!.tab === to.id)) return { refuse: `Some of these are on the canvas "${to.name}" already. Nothing was moved.` };
    return { boxes: found.boxes, to: { id: to.id, name: to.name }, ask: !copy && found.ask };
  }
  private async moveFor(me: string, call: string, boxes: readonly { id: string }[], to: string, copy: boolean, asked: boolean): Promise<{ made: { id: string; title: string }[]; cut: number; stayed: string[]; parted: number }> {
    const ids = boxes.map((one) => one.id);
    const named = (ids: string[]) => ids.map((id) => ({ id, title: this.items.get(id)!.title }));
    // Without a place, the page finds one among what is there.
    const placeless = (from: string, id = from): NodeLayout => ({ ...this.layout.get(from), id, x: undefined, y: undefined, z: undefined, locked: undefined });
    if (copy) {
      const pairs = ids.map((id, at): [string, string] => [id, idFrom(`${me} ${call} copy ${at}`)]);
      await this.duplicate({ items: pairs, to, nodes: pairs.map(([from, id]) => placeless(from, id)) }, { madeBy: this.running(me)?.id, private: this.get(me).private });
      const copies = pairs.map(([, id]) => id);
      this.did(me, "made", to, { remove: copies }, { restore: copies });
      return { made: named(copies), cut: 0, stayed: [], parted: 0 };
    }
    const left = ids.filter((id) => this.items.get(id)!.tab !== to);
    if (!asked && left.some((id) => !this.mayChange(me, this.items.get(id)!))) throw new UserError("The user pinned one of these just now, so nothing was done. Try again, and the user is asked.");
    const from = this.byTab(left).map(([tab, items]) => ({ tab, items, nodes: items.map(this.stands), frames: [...this.frames.values()].filter((one) => !one.removed && one.boxes?.some((id) => items.includes(id))) }));
    const { cut, stayed, parted } = await this.moveBoxes({ items: left, to, nodes: left.map((id) => placeless(id)) });
    for (const { tab, items, nodes, frames } of from) this.did(me, "moved", tab, { move: { items, to: tab, nodes, attach: cut.filter(([item]) => items.includes(item)) }, frames }, { move: { items, to, nodes: items.map((id) => placeless(id)), attach: [] } });
    return { made: named(ids), cut: cut.length, stayed, parted };
  }

  /** Does what the gate let through. What others changed in the meantime is kept, or nothing is done. */
  private async change(me: string, wanted: string, { before, after, asked, whole }: Passed): Promise<{ id: string; title: string; merged: boolean; unread: boolean }> {
    return this.inLine(async () => {
      for (let again = true; ; again = false) {
        const item = this.canvas(me).items.filter((one) => one.id.toLowerCase().startsWith(wanted.trim().toLowerCase()))[0];
        if (item?.kind !== "note" || item.problem) throw new UserError("This note is not there any more, so nothing was done.");
        if (item.text !== after) {
          if (!asked && !this.mayChange(me, item)) throw new UserError("The user pinned this just now, so nothing was done. Try again, and the user is asked.");
          const text = merge(before, after, item.text);
          if (text === undefined) throw new UserError("Somebody changed the same lines just now, so nothing was done. Open it again first.");
          try {
            if (text !== item.text) {
              await this.write(item, text, item.stamp ?? "", true);
              const now = this.items.get(item.id)!;
              this.did(me, "wrote", item.tab, { text: { id: item.id, text: item.text, stamp: now.stamp ?? "" } }, { text: { id: item.id, text: now.text, stamp: item.stamp ?? "" } });
            }
          } catch (error) {
            // Another program wrote in the file, and its words are now in the box.
            if (error instanceof Changed && again) continue;
            throw error;
          }
        }
        const now = this.items.get(item.id)!;
        const merged = now.text !== after;
        if (whole && !merged) await this.sees(me, now);
        return { id: now.id, title: now.title, merged, unread: !whole };
      }
    });
  }

  /** What an agent puts on the canvas. The id follows from the call, so running it again after a crash makes nothing twice. */
  /** Lets the user take back what an agent did, with the same button as their own changes. */
  private did(me: string, what: AgentStep["what"], tab: string, back: Change, forth: Change): void {
    const by = this.running(me)?.id;
    // A step that changed nothing would make Undo look broken.
    if (by && JSON.stringify(back) !== JSON.stringify(forth)) this.tell({ type: "step", tab, conversation: me, by, what, back, forth });
  }
  /** Where something stands, for putting it back. A lock that comes later stays. */
  private stands = (id: string): NodeLayout => ({ ...(this.layout.get(id) ?? { id }), locked: undefined });
  /** Ids by the canvas that they are on. */
  private byTab(ids: readonly string[]): [string, string[]][] {
    const tabs = new Map<string, string[]>();
    for (const id of ids) {
      const { tab } = (this.items.get(id) ?? this.frames.get(id))!;
      tabs.set(tab, [...(tabs.get(tab) ?? []), id]);
    }
    return [...tabs];
  }
  private async putFor(me: string, call: string, wanted: Put, passed?: Passed): Promise<PutDone> {
    const had = this.items.has(idFrom(`${me} ${call}`));
    const done = await this.put(me, call, wanted, passed);
    if (wanted.id === undefined && !had && !done.there) this.did(me, "made", this.items.get(done.id)!.tab, { remove: [done.id] }, { restore: [done.id] });
    return done;
  }
  private async put(me: string, call: string, wanted: Put, passed?: Passed): Promise<PutDone> {
    if (wanted.id !== undefined) return this.change(me, wanted.id, passed!);
    const { text, link, path, pictures, page, file } = wanted;
    if (wanted.replace || [pictures ?? text, link, path, page, file].filter((one) => one !== undefined).length !== 1) throw new UserError("Give exactly one of text, page, file, pictures, link and path. Only pictures can have text too.");
    if (page && (!page.html.trim() || page.html.length > MAX_PAGE)) throw new UserError(`A page takes 1 to ${MAX_PAGE} characters of HTML.`);
    if (file && (!file.text.trim() || file.text.length > MAX_PAGE)) throw new UserError(`A file takes 1 to ${MAX_PAGE} characters.`);
    let id: string;
    let missing: string[] | undefined;
    {
      id = idFrom(`${me} ${call}`);
      const madeBy = this.running(me)?.id;
      const more = { tab: wanted.canvas === undefined ? this.get(me).tab : this.tabLike(wanted.canvas.trim().toLowerCase()), madeBy, private: this.get(me).private, suggested: wanted.pin === true && !this.get(me).private };
      if (pictures) {
        if (!this.items.has(id)) {
          const made = await this.gallery(id, more.tab, text ?? "", pictures);
          missing = made.missing;
          await this.addItem({ id, kind: "note", text: made.text }, more);
        }
      } else if (page) {
        if (!this.items.has(id)) {
          const name = `${page.name.replace(/\.html?$/i, "").replace(/\s+/g, " ").trim().slice(0, 80) || "Page"}.html`;
          const { hash } = this.addFile(new TextEncoder().encode(page.html));
          await this.addItem({ id, kind: "file", name, file: { hash, mime: "text/html" } }, more);
        }
      } else if (file) {
        if (!this.items.has(id)) {
          const name = madeName(file.name, new Plugins().drawn());
          await this.addItem({ id, kind: "file", name, file: { ...this.addFile(new TextEncoder().encode(file.text)), mime: "" } }, more);
        }
      } else if (path !== undefined) {
        const root = realPath(this.info.path);
        const from = relative(root, realPath(resolve(root, path)));
        const there = [...this.items.values()].find((item) => !item.removed && this.boxes.pathOf(item.id) === join(root, from));
        if (there) {
          const tab = this.tabs.find((one) => one.id === there.tab)!;
          return { id: there.id, title: there.title, there: tab.removed ? "on a canvas that the user removed" : tab.id === this.get(me).tab ? "on this canvas" : `on the canvas "${tab.name}"` };
        }
        await this.addItem({ id, kind: "file", from }, more);
      } else await this.addItem(link === undefined ? { id, kind: "note", text } : { id, kind: "link", text: link }, more);
    }
    const item = this.items.get(id)!;
    return { id, title: item.title, path: file && this.pathFor(item), missing, ...(item.kind === "link" && !item.file && (this.readings.has(id) ? { reading: true } : { unfetched: true })) };
  }

  /** Whether an item goes with the next question of a conversation. */
  async attach(id: string, conversationId: string, attached: boolean): Promise<void> {
    await this.inLine(async () => {
      const item = this.item(id);
      if (attached) this.mayAttach(item, conversationId);
      this.get(conversationId);
      await this.db.setAttached(id, conversationId, attached, this.person);
      const others = item.attached.filter((one) => one !== conversationId);
      this.setItem({ ...item, attached: attached ? [...others, conversationId] : others });
    });
  }

  /** Puts what a question was to be sent with back beside its conversation, or takes it off again. */
  private async setAttachedAll(exchange: ExchangeRow, attached: boolean): Promise<void> {
    const to = exchange.conversationId;
    for (const { id } of exchange.used) {
      const item = this.items.get(id);
      // One that stays connected goes again by itself while its version was not given.
      if (!item || lasts(item) || item.attached.includes(to) === attached) continue;
      await this.db.setAttached(id, to, attached, this.person);
      const now = this.items.get(id)!;
      this.setItem({ ...now, attached: attached ? [...now.attached, to] : now.attached.filter((one) => one !== to) });
    }
  }

  private mustSee(model: ModelRef | undefined): void {
    if (model && !this.engine.sees(model)) throw new UserError("This model cannot see pictures. Pick another one, or take the picture off.");
  }

  private setItem(given: Item): void {
    const item = { ...given, reading: this.readState.get(given.id), hearing: this.hearing(given.id), outside: this.outside.get(given.id) };
    if (this.items.get(item.id)?.version !== item.version) this.isNew(item.id);
    const before = this.items.get(item.id);
    this.items.set(item.id, item);
    if (before?.title !== item.title || before.path !== item.path || before.private !== item.private || before.removed !== item.removed) for (const id of this.naming(item.id)) this.unwritten.add(id);
    this.tell({ type: "item", item });
    this.lookAtTexts(item);
  }

  private item(id: string): Item {
    const item = this.items.get(id);
    if (!item || item.removed) throw new UserError("Something attached to this was removed from the map.");
    return item;
  }

  /** The path of a box for the tools that change files. Notes of the canvas are changed with canvas_put, and links and PDFs not at all. A name made to look like Wanderful's own words is left out. */
  private pathFor(item: Item): string | undefined {
    if (item.problem || item.kind === "link" || item.kind === "image" || isPdf(item) || isSound(item) || (item.kind === "note" && !this.boxes.isProjects(item.id))) return undefined;
    const path = this.boxes.pathOf(item.id);
    const from = path && relative(this.info.path, path);
    return from && isPlainPath(from) ? from : undefined;
  }

  /** What a question will be sent with. `chosen`: how much of a box goes along, where the user said so (`src/amount.ts`). */
  private async gather(ids: readonly string[] | undefined, model: ModelRef | undefined, conversationId?: string, seen: SeenItem[] = [], chosen: readonly string[] = []): Promise<Given[]> {
    /** `forms`: from the fullest to the shortest. `read`: what the agent has of the text when the fullest goes. */
    type Plan = { item: Item; forms: Given[]; text?: string; free?: boolean; /** What it has read of a conversation then. */ talk?: { doc: Doc; range: Range } };
    const plans: Plan[] = [];
    const items = [...new Set(ids)].map((id) => this.item(id));
    const whole = (id: string) => amountOf(chosen, id) === "all";
    // A note that the agent has as it is now does not go again.
    const due = conversationId === undefined
      ? items.map(({ id }) => ({ id, changed: false }))
      : dueOf(items, conversationId, [...this.conversations.values()], this.remembered(conversationId), whole);
    if (conversationId !== undefined) due.push(...newsOf([...this.items.values()], conversationId, [...this.conversations.values()], this.remembered(conversationId)).filter(({ id }) => !items.some((item) => item.id === id) && !this.everSaw(conversationId, this.items.get(id)!)));
    const canvas = items.some((one) => one.kind === "ref") ? this.canvas(conversationId) : undefined;
    for (const { id, changed } of due) {
      const item = this.item(id);
      if (canvas && item.kind === "ref") {
        const original = originalOf(canvas, item);
        const { version } = item;
        const title = titleNow(item, original);
        if (original.kind === "private" || original.kind === "gone") plans.push({ item, forms: [giveLost(canvas, item, original)], free: true });
        else if (amountOf(chosen, id) === "name") plans.push({ item, forms: [giveName({ ...item, title }, changed)], free: true });
        else if (original.kind === "canvas") {
          const { forms, all } = canvasForms(canvas, item, original);
          plans.push({ item, forms: whole(id) ? [all] : forms, free: whole(id) });
        } else if (original.kind === "conversation") {
          const { forms, all, doc, range } = refForms(canvas, item, original, changed);
          plans.push({ item, forms: whole(id) ? [all] : forms, free: whole(id), talk: { doc, range } });
        } else {
          const { item: there } = original;
          const text = there.kind === "note" ? there.text : await this.givenOf(there);
          const about = { changed, path: this.pathFor(there) };
          const forms = text === undefined ? [give(there, undefined, { help: this.helpFor(there) })] : whole(id) ? [{ ...give(there, text, about), whole: true }] : formsOf(there, text, about);
          plans.push({ item: there, text, forms: forms.map((one): Given => ({ ...one, id, kind: "ref", title, version, sent: fromPlace(canvas, there) + one.sent })), free: text === undefined || whole(id) });
        }
        continue;
      }
      if (amountOf(chosen, id) === "name") {
        plans.push({ item, forms: [giveName(item, changed)], free: true });
        continue;
      }
      const text = item.kind === "note" ? item.text : await this.givenOf(item);
      if (text === undefined) {
        plans.push({ item, forms: [give(item, undefined, { help: this.helpFor(item) })], free: true });
        continue;
      }
      const had = changed && item.kind === "note" ? this.lastSeen(conversationId!, id) : undefined;
      const before = had && (await this.db.textOf(id, had.version));
      const lines = before === undefined ? undefined : changedLines(before, text);
      if (lines === "") {
        // Changed and changed back.
        seen.push(this.seenAs(conversationId, item, [[0, text.length]]));
        continue;
      }
      const only = lines !== undefined && lines.length < Math.min(MAX_SENT, text.length / 2);
      const about = { changed, path: this.pathFor(item) };
      if (whole(id) && !only) plans.push({ item, text, forms: [{ ...give(item, text, about), whole: true }], free: true });
      else plans.push({ item, text, forms: [...(only ? [giveLines(item, lines)] : []), ...formsOf(item, text, about)] });
    }
    const shared = plans.filter((one) => !one.free);
    const fitting = fit(shared.map((one) => one.forms));
    const given = plans.map((plan) => {
      const one = plan.free ? plan.forms[0]! : fitting[shared.indexOf(plan)]!;
      // Changed lines are enough for one that has the rest.
      if (plan.text !== undefined && !one.named && !one.card) {
        const { item, text } = plan;
        const to = one.whole ? Math.min(text.length, MAX_SENT) : text.length;
        seen.push(this.seenAs(conversationId, { ...item, text }, [[0, to], ...(conversationId === undefined ? [] : this.hasOf(conversationId, item.id, item.version))]));
      }
      if (plan.talk?.doc.stable && !one.named && !one.card) {
        const { doc, range: [from, to] } = plan.talk;
        const [of, ranges] = said(doc, [[from, Math.min(to, from + MAX_SENT)]]);
        if (ranges.length) seen.push({ ...this.seenAs(conversationId, of, ranges), length: of.length });
      }
      return one;
    });
    if (given.some((one) => one.image)) this.mustSee(model);
    return given;
  }

  /** Takes a question. The page makes the id, so sending the same question twice is harmless. */
  async ask(conversationId: string, id: string, question: string, items?: string[], named: string[] = []): Promise<void> {
    // One that waits for a text keeps its place before the later ones.
    const before = this.asking.get(conversationId);
    const texts = this.textsOf(items?.filter((one) => !named.includes(one)));
    const mine = (async () => {
      await before?.catch(() => {});
      await texts;
      await this.take(conversationId, id, question, items, named);
    })();
    this.asking.set(conversationId, mine);
    try {
      await mine;
    } finally {
      if (this.asking.get(conversationId) === mine) this.asking.delete(conversationId);
    }
  }
  private asking = new Map<string, Promise<void>>();
  /** `named`: how much of the items goes along, where the user said so. */
  private take(conversationId: string, id: string, question: string, items?: string[], named?: string[]): Promise<void> {
    return this.inLine(() => this.takeNow(conversationId, id, question, items, named));
  }
  private async takeNow(conversationId: string, id: string, question: string, items?: string[], named?: string[]): Promise<void> {
    const row = this.get(conversationId);
    if (this.find(id)) return;
    if (!question.trim()) throw new UserError("Write a question first.");
    if (!row.model) throw new UserError("Sign in and pick a model first.");
    await this.boxes.check(true);
    await this.renew();
    const seen: SeenItem[] = [];
    await this.lookForCut(row.id);
    const used = await this.gather(items, row.model, row.id, seen, named);
    const canvas = this.canvas(row.id);
    // Of a reference it is told what it may know: not the name of something hidden.
    const pinnable = [...this.items.values()].filter((one) => one.tab === row.tab).flatMap((one) => (one.kind !== "ref" || !one.pinned || one.removed ? [one] : canvas.items.filter((it) => it.id === one.id && originalOf(canvas, it).kind !== "private")));
    const told = pinsFor(row.id, pinnable, [...this.conversations.values()].filter((one) => one.tab === row.tab), this.remembered(row.id), new Set(used.filter((one) => !one.named).map((one) => one.id)));
    const list = this.exchanges.get(conversationId)!;
    const last = list.at(-1);
    for (const failed of list.filter((item) => !item.closed && item.state === "failed")) {
      await this.db.closeExchange(failed.id);
      failed.closed = true;
      this.tell({ type: "exchange", exchange: toExchange(failed) });
    }
    if (!last && !row.name) {
      row.name = shortName(question);
      await this.db.setName(row.id, row.name);
      this.tellInfo(row);
    }
    const exchange: ExchangeRow = {
      id,
      conversationId,
      number: (last?.number ?? 0) + 1,
      question,
      state: list.some((item) => !item.closed) ? "queued" : "running",
      parts: [],
      createdAt: Date.now(),
      closed: false,
      used,
      skill: this.skills.call(question, this.where()),
      told: told.length ? told : undefined,
      seen: seen.length ? seen : undefined,
    };
    const runId = crypto.randomUUID();
    await this.db.addExchange(exchange, runId, this.person, new Set(items), (id) => lasts(this.items.get(id)!));
    list.push(exchange);
    for (const { id } of used) {
      const item = this.items.get(id)!;
      if (lasts(item) && !items?.includes(id)) continue;
      const others = item.attached.filter((one) => one !== conversationId);
      const attached = lasts(item) ? [...others, conversationId] : others;
      if (attached.length !== item.attached.length) this.setItem({ ...item, attached });
    }
    // One that the agent already has as it is now is connected all the same, for when it changes.
    for (const id of new Set(items)) {
      const item = this.items.get(id)!;
      if (!lasts(item) || item.attached.includes(conversationId)) continue;
      await this.db.setAttached(id, conversationId, true, this.person);
      this.setItem({ ...item, attached: [...item.attached, conversationId] });
    }
    this.tell({ type: "exchange", exchange: toExchange(exchange) });
    await this.start(runId, exchange, false);
  }

  /** Tries the failed question again. Questions after it were never sent, so it is still the last one the agent knows. */
  async again(conversationId: string): Promise<void> {
    await this.inLine(async () => {
      this.get(conversationId);
      const last = this.exchanges.get(conversationId)!.findLast((item) => !item.closed && item.state === "failed");
      if (!last) throw new UserError("There is nothing to try again.");
      if (last.used.some((one) => one.image)) this.mustSee(this.get(conversationId).model);
      if (last.firstEntry === undefined) await this.setAttachedAll(last, false);
      const runId = crypto.randomUUID();
      await this.db.addRun(runId, last.id);
      last.state = "running";
      last.error = undefined;
      this.tell({ type: "exchange", exchange: toExchange(last) });
      // If the question itself never reached the engine, send it. Otherwise ask for an answer to it.
      await this.start(runId, last, last.firstEntry !== undefined);
    });
  }

  /** Said when a conversation starts with nothing on the canvas but itself and what goes along. Then there is nothing to look for. */
  private nothingElse(exchange: ExchangeRow): string {
    const me = exchange.conversationId;
    if (exchange.number !== 1 || this.get(me).from) return "";
    const { conversations, exchanges, items, private: hidden } = this.canvas(me);
    const { tab } = this.get(me);
    const given = new Set(exchange.used.map((one) => one.id));
    /** What there is on some of the canvases. */
    const any = (which: (tab: string) => boolean) => [...hidden.keys()].some(which) || conversations.some((one) => which(one.tab) && one.id !== me && exchanges.some((it) => it.conversationId === one.id)) || items.some((one) => which(one.tab) && !given.has(one.id));
    return any((one) => one === tab) ? "" : any((one) => one !== tab) ? NOTHING_HERE : NOTHING_ELSE;
  }

  /** Hands a run to the engine, returns once the engine has stored it, and stores the result when it ends. */
  private async start(runId: string, exchange: ExchangeRow, again: boolean): Promise<void> {
    this.runExchange.set(runId, exchange.id);
    const conversation = this.conversations.get(exchange.conversationId)!;
    const question = await compose(wording(exchange, conversation.from), exchange.used, this.files, [this.nothingElse(exchange), pinText(exchange.told ?? []), exchange.skill?.sent ?? ""].filter(Boolean).join("\n\n"));
    const ended = this.answers({
      model: () => conversation.model,
      name: () => conversation.name,
      tell: (says) => {
        if (exchange.wait === says) return;
        exchange.wait = says;
        if (!exchange.closed) this.tell({ type: "exchange", exchange: toExchange(exchange) });
      },
    });
    return new Promise((placed, refused) => {
      this.engine
        .run(conversation.engineId, { id: runId, question, again, firstEntry: exchange.firstEntry }, placed)
        .then(async (outcome) => {
          this.runExchange.delete(runId);
          ended();
          if (outcome.state === "failed" && conversation.model && this.isGone(conversation.model)) outcome.error = `${conversation.model.modelId} is not there now. Its provider was switched off or removed, or may not start it any more. See Settings, Providers, or pick another model.`;
          Object.assign(exchange, outcome, { error: outcome.error, closed: outcome.state !== "failed" });
          await this.db.endRun(runId, exchange, this.person);
          await this.turn.end(conversation.engineId);
          // It never reached the agent, so what was attached still goes with the next question.
          if (exchange.firstEntry === undefined) await this.setAttachedAll(exchange, true);
          if (exchange.closed) this.isNew(conversation.id);
          conversation.unread = true;
          this.tell({ type: "exchange", exchange: toExchange(exchange) });
          this.tellInfo(conversation);
          if (this.layout.get(conversation.id)?.open === false) void this.sum(conversation.id);
        })
        .catch((error) => {
          ended();
          if (this.closing) return placed();
          console.error("run", error);
          // The others must not wait for an answer whose end could not be stored.
          void this.turn.end(conversation.engineId).catch(() => {});
          refused(error);
        });
    });
  }

  /** A model of a plugin that cannot be used any more. */
  private isGone = ({ provider, modelId }: ModelRef) => isServed(provider) && !this.models.getModel(provider, modelId);

  /** What the user said and refused up to now, also before a branch, without what they took back. Only their own words, never an answer or a passage from one. */
  private told(row: ConversationRow): { questions: string[]; refused: string[] } {
    let known: ExchangeRow[] = [];
    let last = Infinity;
    for (let at: ConversationRow | undefined = row; at; ) {
      known = [...this.exchanges.get(at.id)!.filter((item) => item.number <= last && item.state !== "queued" && !(item.closed && item.firstEntry === undefined)), ...known];
      const from: ExchangeRow | undefined = at.from && this.find(at.from.exchange);
      last = from?.number ?? 0;
      at = from && this.conversations.get(from.conversationId);
    }
    const cut = (text: string) => (text.length > 2000 ? `${text.slice(0, 2000)}… (cut)` : text);
    const refused = known.flatMap((item) => item.parts.flatMap((part) => (part.type === "tool" && part.state === "refused" && part.output.includes(REFUSED) ? [cut(`${part.name}: ${part.subject}`)] : [])));
    return { questions: known.slice(-40).map((item) => cut(ownWords(item.question))), refused: refused.slice(-20) };
  }

  /** Answers a question about one action. */
  decide(conversationId: string, action: string, key: string, allow: boolean, forConversation: boolean, always?: string): Promise<void> {
    return this.inLine(() => this.decideNow(conversationId, action, key, allow, forConversation, always));
  }

  /** `always`: which of the offers was taken. What it allows was worked out here, for this command, when the question was asked. */
  private async decideNow(conversationId: string, action: string, key: string, allow: boolean, forConversation: boolean, always?: string): Promise<void> {
    const row = this.get(conversationId);
    const item = this.waiting.get(Number(action));
    if (!item?.ask || item.ask.key !== key || item.conversationId !== row.engineId || this.answered.has(`${action} ${key}`))
      throw new UserError("This question has changed or was already answered.");
    const all = allow && forConversation;
    if (all && !item.ask.canAllowAll) throw new UserError("This can only be allowed once.");
    const exchange = this.exchanges.get(conversationId)!.find((one) => !one.closed && one.state !== "failed");
    if (!exchange) throw new UserError("This question is no longer open.");
    if (always !== undefined) {
      const offer = item.offers?.find((one) => one.id === always);
      if (!allow || !offer) throw new UserError("This cannot be allowed always.");
      if (offer.take) offer.take();
      else addAllowed(offer.rules);
      await this.db.addApproval({ action, key, exchangeId: exchange.id, what: item.what, allowed: true, all: false, person: this.person });
      // Not a yes for this one time, which would run without limits: the gate looks again and finds the rule.
      return this.lookAgain(() => true);
    }
    const before = row.mode;
    await this.db.addApproval({ action, key, exchangeId: exchange.id, what: item.what, allowed: allow, all, person: this.person });
    if (all && before === "ask") await this.setMode(row, "edits");
    if (!(await this.engine.decide(action, key, allow))) {
      // It ended before the answer counted, so the record must not say otherwise.
      await this.db.dropApproval(action, key);
      if (all) await this.setMode(row, before);
      throw new UserError("This was already answered.");
    }
    this.answered.add(`${action} ${key}`);
  }

  /** Answers a question that the agent asked with ask_user. */
  answerAgent(conversationId: string, action: string, key: string, { chosen, words, skip }: UserAnswer): Promise<void> {
    return this.inLine(async () => {
      const item = this.waiting.get(Number(action));
      const question = item?.question;
      if (!question || question.key !== key || item.conversationId !== this.get(conversationId).engineId) throw new UserError("This question was already answered or has ended.");
      const own = words.trim();
      const picked = [...new Set(chosen)].sort((a, b) => a - b).map((at) => question.options[at]?.name);
      if (picked.includes(undefined) || (picked.length > 1 && !question.several)) throw new UserError("This cannot be picked.");
      if (own.length > 10_000) throw new UserError("This answer is too long.");
      if (!skip && !picked.length && !own) throw new UserError("Pick an option or write an answer.");
      const answer = skip ? "You decide. Take what you think is best and say what you took." : [picked.join(", "), own].filter(Boolean).join("\n");
      if (!(await this.engine.answer(action, key, answer))) throw new UserError("This was already answered.");
    });
  }

  async goOn(conversationId: string, go: boolean): Promise<void> {
    if (!(await this.engine.goOn(this.get(conversationId).engineId, go))) throw new UserError("This was already answered.");
  }

  async stop(conversationId: string): Promise<void> {
    const { engineId } = this.get(conversationId);
    // Sound that this answer asked for is not needed any more, unless another conversation waits for it too.
    const own = [...this.waiting].filter(([, one]) => one.conversationId === engineId && one.going?.sound);
    await this.engine.stop(engineId);
    for (const [task] of own) this.waiting.delete(task);
    for (const [, { going }] of own) if (going!.mine && ![...this.waiting.values()].some((one) => one.going?.box === going!.box)) await this.texts.stop(going!.box);
  }

  /** Returns the model with the thinking level it got. */
  async setModel(conversationId: string, wanted: ModelRef): Promise<ModelRef> {
    const row = this.get(conversationId);
    const model = await this.useModel(row, wanted);
    this.tellInfo(row);
    return model;
  }

  /** Also for conversations that were removed from the map. */
  private async useModel(row: ConversationRow, wanted: ModelRef): Promise<ModelRef> {
    const model = this.engine.complete(wanted);
    await this.engine.configure(row.engineId, { model });
    await this.db.setModel(row.id, model);
    row.model = model;
    return model;
  }

  /** What may run here without asking. */
  async setMode(row: ConversationRow | string, mode: Mode): Promise<void> {
    const conversation = typeof row === "string" ? this.get(row) : row;
    await this.db.setMode(conversation.id, mode);
    conversation.mode = mode;
    this.unwritten.add(conversation.id);
    this.tellInfo(conversation);
    // A question that is on the screen already may not need the user any more.
    if (mode !== "ask") await this.lookAgain((item) => item.conversationId === conversation.engineId);
  }

  /** Lets the gate decide again about questions that are on the screen. */
  private async lookAgain(which: (item: Waiting) => boolean): Promise<void> {
    for (const [task, item] of [...this.waiting]) if (which(item) && item.ask && item.look !== undefined) await this.engine.look(task, item.look);
  }

  private where = () => ({ id: this.info.id, root: realPath(this.info.path) });
  /** What a new conversation starts with: the project's instruction file, which skills there are, and which files plugins draw. */
  private instructions = () => projectInstructions(realPath(this.info.path), this.skills.told(this.where()) + drawnFor(new Plugins().drawn()));
  skillsState = (): SkillsState => this.skills.state(this.where());
  /** Skills or plugins were switched on or off, so conversations may have started with others. */
  skillsChanged(): void {
    this.fallBehind(); // a plugin can be a new one
    this.asked.clear();
    const { hash } = this.instructions();
    for (const row of this.conversations.values()) this.tellInfo(row, hash);
  }
  /** For an agent: skills that are on, and those that the user started in what it knows. */
  private readSkill(me: string, name: string, file?: string, from?: number): string {
    const skill = this.skills.find(name, this.where());
    const started = () => pathOf(me, [...this.conversations.values()], [...this.exchanges.values()].flat().map(toExchange)).some((one) => one.skill?.name === skill!.name && one.skill.from === skill!.from);
    // The user may have asked for it by name, and only they can change this.
    if (!skill) throw new Error(`There is no skill "${name}". If the user asked for it, tell them that it is missing: Settings, Skills shows those that are there.`);
    if (!skill.on && !started()) throw new Error(`The skill "${skill.name}" is switched off. If the user asked for it, tell them: they can switch it on in Settings, Skills, or begin a question with /${skill.name}.`);
    return this.skills.read(skill, file, from, this.hidden(me));
  }

  /** Starts using the instruction file and the skills as they are now. */
  async useNewInstructions(conversationId: string): Promise<void> {
    const row = this.get(conversationId);
    const { text, hash } = this.instructions();
    await this.engine.configure(row.engineId, { instructions: text });
    await this.db.setInstructions(row.id, hash);
    row.instructionsHash = hash;
    this.tellInfo(row);
  }

  /** Ends a command that is still running, or forgets it and lets changes go on beside it. */
  command(id: string, what: "end" | "release"): void {
    if (what === "end") this.leftovers.end(id);
    else this.leftovers.release(id);
    this.watchCommands();
  }

  /** Commands with a program still running that no answer is waiting for. */
  private commands(): RunningCommand[] {
    const working = new Set<string>();
    for (const [, list] of this.exchanges)
      for (const exchange of list)
        if (!exchange.closed)
          for (const part of exchange.parts) if (part.type === "tool" && part.action) working.add(part.action);
    return this.leftovers
      .running()
      .filter((item) => this.stale.has(item.id) || !working.has(item.id))
      .map((item) => ({ id: item.id, command: item.command, locks: this.stale.has(item.id) || this.turn.holds(item.id) }));
  }

  private watchCommands(): void {
    const seen = JSON.stringify(this.commands());
    if (seen === this.commandsSeen) return;
    this.commandsSeen = seen;
    this.tell({ type: "commands", commands: this.commands() });
  }

  /** Sends the whole map, then every change, until the returned function is called. */
  watch(listener: Listener): () => void {
    listener.send({ type: "snapshot", ...this.snapshot() });
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  status(): "working" | "asking" | undefined {
    const open = [...this.exchanges.values()].flat().filter((item) => !item.closed && item.state !== "failed");
    if (open.some((item) => item.state === "waiting" || item.state === "held")) return "asking";
    return open.length ? "working" : undefined;
  }

  /** Ends every live view. A page that is still open connects again. */
  private leave(): void {
    this.closing = true;
    this.left.abort();
    clearInterval(this.timer);
    for (const listener of this.listeners) listener.end();
    this.listeners.clear();
  }

  async close(): Promise<void> {
    this.leave();
    await this.checking;
    if (this.exporting || this.behind) {
      let timer: ReturnType<typeof setTimeout>;
      const last = (this.exporting ?? Promise.resolve()).then(() => this.behind && this.writeExports()).catch((error) => console.error("exports", error));
      await Promise.race([last, new Promise((done) => (timer = setTimeout(done, LAST)))]);
      clearTimeout(timer!);
    }
    this.done = true;
    await this.inLine(async () => {}); // what is being written right now
    await this.engine.close(); // also closes the database file they share
  }

  private snapshot(): MapState {
    const { hash } = this.instructions();
    const git = inGit(this.info.path);
    return {
      project: this.info,
      folder: { path: this.boxes.dir, problem: this.trouble, git, became: git && !this.knowsGit && inTheOpen(this.info.place), trash: Project.hasTrash, conversations: this.keeps, exports: { on: this.keepsExports, problem: this.exportProblem }, ...(inTheOpen(this.info.place) && { arrivals: { on: this.takesArrivals, left: this.leftOut } }) },
      tabs: this.tabs,
      conversations: [...this.conversations.values()].map((row) => this.describe(row, hash)),
      exchanges: [...this.exchanges.values()].flat().map(toExchange),
      items: [...this.items.values()],
      frames: [...this.frames.values()],
      relations: [...this.relations.values()],
      marks: [...this.marks.values()].filter((mark) => !mark.removed),
      badges: Object.fromEntries(this.badges),
      layout: [...this.layout.values()],
      commands: this.commands(),
    };
  }

  private describe(row: ConversationRow, currentInstructions: string): ConversationInfo {
    return {
      id: row.id,
      tab: row.tab,
      name: row.name,
      from: row.from,
      model: row.model,
      unread: row.unread,
      removed: row.removed,
      trashed: row.trashed,
      private: row.private,
      pinned: row.pinned,
      summary: row.summary,
      mode: row.mode,
      instructionsChanged: currentInstructions !== row.instructionsHash,
    };
  }

  private showLive({ runId, state, parts }: Live): void {
    const exchange = this.find(this.runExchange.get(runId) ?? "");
    if (!exchange || exchange.closed) return;
    exchange.state = state;
    exchange.parts = parts;
    this.tell({ type: "exchange", exchange: toExchange(exchange) });
  }

  private tellInfo(row: ConversationRow, hash = this.instructions().hash): void {
    this.tell({ type: "conversation", conversation: this.describe(row, hash) });
  }

  private tell(event: LiveEvent): void {
    if (event.type === "exchange" && event.exchange.closed) this.unwritten.add(event.exchange.conversationId);
    if (event.type === "conversation") for (const id of [event.conversation.id, ...this.naming(event.conversation.id)]) this.unwritten.add(id);
    if (event.type === "snapshot" || event.type === "tabs") for (const id of this.conversations.keys()) this.unwritten.add(id);
    this.changed ||= event.type === "item" || event.type === "tabs" || event.type === "conversation" || event.type === "snapshot" || (event.type === "exchange" && event.exchange.closed);
    if (event.type !== "ping" && event.type !== "commands" && event.type !== "step" && event.type !== "marks" && (event.type !== "exchange" || event.exchange.closed)) this.fallBehind();
    for (const listener of this.listeners) listener.send(event);
  }

  private find(exchangeId: string): ExchangeRow | undefined {
    for (const list of this.exchanges.values()) for (const item of list) if (item.id === exchangeId) return item;
    return undefined;
  }

  private get(conversationId: string): ConversationRow {
    const row = this.conversations.get(conversationId);
    if (!row) throw new UserError("This conversation is not here.");
    if (row.removed) throw new UserError("This conversation was removed from the map.");
    return row;
  }

  private inLine<T>(work: () => Promise<T>): Promise<T> {
    const result = this.line.then(work);
    this.line = result.catch(() => {});
    return result;
  }
}
