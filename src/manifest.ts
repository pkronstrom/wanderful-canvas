import { UserError } from "./errors.ts";
import { MAX_READ_ONLY, type PluginDetail as Detail } from "./shared.ts";
import type { Attach, FileView, LinkRead, LinkType, Manifest, ModelsServe, ProgramWant, ServedModel, Want } from "./plugin-api.ts";

/** One that was read and checked. */
export type Checked = Omit<Manifest, "wants"> & { wants: Record<string, Want> };
type Raw = Record<string, unknown>;

export const PLUGIN_ID = /^[a-z][a-z0-9-]{1,40}$/;
const NEWER = "Needs a newer Wanderful.";
/** Steps of a path that stay in the folder: none is empty, or starts with a dot. */
const PATH = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/){0,4}[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
/** Those have a meaning of their own here. */
const OURS = /\.(md|markdown|html?|svg|pdf|png|jpe?g|gif|webp|csv|tsv|tab|txt)$|\.env(\.|$)/;
/**
 * They run whatever they are given, or change this computer, so fixed words would say little about what happens. No such list is ever
 * whole: what protects the user is that they see the program and all its words before they allow it.
 */
const RUNS_ANYTHING = new Set("sh bash zsh fish dash ksh csh tcsh env sudo su doas xargs osascript open node nodejs bun bunx npm npx pnpm yarn deno ruby php python pythonw pypy pip pipx uv uvx perl lua luajit tclsh wish java swift eval exec awk gawk mawk nawk sed find make gmake git ssh nohup nice timeout gtimeout expect vi vim nvim emacs ed ex tmux screen rm dd tar launchctl security busybox".split(" "));
/** Also with a version behind the name, as in python3.12. */
export const runsAnything = (name: string) => RUNS_ANYTHING.has(name.toLowerCase()) || RUNS_ANYTHING.has(name.toLowerCase().replace(/-?[\d.]+$/, ""));
/** JavaScript has something of its own under these names, such as "constructor". */
const taken = (name: string) => name in {};

const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const words = (value: unknown, what: string, most = 300): string => {
  // Signs that cannot be seen could turn around what the user is asked.
  if (typeof value !== "string" || !value.trim() || value.length > most || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value)) throw new UserError(`This plugin's ${what} is missing, too long or has signs that cannot be shown.`);
  return value.trim();
};
/** Words that agents get between “ and ”. So these cannot be in them, and nothing that the user would not see when agreeing to them. */
const forAgents = (value: unknown): string => {
  const line = words(value, "line for agents");
  if (/[“”„‟]|[^\P{Z} ]|\p{Default_Ignorable_Code_Point}/u.test(line)) throw new UserError("This plugin's line for agents has signs that cannot be shown, or “ and ”.");
  return line;
};
const pathIn = (value: unknown, end: string): string => {
  const path = words(value, "file to run", 200);
  if (!PATH.test(path) || !path.endsWith(end)) throw new UserError(`This plugin names a file that is not a ${end} file in its own folder.`);
  return path;
};
const names = (value: unknown, form: RegExp, most: number, problem: string): string[] => {
  if (!Array.isArray(value) || !value.length || value.length > most || !value.every((one) => typeof one === "string" && one.length < 100 && form.test(one))) throw new UserError(problem);
  return [...new Set(value as string[])];
};

/** The computer in an address stands before any gap, so nothing that is filled in can change it. */
export function checkAddress(address: string, open = false): string {
  const start = /^https?:\/\/[^/{}\s?#@\\]+\//.exec(address)?.[0];
  if (!start || !URL.canParse(address.replace(/\{\w+\}/g, "x"))) throw new UserError("This address does not work. It starts with https://, a name and a slash.");
  if (!open && !start.startsWith("https://")) throw new UserError("A plugin's own addresses start with https://.");
  return address;
}

/** Only what a path is made of: it starts with a move, and holds no words, addresses or tags. */
const ICON = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9\s,.-]{1,600}$/;
/** The ends that it changes. One that also fits an end that is only read is never changed. */
export const changesOf = ({ for: ends, readOnly = [] }: Pick<FileView, "for" | "readOnly">) => ends.filter((one) => !readOnly.some((end) => one.endsWith(end)));
function fileView(raw: Raw): FileView {
  const ends = names(raw.for, /^(\.[a-z0-9-]{1,20}){1,3}$/, 20, "This plugin does not say which files it opens.");
  if (ends.some((one) => OURS.test(one))) throw new UserError("This plugin takes files that Wanderful opens itself.");
  const readOnly = raw.readOnly === undefined ? [] : names(raw.readOnly, /^\./, 20, "This plugin does not say properly which files it only reads.");
  if (readOnly.some((one) => !ends.includes(one))) throw new UserError("This plugin says that it only reads files that it does not open.");
  const agents = raw.agents === undefined ? undefined : forAgents(raw.agents);
  if (agents && !changesOf({ for: ends, readOnly }).length) throw new UserError("This plugin tells agents how to make files that it only reads.");
  const fresh = raw.new;
  if (fresh !== undefined && !isObject(fresh)) throw new UserError("This plugin's new file could not be read.");
  if (fresh && !ends.some((one) => String(fresh.name).toLowerCase().endsWith(one) && !String(fresh.name).includes("/"))) throw new UserError("This plugin makes files that it does not open.");
  if (fresh && readOnly.some((one) => String(fresh.name).toLowerCase().endsWith(one))) throw new UserError("This plugin makes files that it only reads, so nobody could fill them.");
  if (fresh && (typeof fresh.text !== "string" || fresh.text.length > 5000)) throw new UserError("This plugin's first text is missing or too long.");
  if (fresh?.icon !== undefined && (typeof fresh.icon !== "string" || !ICON.test(fresh.icon))) throw new UserError("This plugin's icon could not be read.");
  return {
    to: "file.view", run: pathIn(raw.run, ".js"), for: ends,
    ...(readOnly.length && { readOnly }),
    ...(agents && { agents }),
    ...(raw.style !== undefined && { style: pathIn(raw.style, ".css") }),
    ...(fresh && { new: { label: words(fresh.label, "label", 40), name: words(fresh.name, "file name", 80), text: fresh.text as string, ...(fresh.icon !== undefined && { icon: fresh.icon as string }) } }),
  };
}
function linkTypes(raw: unknown): LinkType[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 12 || !raw.every(isObject)) throw new UserError("The types of links of this plugin could not be read, or are too many.");
  const all = raw.map(({ id, name, shows, uses }): LinkType => {
    if (typeof id !== "string" || !PLUGIN_ID.test(id) || taken(id)) throw new UserError("This plugin has a type of link without a proper id.");
    if (!Array.isArray(uses) || !uses.every((one) => typeof one === "string")) throw new UserError("This plugin does not say what each type of link uses.");
    return { id, name: words(name, "name of a type", 40), shows: words(shows, "line about a type", 200), uses: [...new Set(uses as string[])] };
  });
  if (new Set(all.map(({ id }) => id)).size < all.length) throw new UserError("This plugin has the same type of link twice.");
  return all;
}
const linkRead = (raw: Raw): LinkRead => ({
  to: "link.read", run: pathIn(raw.run, ".js"),
  for: names(raw.for, /^\*$|^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, 20, "This plugin does not say which sites it reads, as in youtube.com."),
  ...(raw.types !== undefined && { types: linkTypes(raw.types) }),
});
/** Only this computer, and never a port that is not said. */
const HERE = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}(\/[A-Za-z0-9_-]+){0,4}$/;
function modelsServe(raw: Raw): ModelsServe {
  const at = words(raw.at, "address for its models", 100);
  if (!HERE.test(at) || !URL.canParse(at)) throw new UserError("A plugin's models are at an address of this computer with a port, as in http://127.0.0.1:9000/v1.");
  if (!Array.isArray(raw.models) || !raw.models.length || raw.models.length > 20 || !raw.models.every(isObject)) throw new UserError("The models of this plugin could not be read, or are too many.");
  const models = raw.models.map(({ id, name, word, context, thinks, small }): ServedModel => {
    const made = { id: words(id, "id of a model", 200), name: words(name, "name of a model", 60) };
    // It becomes one word for a program: neither a path nor an option.
    if (small !== true && !/^[A-Za-z0-9][\w.-]{0,199}$/.test(String(word ?? id))) throw new UserError(`The model ${made.name} needs a “word” of letters, digits, “_”, “.” and “-”, for the program that starts it.`);
    if (!Number.isInteger(context) || (context as number) < 1000 || (context as number) > 100_000_000) throw new UserError(`This plugin does not say how much ${made.name} can read at once.`);
    return { ...made, ...(word !== undefined && { word: word as string }), context: context as number, ...(thinks === true && { thinks }), ...(small === true && { small }) };
  });
  for (const key of [(one: ServedModel) => one.id, wordOf]) if (new Set(models.map(key)).size < models.length) throw new UserError("This plugin has the same model twice.");
  if (models.every(({ small }) => small)) throw new UserError("A small model stands beside another one. This plugin has only small ones.");
  return { to: "models.serve", at, start: words(raw.start, "program for its models", 20), models };
}
export const wordOf = ({ id, word = id }: ServedModel) => word;
/** The words that start one model. */
export const wordsFor = (line: string[], model: ServedModel) => line.map((one) => one.replaceAll("{model}", wordOf(model)));

/** The places where a plugin can attach. A new one is one entry here, its types in plugin-api.ts, and where it is called. */
const SEAMS: Record<string, (raw: Raw) => Attach> = { "file.view": fileView, "link.read": linkRead, "models.serve": modelsServe };

function attaches(raw: unknown): Attach[] {
  if (!Array.isArray(raw) || !raw.length || !raw.every(isObject)) throw new UserError("This plugin does not say where it attaches.");
  const all = raw.map((one) => {
    if (typeof one.to !== "string" || !Object.hasOwn(SEAMS, one.to)) throw new UserError(NEWER);
    return SEAMS[one.to]!(one);
  });
  if (new Set(all.map(({ to }) => to)).size < all.length) throw new UserError("This plugin attaches to the same place twice.");
  return all;
}

function program(raw: Raw, about: { why: string; learns: string; gives?: "sound" }): ProgramWant {
  const name = words(raw.program, "program", 40);
  if (!/^[A-Za-z0-9][\w.+-]*$/.test(name) || runsAnything(name)) throw new UserError("This plugin asks for a program that cannot be allowed.");
  if (!Array.isArray(raw.words) || raw.words.length > 40) throw new UserError("This plugin does not say with which words its program runs.");
  const line = raw.words.map((one) => words(one, "words for a program"));
  // Its folder stands in Wanderful's own, so a few steps up are the files that say what is allowed.
  if (line.some((one) => /(^|[^.])\.\.($|[^.])/.test(one))) throw new UserError("This plugin's program would leave its folder.");
  // What is left after the gaps are taken out has no brackets, so none is overlooked.
  if (line.some((one) => /[{}]/.test(one.replace(/\{\w+\}/g, "")))) throw new UserError("This plugin has a broken gap in the words for a program.");
  return { program: name, words: line, ...about };
}

function wants(raw: unknown): Record<string, Want> {
  if (raw === undefined) return {};
  if (!isObject(raw) || Object.keys(raw).length > 10) throw new UserError("What this plugin asks for could not be read, or is too much.");
  return Object.fromEntries(Object.entries(raw).map(([name, want]): [string, Want] => {
    if (!/^[a-z]{1,20}$/.test(name) || taken(name) || !isObject(want)) throw new UserError("This plugin asks for something without a proper name.");
    if ((want.web === undefined) === (want.program === undefined)) throw new UserError("Each thing that a plugin asks for is one web address or one program.");
    const about = { why: words(want.why, "reason"), learns: words(want.learns, "privacy note") };
    if (want.gives === "page-data") {
      // Only Wanderful fills it, with the link that is being read.
      if (want.web !== "{address}") throw new UserError("What a page says about itself comes only from the link that is read: {address}.");
      return [name, { web: "{address}" as const, ...about, gives: "page-data" as const }];
    }
    if (want.gives !== undefined && want.gives !== "sound") throw new UserError(NEWER);
    const sound = want.gives && { gives: "sound" as const };
    if (want.program !== undefined) return [name, program(want, { ...about, ...sound })];
    // An address that is known only later is for nothing but sound, which the plugin itself never gets.
    if ((want.web === "any") !== !!sound) throw new UserError("Only sound can come from any address, and sound comes from any address or a program.");
    if (sound) return [name, { web: "any" as const, ...about, ...sound }];
    return [name, { web: want.web === true ? true : checkAddress(words(want.web, "address", 500)), ...about, every: Math.min(60_000, Math.max(0, Number(want.every) || 0)) }];
  }));
}

/** The first form of a manifest, that only the map had. One that is installed goes on working, and none is installed any more. */
function fromFirst(raw: Raw): Raw {
  const asked = isObject(raw.wants) ? raw.wants : {};
  return {
    ...raw, api: 2, attaches: [{ to: "file.view", run: "main.js", style: "main.css", for: raw.opens, new: raw.create }],
    wants: Object.fromEntries(Object.entries(asked).map(([name, want]) => [name, isObject(want) ? { why: want.why, learns: want.learns, every: want.every, web: want.address ?? true } : want])),
  };
}

/** `installed`: it is here already, so it may be of the first form. */
export function readManifest(text: string, installed = false): Checked {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {}
  if (!isObject(raw)) throw new UserError("plugin.json could not be read.");
  if (raw.api === 1) {
    if (!installed) throw new UserError("This plugin is made for an older Wanderful.");
    raw = fromFirst(raw);
  }
  const from = raw as Raw;
  if (from.api !== 2) throw new UserError(typeof from.api === "number" && from.api > 2 ? NEWER : "plugin.json does not say for which Wanderful it is made.");
  if (typeof from.id !== "string" || !PLUGIN_ID.test(from.id) || taken(from.id)) throw new UserError("This plugin's id does not work.");
  const made: Checked = { api: 2, id: from.id, name: words(from.name, "name", 60), version: words(from.version, "version", 30), description: words(from.description, "description"), attaches: attaches(from.attaches), wants: wants(from.wants) };
  const served = checkServed(made);
  if (Object.entries(made.wants).some(([name, want]) => name !== served && ("program" in want || want.gives)) && !seam(made, "link.read")) throw new UserError("Only a plugin that reads links can ask for a program or for sound.");
  if (readsAny(made) && !Object.values(made.wants).some(({ gives }) => gives === "page-data")) throw new UserError("Only a plugin that asks for what a page says about itself can read links to any site.");
  if (typesOf(made).some(({ uses }) => uses.some((name) => !Object.hasOwn(made.wants, name)))) throw new UserError("A type of link of this plugin uses something that the plugin does not ask for.");
  return made;
}

/** The program that gives models is only for that, and nothing in its line but the model is open. Gives its name in `wants`. */
function checkServed(made: Checked): string | undefined {
  const one = seam(made, "models.serve");
  if (!one) return undefined;
  const want = Object.hasOwn(made.wants, one.start) ? made.wants[one.start]! : undefined;
  if (!want || !("program" in want) || want.gives) throw new UserError("This plugin does not ask for the program that gives its models.");
  const gaps = want.words.flatMap((word) => word.match(/\{\w+\}/g) ?? []);
  if (gaps.some((gap) => gap !== "{model}")) throw new UserError("Only {model} can be open in the words of a program that gives models.");
  if (one.models.filter(({ small }) => !small).length > 1 && !gaps.length) throw new UserError("The words of the program do not say which model is wanted. Put {model} in them.");
  if (typesOf(made).some(({ uses }) => uses.includes(one.start))) throw new UserError("The program that gives models is not for links.");
  return one.start;
}

export const seam = <To extends Attach["to"]>({ attaches }: Checked, to: To) => attaches.find((one): one is Extract<Attach, { to: To }> => one.to === to);
/** The kinds of links that can be switched on and off by themselves. */
export const typesOf = (manifest: Checked): LinkType[] => seam(manifest, "link.read")?.types ?? [];
/** Whether it also reads links that no plugin names the site of. */
export const readsAny = (manifest: Checked): boolean => seam(manifest, "link.read")?.for.includes("*") === true;
const sitesOf = (sites: string[]) => { const named = sites.filter((one) => one !== "*").join(", "); return !sites.includes("*") ? named : named ? `${named}, and any other web page` : "any web page"; };
/** The files that a plugin is made of, besides plugin.json and its README. */
export const filesOf = ({ attaches }: Checked): string[] => [...new Set(attaches.flatMap((one) => (one.to === "models.serve" ? [] : [one.run, ...("style" in one && one.style ? [one.style] : [])])))];
/** Where it attaches, in plain words. */
export const doesOf = ({ attaches }: Checked): string[] => attaches.flatMap((one) => (one.to === "file.view"
  ? [`Opens every box whose name ends in ${one.for.join(", ")}`, ...(one.readOnly ? [`Only reads ${one.readOnly.join(", ")}, and never changes these files. Gets them up to ${MAX_READ_ONLY / 1e6} MB`] : [])]
  : one.to === "link.read" ? [`Reads links to ${sitesOf(one.for)}`] : [`Gives chat models that run on this computer: ${one.models.map(({ name }) => name).join(", ")}`]));
const startOf = (want: Want | undefined, model: ServedModel) => (want && "program" in want ? [want.program, ...wordsFor(want.words, model)].join(" ") : "");
/** What agents get by it. */
function agentsGet(one: Attach): string {
  if (one.to === "models.serve") return "What you ask its models stays on this computer, apart from what their tools fetch";
  if (one.to === "link.read") return "Agents read the text it got, with the tools they have";
  const changes = changesOf(one);
  return `Agents work on the file itself, with the tools they have${changes.length ? `. While this is on, they hear that it draws ${changes.join(", ")}, and can put new files of that kind on the canvas without asking` : ""}`;
}
/** The first half of a line about a file viewer. */
function showsOf(view: FileView): string {
  const { for: ends, readOnly = [] } = view;
  if (!readOnly.length) return `Shows and changes files that end in ${ends.join(", ")}, in a sealed frame`;
  const changes = changesOf(view);
  return `Shows files that end in ${ends.join(", ")}, in a sealed frame. ${changes.length ? `Changes ${changes.join(", ")}, and only` : "Only"} reads ${readOnly.join(", ")}`;
}
/**
 * What it is tied to, by the names that plugin.json uses: the hooks it is called at, what agents get by it, and what it can reach once
 * that is allowed. It is made from what was checked, so a plugin cannot say less than it does.
 */
export function detailsOf({ attaches, wants }: Checked): Detail[] {
  return [
    ...attaches.map((one): Detail => one.to === "file.view"
      ? { name: "Hook file.view", says: `${showsOf(one)}${one.new ? `. Adds “${one.new.label}” to the menu` : ""}` }
      : one.to === "models.serve" ? { name: "Hook models.serve", says: `When you ask one of its models, its program is started and asked at ${one.at}. It is stopped when nobody needs it` }
      : { name: "Hook link.read", says: `Gets the text behind a link to ${sitesOf(one.for)}, in a sealed process` }),
    ...attaches.flatMap((one) => ("types" in one ? (one.types ?? []) : [])).map(({ name, shows, uses }): Detail => ({ name: `Type ${name}`, says: `${shows}. Uses ${uses.join(", ") || "nothing"}` })),
    ...attaches.flatMap((one) => (one.to === "models.serve" ? one.models.map((model): Detail => (model.small ? { name: `Model ${model.name}`, says: "Writes summaries, beside the others" } : { name: `Model ${model.name}`, code: startOf(wants[one.start], model) })) : [])),
    { name: "Tools for agents", says: `None. ${attaches.map(agentsGet).join(". ")}` },
    ...Object.entries(wants).map(([name, want]): Detail => ("program" in want
      ? { name: `Program ${name}`, code: `${want.program} ${want.words.join(" ")}` }
      : want.gives === "page-data" ? { name: `Web ${name}`, says: "Only the page of the link that is read: what it says about itself for machines, and a picture that it names" }
      : want.web === "any" ? { name: `Web ${name}`, says: "Any public https address, only for sound, and only when you press Transcribe or say yes to an agent" }
      : want.web === true ? { name: `Web ${name}`, says: "An address that you give" } : { name: `Web ${name}`, code: want.web })),
  ];
}
