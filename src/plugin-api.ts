/**
 * What a plugin and Wanderful say to each other. Plugins import only the types from here, when they are built:
 *   import type { Init } from "../../../src/plugin-api.ts";
 * The seams, and what a plugin may ask for, are all in this file. `src/manifest.ts` checks what a plugin.json really says.
 */

/** plugin.json. All paths are inside the folder of the plugin. */
export type Manifest = {
  api: 2;
  /** Small letters, digits and `-`, and also the name of the folder. */
  id: string;
  name: string;
  version: string;
  description: string;
  /** Where it attaches: each seam at most once. */
  attaches: Attach[];
  /** What it asks the user for. Each is off until the user allows it. */
  wants?: Record<string, Want>;
};

export type Attach = FileView | LinkRead | ModelsServe;

/** Shows and changes a kind of file, in a sealed frame on the page. */
export type FileView = {
  to: "file.view";
  /** One script with everything in it. */
  run: string;
  style?: string;
  /** Ends of file names, such as ".geojson". */
  for: string[];
  /** Those from `for` that it only shows. Wanderful saves nothing from it there, and gives it files of up to 20 MB instead of 1.5 MB. */
  readOnly?: string[];
  /**
   * For agents: what the files are for, and what is needed to make a good one. One line of at most 300 characters, without “ and ”. Agents
   * get it as a quote with the plugin's name, once the user agreed to it. Without it, they hear only the name and the ends that are not read only.
   */
  agents?: string;
  /** An entry in the menu for a new file. */
  new?: { label: string; name: string; text: string; /** The `d` of one SVG path, drawn as a line of 1.3 in a square of 16. */ icon?: string };
};

/** Gives the text behind a link, in a sealed process on the server. The script's default export is a `LinkReader`. */
export type LinkRead = {
  to: "link.read";
  run: string;
  /**
   * Names of sites, such as "youtube.com". Those below it, such as "www.youtube.com", are meant too. "*": also every other page, after all
   * plugins that name its site. It needs a want that gives "page-data", and there the plugin gets nothing but that.
   */
  for: string[];
  /** Kinds of links that the user can switch on and off, each by itself. Without them, the plugin is on or off as a whole. */
  types?: LinkType[];
};
/** `shows`: one line for the user. `uses`: names from `wants`. One that only types use that are off is refused, whatever was allowed. */
export type LinkType = { id: string; name: string; shows: string; uses: string[] };

/**
 * Chat models that run on this computer. There is no script: Wanderful starts the program when one of them is asked something, and stops
 * it when nobody needs it. One runs at a time for each address.
 */
export type ModelsServe = {
  to: "models.serve";
  /** Where the server listens, in the form of OpenAI, such as "http://127.0.0.1:9000/v1". Only on this computer, and with a port. */
  at: string;
  /** The one of `wants` that is the server: a program that goes on running until it is told to end. {model} in its words is the model that is needed. */
  start: string;
  models: ServedModel[];
};
/**
 * `id`: what the server calls it. `word`: what {model} becomes, when that is another name. `context`: in tokens, as the server is started.
 * `thinks`: it can think before it answers, switched by `enable_thinking` for its chat template. `small`: the same server offers it beside
 * each of the others and loads it only when it is asked. It writes summaries, and conversations cannot pick it.
 */
export type ServedModel = { id: string; name: string; word?: string; context: number; thinks?: boolean; small?: boolean };

/** `why` and `learns` are shown to the user. */
export type Want = WebWant | PageWant | SoundWant | ProgramWant;
/**
 * One address with {gaps}. The plugin fills them, and only Wanderful fills {key}. `true`: the user gives the address.
 * `every`: least time between two requests, in milliseconds.
 */
export type WebWant = { web: string | true; why: string; learns: string; every?: number; gives?: undefined };
/**
 * What the page of the link says about itself, only for `link.read`: a `PageData`. Always the link that is being read, and no other address. The
 * page is visited once, also for its text. For the `picture` of a card, name this want, and as the value `address` one that stands in the data.
 */
export type PageWant = { gives: "page-data"; web: "{address}"; why: string; learns: string };
/** `meta`: by the name or property, in small letters. `data`: blocks of JSON-LD. Anything can be in them, so read them with care. */
export type PageData = { title: string; meta: Record<string, string>; data: unknown[] };
/**
 * Sound, only for `link.read`. The script never asks for it: it offers it in `LinkText`, and Wanderful gets it when the user presses
 * "Transcribe", or says yes to an agent that asks for it. "any": from the public https address that the plugin gives as the value `address`.
 */
export type SoundWant = { gives: "sound"; web: "any"; why: string; learns: string };
/**
 * One program that is installed on this computer, with fixed words, and only for `link.read` and `models.serve`. A {gap} is filled by the plugin with letters,
 * digits, `_`, `.` and `-`. {address} is the link that is being read, and only Wanderful fills it. With `gives`, it writes one file with sound.
 */
export type ProgramWant = { program: string; words: string[]; why: string; learns: string; gives?: "sound" };

// ---- link.read

export type LinkReader = (link: {
  address: string;
  /** Names from `wants` that the user allowed. */
  may: string[];
  /** Ids from `types` in plugin.json that are on. Give nothing for a link of another type, so that it stays an ordinary link. */
  types?: string[];
  /** Asks for one of them. Fails with words for the user. */
  ask(what: string, values?: Record<string, string>): Promise<Answer>;
}) => Promise<LinkText | undefined>;
/** `text` is Markdown. Without an answer, Wanderful reads the link as if the plugin were not there. So it does after an error, which is shown in the box. An empty `text` beside a card that was made of "page-data" keeps the text that Wanderful found in the page. */
export type LinkText = { title: string; text: string; card?: Card; sound?: Sound };
/** Offers the sound behind the link, and the box gets a button that turns it into text. `want`: one of `wants` that gives sound. `length`: in seconds, when it is known. The plugin gets neither the sound nor its text. */
export type Sound = { want: string; values?: Record<string, string>; length?: number };
/**
 * What the box shows in place of the start of the text. It is only data, and Wanderful draws it. Agents get the text and never this, so
 * put the facts there too. What is too long is cut, and what does not work is left out (`src/cards.ts` has the limits).
 * `picture`: one of `wants` that gives a picture, with the values for its gaps. Wanderful gets it when the user allowed that.
 * `links`: only https. The box shows the real site beside each.
 */
export type Card = {
  title: string; subtitle?: string; facts?: { label: string; value: string }[]; summary?: string;
  picture?: { want: string; values?: Record<string, string> };
  links?: { label: string; address: string }[];
};
/** As it is kept with the box, after it was checked. */
export type LinkCard = { title: string; subtitle?: string; facts: { label: string; value: string }[]; summary?: string; links: { label: string; address: string }[]; picture?: { hash: string; mime: string; size: number }; /** It was made of the page itself, which was at this site in the end. */ page?: string };

/** What a want gives: data or a picture from the web, or what a program printed and the text files that it wrote where it was started. */
export type Answer = WebAnswer | ProgramAnswer;
export type WebAnswer = { json: unknown } | { mime: string; data: string };
export type ProgramAnswer = { printed: string; files: { name: string; text: string }[] };

// ---- file.view: messages through the port that comes with `init`

export type Look = { dark: boolean; font: string; text: number; colours: Record<string, string> };
export type Proposal = { id: string; text: string };
/** `large`: open in full, and can be changed, unless `readOnly`: plugin.json says that files of this kind are only read, so nothing is saved. `may`: what is allowed, with the name of each service. `view`: what `state` kept. */
export type Init = { type: "init"; large: boolean; readOnly: boolean; title: string; text: string; rev: number; view: string; may: Record<string, string>; look: Look; proposal?: Proposal };
/** What the plugin hears after that. */
export type Heard = { type: "data"; text: string; rev: number } | { type: "proposal"; proposal: Proposal } | { type: "answer"; id: number; answer?: WebAnswer; error?: string };
/** What the plugin says. */
export type Said =
  /** `rev`: which content it was made on, from `init` or `data`. */
  | { type: "save"; text: string; rev: number }
  | { type: "state"; text: string }
  | { type: "selection"; label: string; text: string }
  | { type: "done"; proposal: string }
  | { type: "ask"; id: number; what: string; values: Record<string, unknown> };
