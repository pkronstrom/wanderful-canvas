/** What the page and the backend say to each other. Neither Pi nor the database shows through here. */
import type { LinkCard } from "./plugin-api.ts";

/** A question the agent's tool call puts to the user. `key` ties a yes to exactly this action. */
export type Ask = {
  action: string;
  key: string;
  reason: string;
  /** The file really meant, when a link leads there. */
  target?: string;
  /** What the user should know of it before a yes. */
  about?: string;
  /** Why this was not decided without the user. */
  why?: string;
  /** Whether "allow for this conversation" is offered. Never for commands. */
  canAllowAll: boolean;
  /** What can be allowed always, for a command. The page sends back which one, and the server knows what it means. */
  always?: AlwaysOffer[];
};

/** `wider`: also with other words after it, or the whole site. `covers`: each program that is allowed by it. */
/** `here`: only in this conversation, until Wanderful closes. `tool`: a tool of a server under Connections, in the whole project. */
export type AlwaysOffer = { id: "exact" | "wider" | "here" | "tool"; says: string; covers: string[] };
/** The reason that a call shows when a rule of the user let it run. */
export const BY_RULE = "You always allow this.";
/** The same for what the user allowed in one conversation. */
export const BY_CHAT = "You allow this in this conversation.";
/** A command that the user always allows in one project. */
export type AllowedCommand = { id: string; project: string; says: string; added: string; /** It is longer than what is possible, so it covers nothing. */ idle?: true };
/** `trouble`: why none of them counts. */
export type AllowedCommands = { file: string; rules: AllowedCommand[]; trouble?: string };

/** What an agent asks the user, and what can be picked. `several`: more than one. */
export type Question = { text: string; options: { name: string; about?: string }[]; several: boolean };
/** The user's answer: which options, by their place, and words of their own. `skip`: the agent decides. */
export type UserAnswer = { chosen: number[]; words: string; skip?: boolean };

export type ToolState = "waiting" | "running" | "done" | "failed" | "refused" | "interrupted" | "stopped";

export type Part =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | {
      type: "tool";
      id: string;
      name: string;
      /** What it acts on: a path, a pattern or a command. */
      subject: string;
      /** What it wants to write, for a file change. */
      change?: { before?: string; after: string }[];
      state: ToolState;
      /** The engine's id for this call while it is running. */
      action?: string;
      output: string;
      ask?: Ask;
      /** A question of the agent to the user. With `action` and `key` while it waits, with `answer` after that. */
      question?: Question & { action?: string; key?: string; answer?: string };
      /** The box on the canvas that it read. */
      box?: { id: string; title: string };
      /** It ran without a question, and why: Auto mode let it, or a rule of the user. */
      auto?: string;
      /** Why it is waiting when there is nothing to answer. */
      note?: string;
      /** The box whose sound it waits for. The user can stop that alone. */
      hears?: string;
    };

export type Tokens = { fresh: number; reused: number; output: number };

/** `ref`: points to something else in the project (`src/ref-link.ts`). */
export type ItemKind = "note" | "link" | "image" | "file" | "ref";
/** `chars`: the length of a text. Missing for other files, and in those from before it was stored. */
export type FileRef = { hash: string; mime: string; size: number; chars?: number; /** The text of a page that said nothing about itself for a preview. Its box starts closed. */ plain?: true };

/** One canvas of a project. They share its folder. */
export type Tab = { id: string; name: string; removed: boolean };

/** What a note or a frame can be coloured with. The page decides how each looks in a theme. */
export const TINTS = ["yellow", "red", "green", "blue", "violet", "grey"] as const;
export type Tint = (typeof TINTS)[number];

/** A box on the canvas that is not a conversation. */
/** "folder": its file appeared in the canvas folder, and nobody here put it on the canvas. */
export type Outside = "added" | "changed" | "folder";
export type Item = {
  id: string;
  /** The canvas it is on. */
  tab: string;
  kind: ItemKind;
  title: string;
  /** A note's words, a link's address, or what a reference points to. */
  text: string;
  /** What was dropped. For a link: the text that was found there. */
  file?: FileRef;
  /** What agents are sent instead: a smaller copy of a picture, or the text of a PDF, or what a plugin says of a file. For a video: its still, which only the page shows. */
  small?: FileRef;
  /** What a plugin found behind a link, for the page only. Agents get the text. */
  card?: LinkCard;
  /** Counts up when it changes after an agent was given it. */
  version: number;
  /** How much of it an agent gets. */
  gives: "all" | "part" | "name";
  /** Its text is being fetched, or why that did not work. Not stored. */
  reading?: { problem?: string; /** It is for a preview, so the box stays one row meanwhile, and also when it fails. */ quiet?: true };
  /** A plugin knows where its sound is. `host`: when it is behind an address. `said`: what is said is in the text already. */
  sound?: SoundOffer & { said?: true };
  /** Its sound is on the way to text, or stopped there. Not stored with the box. */
  hearing?: Hearing;
  /** Its file in the canvas folder, or in the project for one that was there before. Links and empty notes have none. */
  path?: string;
  /** Wrong with its file. The last words that were read are kept. */
  problem?: "missing" | "unreadable";
  /** The file's content hash as last seen. An edit says which one it is based on. */
  stamp?: string;
  /** The content of the file with the notes on a PDF, which stands beside it. */
  layer?: string;
  /** Conversations it is connected to. It goes with their next question; a note, or what a reference points to, also later, each time it has changed. */
  attached: string[];
  removed: boolean;
  /** Its file went to the computer's Trash, so it cannot be restored here. */
  trashed?: boolean;
  /** Wanderful made its file. Not so for one that was in the project before. */
  own?: boolean;
  /** Agents do not see it when they look over the canvas. */
  private: boolean;
  /** Every conversation is told that it is there. */
  pinned: boolean;
  /** The question whose answer made it, for a box that an agent made. */
  madeBy?: string;
  /** An agent in another program added it, or changed the words of it. */
  outside?: Outside;
  /** The agent that made it suggests a pin, and the user has not said yes or no. */
  suggested?: boolean;
  /** Of a note. It is no part of its words, so no version and no file changes with it. */
  colour?: Tint;
};

/** Sound that a plugin found behind a link: one of its `wants` that gives sound, with the values for it. Nothing is fetched before the user asks. */
export type SoundOffer = { plugin: string; want: string; values: Record<string, string>; host?: string; /** Seconds, as the plugin says. */ length?: number };
/** `by`: the name of the service. `from`: the host that gives the sound. `done`: how much of this step, from 0 to 1. When it stopped or failed: how much was heard, and it can go on from there. */
export type Hearing = { state: "waiting" | "getting" | "preparing" | "listening" | "stopped" | "failed"; by: string; from?: string; done?: number; problem?: string };
/** A file with sound, such as a recording or a video. */
export const isSound = ({ kind, file, title }: Pick<Item, "kind" | "file" | "title">) => kind === "file" && (/^(audio|video)\//i.test(file!.mime) || /\.(mp3|m4a|m4b|aac|wav|flac|ogg|oga|opus|aiff?|caf|amr|mp4|m4v|mov|mkv|webm|avi)$/i.test(title));
export const isPdf = ({ kind, file, title }: Pick<Item, "kind" | "file" | "title">) => kind === "file" && (/pdf$/i.test(file!.mime) || /\.pdf$/i.test(title));
/** Where the text of a box is: what was found behind a link, taken from a PDF, made by a plugin or heard in a recording, or the file itself. A note has its own. */
export function wordsRef(item: Pick<Item, "kind" | "file" | "small" | "title" | "gives">): FileRef | undefined {
  if (item.kind === "link") return item.file;
  if (item.kind !== "file") return undefined;
  if (isPdf(item) || item.small) return item.small;
  return item.gives === "name" ? undefined : item.file;
}
/** A file that is text itself, so a plugin can show it and save other words in it. */
export const isTextFile = (item: Pick<Item, "kind" | "file" | "small" | "title" | "gives">) => item.kind === "file" && item.gives !== "name" && !isPdf(item) && !(isSound(item) && item.small);

/** Bytes of a file that a plugin can change. */
export const MAX_DATA = 1_500_000;
/** Bytes of a file that a plugin only reads. */
export const MAX_READ_ONLY = 20_000_000;
/** Whether a host is one of these sites, or a part of one. */
export const siteOf = (sites: readonly string[], host: string) => sites.find((site) => host === site || host.endsWith(`.${site}`));
/** Whether the name of a file has one of these ends. */
export const endsIn = (ends: readonly string[], name: string) => ends.some((end) => name.toLowerCase().endsWith(end));
/**
 * Whether a plugin shows a file of this name, whether it only reads it, and how large the file may be. Used by the page and the server,
 * so both say the same. A name can have several ends that fit. Only reading is the safer of the two, so it wins.
 */
export function viewOf({ opens, readOnly }: Pick<PluginInfo, "opens" | "readOnly">, name: string): { readOnly: boolean; most: number } | undefined {
  const fits = (end: string) => name.toLowerCase().endsWith(end);
  if (!opens.some(fits)) return undefined;
  return readOnly.some(fits) ? { readOnly: true, most: MAX_READ_ONLY } : { readOnly: false, most: MAX_DATA };
}

/** The line `key: value` in the frontmatter of a note, with one of these values. A plugin shows the notes that have it. */
export type Marker = { key: string; values: string[] };
/** The lines between `---` at the start of a note, and what comes after them. */
export function frontOf(text: string): { front: string[]; rest: string } | undefined {
  const lines = text.split("\n");
  const end = lines[0]!.trimEnd() === "---" ? lines.findIndex((line, at) => at > 0 && line.trimEnd() === "---") : -1;
  return end < 0 ? undefined : { front: lines.slice(1, end), rest: lines.slice(end + 1).join("\n") };
}
/** Whether a note has this mark. Used by the page and the server, so both say the same. */
export function isMarked({ key, values }: Marker, text: string): boolean {
  const line = frontOf(text)?.front.find((one) => one.startsWith(`${key}:`));
  return !!line && values.includes(line.slice(key.length + 1).trim().replace(/^(["'])(.*)\1$/, "$2"));
}

/** Something that a plugin asks for: an `address`, or a `program` on this computer. */
export type PluginWant = {
  name: string; why: string; address?: string; needsKey: boolean; hasKey: boolean;
  /** It can work: its program is installed, or its address is known. */
  on: boolean;
  /** The address is for the user to give, or was changed by them. */
  yours?: true;
  /** `found`: where it is, when it is installed. `own`: the version, when Wanderful installed it. `from`: what can be installed here. */
  program?: { name: string; found?: string; own?: string; from?: { package: string; megabytes: number } };
  /** It is asked only when the user wants the text of the sound. Without a program, from any public address. */
  sound?: true;
  /** What the page of a link says about itself. `sites`: only of these, otherwise of any. `agents`: also links that agents add, without a click. */
  page?: { sites?: string[]; agents: boolean };
};
/** One kind of link inside a plugin. `uses`: names of what it asks for. */
export type PluginType = { id: string; name: string; shows: string; uses: string[]; on: boolean };
/** An installed plugin, as the settings show it and the page uses it. */
export type PluginInfo = {
  id: string; name: string; version: string; description: string; readme: string; enabled: boolean;
  /** Where it attaches, in words. */
  does: string[];
  /** Ends of file names. */
  opens: string[];
  /** Ends of the names of files that it gives the text of. */
  reads: string[];
  /** Those that it opens and only reads. */
  readOnly: string[];
  /** The sites whose links it reads. Not said of one that reads links to any site. */
  sites: string[];
  /** The notes that it shows. */
  notes?: Marker;
  /** It can also change what it shows in the small box. */
  small?: true;
  /** For making a new file of its kind. Without a name it is a note. */
  create?: { label: string; name?: string; text: string; /** An SVG path. */ icon?: string };
  wants: PluginWant[];
  /** The formats that it exports to. */
  exports: { id: string; name: string; /** Its page goes to the print window. */ print?: true; /** The browser makes a PNG of it. */ png?: true; /** Whether it stays up to date in the folder. None: it cannot. */ kept?: boolean }[];
  /** Empty for a plugin that is on or off as a whole. */
  types: PluginType[];
  /** It gives models, and nothing for the canvas. */
  serves: boolean;
};
/**
 * One of those, while its plugin is on and its program is there. `other`: a server that Wanderful did not start has it. `answering`: it
 * is writing now. `problem`: why it could not be started the last time. `small`: it is loaded beside the others when it is needed. `sound`: it turns sound into text.
 * `swaps`: another one that Wanderful started is at its address, and would be stopped for it.
 */
export type ServedModelState = { key: string; plugin: string; name: string; now: "off" | "starting" | "running" | "other"; answering: boolean; problem?: string; small?: boolean; sound?: true; swaps?: true };
/** One that can be installed, or that is newer than the installed one: as it would be then. */
export type PluginOffer = PluginInfo & { installed: boolean };
/** Plugins that are not on, and could do something with a box. `never`: the kinds of boxes for which the user does not want to hear of them. */
export type PluginHelp = { offers: (Pick<PluginOffer, "id" | "name" | "opens" | "reads" | "sites" | "wants" | "installed">)[]; never: string[] };
export type PluginShelf = { folder: string; offers: PluginOffer[]; broken: { id: string; why: string; installed: boolean }[] };

/** Where sound goes to become text: it stays on this Mac, goes to a computer in the house, or leaves it. */
export type ServiceWhere = "mac" | "home" | "outside";
/**
 * One way to turn sound into text. `asks`: what a yes is for, and it is sent back with that. `line`: the program that is started, with all its
 * words. `missing`: that program, when it is not installed. `answers`: whether a server is there now, and "other" when it does not name the model.
 * `title`: the name of the model. `off`: its provider is switched off, or may not start its program.
 * `plugin`: the one that gives it.
 * `allowed`: the user said yes, and nothing of that has changed. `chosen`: by the user, or by itself as the only one, on this Mac. `price`: dollars for an hour of sound. `hours`: the most in a month, of which `used` are gone.
 */
export type ServiceInfo = {
  id: string; name: string; own: boolean; where: ServiceWhere; host: string; title: string; asks: string; off?: true; plugin?: string;
  line?: string; missing?: string; answers?: "yes" | "other";
  needsKey: boolean; hasKey: boolean; keys?: string; price?: number; hours?: number; used?: number;
  allowed: boolean; chosen: boolean;
};
/** `gone`: the one that was chosen is not there any more. `folder`: where own ones are. `ffmpeg`: whether the program that cuts sound is there. */
export type ServicesState = { services: ServiceInfo[]; gone?: true; broken: { file: string; why: string }[]; folder: string; sample: string; ffmpeg: boolean };

/**
 * A folder with instructions for one kind of work, as the settings and the list behind "/" show it. `from`: this project, or the
 * user's own. `place`: the folder it is in. `on`: agents are told that it is there. `problem`: why it cannot be used.
 */
export type SkillInfo = { name: string; description: string; from: "project" | "personal"; place: string; on: boolean; problem?: string };
/** `told`: how many characters of every new conversation go to names and descriptions, of `most` at the most. */
export type SkillsState = { skills: SkillInfo[]; told: number; most: number };
/** The skill that a question was started with. */
export type UsedSkill = Pick<SkillInfo, "name" | "from">;
/** One skill, or several of the same place at once, to switch on or off. */
export type SwitchSkill = { name: string | string[]; from: SkillInfo["from"]; on: boolean };

/** What a question said about a pinned box. `gone`: it is not pinned any more. `changed`: the agent knew it before, and it is different now. */
export type Told = { id: string; what: string; title: string; gone?: boolean; version?: number; changed?: boolean };

/**
 * What an agent has read of a version of a box, or of a conversation. `end`: from the start up to where. `all`: to its end. `after`: the
 * last time its own conversation had been shortened by then. Only when it is not all: `read`, every part that it was given, and
 * `parts`, how many of its sections that is. `length`: how much of a conversation the version stands for, because its text grows.
 */
export type SeenItem = { id: string; version: number; end: number; all: boolean; after?: number; read?: [number, number][]; parts?: { read: number; of: number }; title?: string; length?: number };

/** An item as a question was given it. */
export type UsedItem = Pick<Item, "id" | "kind" | "title" | "version"> & {
  /** Only its name was given, so the agent has not read it. */
  named?: boolean;
  /** Not because the user chose that, but for lack of room. */
  listed?: boolean;
  /** Only a preview was given. */
  card?: boolean;
  /** The user wanted all of it to go along. */
  whole?: boolean;
};

export type NewItem = { id: string; /** Without one: the first canvas. */ tab?: string; kind: ItemKind; text?: string; name?: string; file?: { hash: string; mime: string }; small?: string; attach?: string; pin?: boolean; /** A file that is already in the project, from the list of those. Its kind follows from what it is. */ from?: string };

/** `held`: a command was cut off, and the user chooses whether to go on. */
export type ExchangeState = "queued" | "running" | "waiting" | "held" | "finished" | "failed" | "stopped";

export type Exchange = {
  id: string;
  conversationId: string;
  number: number;
  question: string;
  state: ExchangeState;
  parts: Part[];
  /** What its model needs before it can go on, while that is running or waiting: being started, or another one that is still in use. */
  wait?: string;
  error?: string;
  tokens?: Tokens;
  /** What answered. Missing in those from before this was stored. */
  model?: ModelRef;
  createdAt: number;
  /** It has ended for good and never changes, so conversations can branch from it. */
  closed: boolean;
  /** The agent has seen it. Not so for a question that was taken back before its turn. */
  sent: boolean;
  /** What it was sent with. */
  used?: UsedItem[];
  /** It began with "/" and the name of this one. */
  skill?: UsedSkill;
  /** What it was told about pinned boxes. */
  told?: Told[];
  /** The notes its agent was given, opened or wrote, and as which version. */
  seen?: SeenItem[];
};

/** What may run without asking. `edits`: file changes in the project. `auto`: those, and commands a checker lets through. */
export type Mode = "ask" | "edits" | "auto";

/** How long a model thinks before it answers. */
export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Thinking = (typeof THINKING)[number];

export type ModelRef = { provider: string; modelId: string; thinking?: Thinking };

/** A command with a program still running. `locks`: changes by other conversations wait for it. */
export type RunningCommand = { id: string; command: string; locks: boolean };

export type ConversationInfo = {
  id: string;
  /** The canvas it is on. A branch is on that of its parent, unless it was started from a reference. */
  tab: string;
  /** Empty until the first question. */
  name: string;
  /** Where it branched off, and the passage it is about. */
  from?: { exchange: string; quote?: string };
  model?: ModelRef;
  /** Something ended here that this person has not looked at. */
  unread: boolean;
  /** In the bin. Restoring brings it back. */
  removed: boolean;
  /** Taken out of the bin for good. */
  trashed?: boolean;
  /** Agents of other conversations do not see it. */
  private: boolean;
  /** Every other conversation is told that it is there. */
  pinned: boolean;
  /** What came out of it, in a few words of Markdown, and up to which question. Older than the last answer, it is not shown. `title`: missing in those from before there were titles. */
  summary?: { title?: string; text: string; upTo: string; words?: string };
  mode: Mode;
  /** AGENTS.md or CLAUDE.md is different from what this conversation was started with. */
  instructionsChanged: boolean;
};

export type Shape = "line" | "arrow" | "rect" | "ellipse";
/** The words that a mark is at, how far down in them, and which height of the mark that is. So it stays with them when they move. */
export type Anchor = {
  near?: string; down?: number; from?: number;
  /** Which of the places with exactly these words, counted from 0. */
  nth?: number;
  /** The question and answer that it is in. Without words, it stands at a height below the start of that. */
  exchange?: string;
};
/** Something drawn. `points`: x, y and how hard the pen was pressed; a shape has two, from one corner or end to the other. `even`: drawn without a pen, so the pressure is made up. */
export type Drawn = { colour: string; size: number; points: [number, number, number][]; shape?: Shape; even?: boolean } & Anchor;
/** A comment on a spot, or words written on the canvas. */
export type Note = {
  kind: "pin" | "text"; x: number; y: number; colour: string; size: number; text: string;
  /** Where the spot is, in words, when there are none at it. */
  spot?: string;
  /** The conversation where it was asked. */
  asked?: string;
} & Anchor;
/** Drawn or written over a box, or on the canvas itself. It never changes what is in the box. On a box, the start of its content is 0, 0. A picture, page or sketch is 1000 wide there, and words have their own size. */
export type Mark = { id: string; tab: string; on?: string; look: Drawn | Note; removed: boolean };

/** A titled area on a canvas. What stands in it moves along. Its place is in the layout. */
/**
 * `boxes`: only a column has them. It holds its boxes itself, from top to bottom, so where they stand follows from this list and
 * not from their own places in the layout. Boxes that were removed stay in it, for when they are restored. A frame has what lies in it.
 */
export type Frame = { id: string; tab: string; title: string; removed: boolean; colour?: Tint; boxes?: string[] };

/**
 * A line that says how two boxes relate. It gives nothing to a conversation: for that, a box is attached. `from` and `to`: a box or a frame on
 * its canvas. When one of them was removed, the line waits for it. `plain`: without an arrowhead. `madeBy`: the question whose agent drew it.
 */
export type Relation = { id: string; tab: string; from: string; to: string; label: string; plain: boolean; removed: boolean; madeBy?: string };

/** Where a conversation is on the map. Without a place or size, the page decides. */
/** `lowW` and `lowH`: its size while it is collapsed. */
/**
 * `z`: its layer. Without one it is an ordinary box, which gives way when another grows. With one, the user put it over or
 * under others, so it stays. Less than nothing is the background, where new boxes may lie on it.
 * `roomy`: the user made it higher than its words, so it keeps `h` also when they need less. Without it, `h` is only the most that a box of words takes.
 * `locked`: it cannot be moved, resized or removed. False takes the lock off, and left out changes nothing.
 */
export type NodeLayout = { id: string; x?: number; y?: number; w?: number; h?: number; open?: boolean; lowW?: number; lowH?: number; z?: number; roomy?: boolean; locked?: boolean };

/** Where a canvas keeps its files: right in the project's folder, or in one folder inside it: `.wanderful`, or another that the user named. */
export type Place = "expanded" | "contained" | `in/${string}`;
export const USUAL_FOLDER = ".wanderful";
/** The name of that folder, or nothing when the files are right in the project's folder. */
export const folderIn = (place: Place): string => (place === "expanded" ? "" : place === "contained" ? USUAL_FOLDER : place.slice(3));
export const placeIn = (name: string): Place => (name.trim().toLowerCase() === USUAL_FOLDER ? "contained" : `in/${name}`);
/** Whether other programs show the files. Folders with a dot in front are hidden, and Git is told to leave them out. */
export const inTheOpen = (place: Place): boolean => !folderIn(place).startsWith(".");
export type ProjectInfo = { id: string; name: string; path: string; openedAt: number; place: Place };
/** A folder that was not opened before. The user decides about `place` first. */
export type Choice = { choose: true; path: string; suggested: Place; git: boolean };
/** `canvases`: how many it has, when that could be read. */
export type ProjectListItem = ProjectInfo & { missing: boolean; status?: "working" | "asking"; canvases?: number };

export type MapState = {
  project: ProjectInfo;
  /** Where the canvas's files are. `trash`: the computer has a Trash. Without one, what leaves the bin is deleted. `git`: the project is in a repository. `became`: it was not at first, and the user was not told yet. */
  folder: { path: string; /** Why some boxes have no file. */ problem?: string; git: boolean; became: boolean; trash: boolean; /** Conversations are kept there as text too. */ conversations: boolean; /** What plugins make of each canvas is kept up to date there. `problem`: why the last time did not work. */ exports: { on: boolean; problem?: string }; /** New files there get a box by themselves. None: not offered, because other programs do not see the folder. `left`: so many came at once that they got none. */ arrivals?: { on: boolean; left: number } };
  /** In the order the user gave them. */
  tabs: Tab[];
  /** Oldest first, so a branch always comes after what it branched from. */
  conversations: ConversationInfo[];
  exchanges: Exchange[];
  items: Item[];
  frames: Frame[];
  relations: Relation[];
  marks: Mark[];
  /** A sign or a word that agents put on boxes, frames and lines, by id. */
  badges: Badges;
  layout: NodeLayout[];
  commands: RunningCommand[];
};

export type Badges = Record<string, string>;
/** What an agent wants the user to look at: a box, a frame or a line. */
export type Pointed = { id: string; tab: string; name: string; text: string; conversation: string };

/** Something done to a canvas, in this order, so that the page can take back what an agent did or do it again. */
export type Change = {
  restore?: string[]; move?: { items: string[]; to: string; nodes: NodeLayout[]; attach: (readonly [string, string])[] };
  frames?: Frame[]; layout?: NodeLayout[]; relations?: Relation[]; colours?: [item: string, colour: Tint | null][]; badges?: [id: string, text: string | null][];
  /** `stamp`: the content that it goes over. After any other one, it is left out. */
  text?: { id: string; text: string; stamp: string }; remove?: string[];
};
/** What an agent did to a canvas in one call. `by`: its exchange. */
export type AgentStep = { tab: string; conversation: string; by: string; what: "made" | "arranged" | "removed" | "moved" | "wrote"; back: Change; forth: Change };
export type LiveEvent =
  | ({ type: "snapshot" } & MapState)
  | { type: "exchange"; exchange: Exchange }
  | { type: "conversation"; conversation: ConversationInfo }
  | { type: "item"; item: Item }
  | { type: "tabs"; tabs: Tab[] }
  | { type: "frame"; frame: Frame }
  | { type: "relations"; relations: Relation[] }
  | { type: "marks"; marks: Mark[] }
  | { type: "commands"; commands: RunningCommand[] }
  | { type: "badges"; badges: Badges }
  | ({ type: "step" } & AgentStep)
  | ({ type: "point" } & Pointed)
  /** `by` is the page that moved them, so it can skip its own echo. */
  | { type: "layout"; nodes: NodeLayout[]; by: string }
  | { type: "ping" };

/** `from`: what the user calls its provider. `main`: in the short list. `levels`: the thinking levels it has. `helps`: the one it helps along with when none is chosen. `served`: a plugin gives it, and it runs on this computer. */
export type ModelInfo = { provider: string; from: string; modelId: string; name: string; levels: Thinking[]; helps: Thinking; main: boolean; served?: true; /** Its provider has a long list, and the user did not pick it. It is offered nowhere, but goes on working where it is in use. */ unpicked?: true; /** What it takes and costs, for picking it from a long list. */ says?: string };
/**
 * One provider in Settings. `usual`: shown also when it is not in use. `browser`: the words for its own sign-in, where it has one.
 * `in`: how the user signed in. `unchecked`: the key was saved, but nobody said whether it is right.
 */
export type ProviderSignIn = {
  id: string; name: string; usual?: boolean; browser?: { button: string; done: string }; keyPage: string; note?: string;
  in?: "browser" | "key"; unchecked?: boolean;
};
export type SignIn = {
  providers: ProviderSignIn[];
  local?: { address: string; error?: string };
  /** A sign-in waiting for the browser, or why the last one failed. */
  pending?: { provider: string; url: string; /** To type or compare on that page. */ code?: string; /** The user has to paste the address that the page ends at. */ paste?: boolean };
  failed?: string;
};
/** `suggested`: what a conversation without a model gets, the last one used if it is still there. */
/**
 * What helps along. `on`: short summaries on collapsed conversations. `all`: the one model that writes them, and `judge` the one that judges
 * commands in Auto, whatever the conversation uses. Without one, the small model of the conversation's provider does it, or else its own.
 * `search`: the model of OpenAI that searches the web, and `levels.search` how long it thinks. `words`: the user's own instructions for summaries.
 */
export type Helpers = { on: boolean; all?: ModelRef; judge?: ModelRef; search?: string; levels?: { search?: Thinking }; words?: string };
/** `small`: the ids of the small models that are known, by provider. `words`: the instructions for summaries when the user has none. */
export type ModelsState = { helpers: Helpers; words: string; small: Record<string, string>; /** Those of plugins that only help along. */ here: ModelInfo[]; /** By provider with a long list: the ids that the user picked, also of those that are gone. */ picked: Record<string, string[]>; signIn: SignIn; models: ModelInfo[]; suggested?: ModelRef; /** What the user chose for all new conversations. Without it, they get the model of the one before. */ start?: ModelRef };

/** A tool of a server that the user connected. `hash`: of all that it says. `changed`: it says something else than when it was switched on. `claims`: what the server says it does, which nobody checks. */
export type ConnectedTool = { name: string; hash: string; on: boolean; changed?: true; title?: string; about: string; claims?: "reads" | "destroys"; takes: { name: string; about?: string; needed: boolean }[] };
/** A server with tools for agents. `says`: what runs. `keys`: only their names. `left`: how many of its tools cannot be used. */
export type Connection = { id: string; name: string; says: string; online: boolean; /** Of one that is online. */ signIn?: "needed" | "done"; keys: string[]; now: "off" | "starting" | "running"; problem?: string; tools: ConnectedTool[]; left: number };
/** `trouble`: why none of them counts. */
export type ConnectionsState = { trouble?: string; connections: Connection[] };
/** What would run, with the whole path of the program first. `says`: the same in one line. `online`: it is no program, but the address of a server. */
export type FoundProgram = { words: string[]; says: string; online?: true };
