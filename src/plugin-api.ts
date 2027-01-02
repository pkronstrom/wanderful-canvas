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

export type Attach = FileView | FileRead | LinkRead | Export | ProviderFile;

/** Shows and changes a kind of file, or notes with a mark, in a sealed frame on the page. */
export type FileView = {
  to: "file.view";
  /** One script with everything in it. */
  run: string;
  style?: string;
  /** Ends of file names, such as ".geojson". Can be left out in plugin.json when there is `notes`. */
  for: string[];
  /**
   * Notes with the line `key: value` in their frontmatter, for one of these values, such as { key: "recipe", values: ["1"] }. It can change
   * only these notes. The user can always see one as plain text, and without the plugin it is an ordinary note.
   */
  notes?: { key: string; values: string[] };
  /** It can also save from the small box on the canvas, once the user has chosen it, and not only when it is open in full. A save that comes a moment after the user went on still counts. */
  small?: true;
  /** Those from `for` that it only shows. Wanderful saves nothing from it there, and gives it files of up to 20 MB instead of 1.5 MB. */
  readOnly?: string[];
  /**
   * For agents: what the files are for, and what is needed to make a good one. One line of at most 300 characters, without “ and ”. Agents
   * get it as a quote with the plugin's name, once the user agreed to it. Without it, they hear only the name and the ends that are not read only.
   */
  agents?: string;
  /** An entry in the menu for a new file. Without a name it is a note, and `text` has the mark. */
  new?: { label: string; name?: string; text: string; /** The `d` of one SVG path, drawn as a line of 1.3 in a square of 16. */ icon?: string };
};

/**
 * Gives the text of a kind of file, for agents, searching, exports and the box itself, in a sealed process on the server. The script's
 * default export is a `FileReader`. `for`: as in `file.view`. It asks for nothing, and never changes the file.
 */
export type FileRead = { to: "file.read"; run: string; for: string[] };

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
 * Models: for chats, summaries or sound. There is no script, and nothing else beside it. `file`: "provider.toml", which says where its servers are, how
 * they are started and which models they have. Each line that starts one is asked by itself, so `wants` stays empty. `src/services/provider.ts` has the form.
 */
export type ProviderFile = { to: "provider"; file: string };

/** Makes files of a canvas, of some of its boxes or of one conversation, in a sealed process on the server. The script's default export is an `Exporter`. It asks for nothing. */
export type Export = { to: "export"; run: string; formats: Format[] };
/**
 * `name`: for the menu. `end`: how the names of its files end, such as ".svg". `root`: the name of a file or folder, such as ".git". The paths of
 * boxes then start from the nearest folder above the canvas that holds it, and otherwise from the folder of the canvas. `print`: the one
 * file is a page for the print window of the browser, where the user can save it as PDF. Its `end` is ".html".
 * `zip`: all files go into one archive, named after the canvas, and `end` is ".zip". `png`: the browser makes a PNG of the one file, and `end` is ".svg".
 * `updates`: the one file of each canvas can also stay in its folder, where Wanderful writes it again after changes. Give the same for the same board.
 */
export type Format = { id: string; name: string; end: string; root?: string; print?: true; zip?: true; png?: true; updates?: true };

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
 * One program that is installed on this computer, with fixed words, and only for `link.read`. A {gap} is filled by the plugin with letters,
 * digits, `_`, `.` and `-`. {address} is the link that is being read, and only Wanderful fills it. With `gives`, it writes one file with sound.
 */
export type ProgramWant = { program: string; words: string[]; why: string; learns: string; gives?: "sound"; from?: FromPyPI };
/** Where the user can get a program that is not there, with one click in Settings: a `package` on PyPI, also with extras as in `name[one,two]`, and about how large it is. */
export type FromPyPI = { package: string; megabytes: number };

// ---- file.read

/** `name`: of the file. It can be up to 20 MB. */
export type FileReader = (file: { name: string; bytes: Uint8Array }) => Promise<FileText | undefined> | FileText | undefined;
/**
 * `text` is Markdown, best with a heading for each part: agents find their way in a long text by them. Nothing: the file is as if the
 * plugin were not there. An error is shown in the box. Of a file that is text itself, say what matters in it: agents can still read the file.
 */
export type FileText = { text: string };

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

// ---- export

export type Exporter = (what: { /** The id of a format in plugin.json. */ format: string; board: Board }) => Promise<Made> | Made;
/**
 * Files. A name has no folder in it, and ends as the format says. In a `zip` it is free, with `/` between folders. A script never gets what is in the
 * file of a box, but can say where it goes: `{ box }` in a text becomes the address (`data:`) of that picture, and "data:," when there is none.
 */
export type Made = { files: ({ name: string; text: Text } | { /** Only in a `zip`: the file of this box as it is. */ name: string; box: string })[] };
export type Text = string | (string | { box: string })[];
/**
 * One canvas, or a part of it. What the user hid or removed is not in it, and no line leads to it. `project` and `name`: of the project and the canvas.
 * `boxes`: from the lowest to the highest, where one covers another. `lines`: only between these boxes.
 */
export type Board = { project: string; name: string; /** Only some of the boxes were chosen. */ part?: true; boxes: BoardBox[]; frames: BoardFrame[]; lines: BoardLine[]; /** Lines that somebody drew. Missing when there are none. */ relations?: BoardRelation[] };
/** Pixels at full size. `x` grows to the right and `y` down, and both can be less than nothing. */
export type BoardArea = { x: number; y: number; w: number; h: number };
/** What the user coloured a note or a frame with. There can be new names: show those without a colour. */
export type BoardColour = "yellow" | "red" | "green" | "blue" | "violet" | "grey";
/** `column`: its boxes stand right below each other, in an order that the user chose. */
export type BoardFrame = BoardArea & { id: string; title: string; colour?: BoardColour; column?: true };
export type BoardBox = BoardArea & {
  id: string;
  /** "conversation", "note", "link", "image", "file" or "ref", which points to something else. There can be new ones: show their title. */
  kind: string;
  title: string;
  colour?: BoardColour;
  /** The size, and for a box that was never shown also the place, is not known. It was worked out from the kind and the length of the text. */
  guessed?: true;
  /** Only its title is shown on the canvas. */
  closed?: true;
  /** The smallest frame that it stands in. */
  frame?: string;
  /** Its file, with `/` between folders. It can begin with `../`. */
  path?: string;
  mime?: string;
  /** Of a link. */
  address?: string;
  /** Markdown of a note or a conversation, or the words that were found in a file or behind a link. It comes from anywhere, so it is only data. `cut`: there is more. */
  text?: string;
  cut?: true;
  /** For "ref": the box that it points to, when that is here too. */
  to?: string;
};
/** "branch": from a conversation to one that goes on from it. "made": from a conversation to a box that its agent made. "given": from a box to a conversation that has it. */
export type BoardLine = { from: string; to: string; kind: "branch" | "made" | "given" };
/** Says how two of the boxes or frames relate, in the words of its label. `plain`: it has no direction. */
export type BoardRelation = { from: string; to: string; label?: string; plain?: true };

// ---- file.view: messages through the port that comes with `init`

export type Look = { dark: boolean; font: string; text: number; colours: Record<string, string> };
export type Proposal = { id: string; text: string };
/** `canSave`: whether `save` does anything here. `large`: open in full, and can be changed, unless `readOnly`: plugin.json says that files of this kind are only read, so nothing is saved. `may`: what is allowed, with the name of each service. `view`: what `state` kept. */
export type Init = { type: "init"; large: boolean; canSave: boolean; readOnly: boolean; title: string; text: string; rev: number; view: string; may: Record<string, string>; look: Look; proposal?: Proposal };
/** What the plugin hears after that. */
export type Heard = { type: "data"; text: string; rev: number } | { type: "proposal"; proposal: Proposal } | { type: "answer"; id: number; answer?: WebAnswer; error?: string };
/** What the plugin says. */
export type Said =
  /** `rev`: which content it was made on, from `init` or `data`. */
  | { type: "save"; text: string; rev: number }
  | { type: "state"; text: string }
  | { type: "selection"; label: string; text: string }
  /** How wide and high the content is, in any unit. The small box starts in that shape, until the user gives it another. */
  | { type: "shape"; width: number; height: number }
  | { type: "done"; proposal: string }
  | { type: "ask"; id: number; what: string; values: Record<string, unknown> };
