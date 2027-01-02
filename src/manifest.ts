import { UserError } from "./errors.ts";
import { isMarked, isSound, type Marker, MAX_READ_ONLY } from "./shared.ts";
import type { Attach, Export, FileRead, FileView, Format, FromPyPI, LinkRead, LinkType, Manifest, ProgramWant, ProviderFile, Want } from "./plugin-api.ts";
import { checkProvider, lineFor, type Provider, type ProviderModel, type ProviderServer, readProvider } from "./services/provider.ts";

/** One that was read and checked. */
export type Checked = Omit<Manifest, "wants" | "attaches"> & { wants: Record<string, Want>; attaches: Place[] };
/** `was`: the name under which an older version asked for all of its lines at once. */
export type Provides = ProviderFile & { provider: Provider; was?: string };
export type Place = Exclude<Attach, ProviderFile> | Provides;
type Raw = Record<string, unknown>;

export const PLUGIN_ID = /^[a-z][a-z0-9-]{1,40}$/;
const NEWER = "Needs a newer Wanderful.";
/** Steps of a path that stay in the folder: none is empty, or starts with a dot. */
const PATH = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/){0,4}[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
/** How the name of a file ends. */
const END = /^(\.[a-z0-9-]{1,20}){1,3}$/;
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
function marker(raw: unknown): Marker {
  const problem = "This plugin does not say properly which notes it shows.";
  if (!isObject(raw) || typeof raw.key !== "string" || !/^[A-Za-z][\w-]{0,40}$/.test(raw.key)) throw new UserError(problem);
  return { key: raw.key, values: names(raw.values, /^[\w.-]([\w .-]*[\w.-])?$/, 10, problem) };
}
/** As a user and an agent read it. */
export const marksOf = ({ key, values }: Marker) => values.map((value) => `“${key}: ${value}”`).join(" or ");
function fileView(raw: Raw): FileView {
  const notes = raw.notes === undefined ? undefined : marker(raw.notes);
  const ends = notes && raw.for === undefined ? [] : names(raw.for, END, 20, "This plugin does not say which files it opens.");
  if (ends.some((one) => OURS.test(one))) throw new UserError("This plugin takes files that Wanderful opens itself.");
  const readOnly = raw.readOnly === undefined ? [] : names(raw.readOnly, /^\./, 20, "This plugin does not say properly which files it only reads.");
  if (readOnly.some((one) => !ends.includes(one))) throw new UserError("This plugin says that it only reads files that it does not open.");
  const agents = raw.agents === undefined ? undefined : forAgents(raw.agents);
  const changes = !!notes || changesOf({ for: ends, readOnly }).length > 0;
  if (raw.small !== undefined && (raw.small !== true || !changes)) throw new UserError("This plugin does not say properly what it changes in the small box.");
  if (agents && !changes) throw new UserError("This plugin tells agents how to make files that it only reads.");
  const fresh = raw.new;
  if (fresh !== undefined && !isObject(fresh)) throw new UserError("This plugin's new file could not be read.");
  const isNote = !!fresh && fresh.name === undefined;
  if (isNote && !(notes && typeof fresh.text === "string" && isMarked(notes, fresh.text))) throw new UserError("This plugin makes a note that it does not show.");
  if (fresh && !isNote && !ends.some((one) => String(fresh.name).toLowerCase().endsWith(one) && !String(fresh.name).includes("/"))) throw new UserError("This plugin makes files that it does not open.");
  if (fresh && !isNote && readOnly.some((one) => String(fresh.name).toLowerCase().endsWith(one))) throw new UserError("This plugin makes files that it only reads, so nobody could fill them.");
  if (fresh && (typeof fresh.text !== "string" || fresh.text.length > 5000)) throw new UserError("This plugin's first text is missing or too long.");
  if (fresh?.icon !== undefined && (typeof fresh.icon !== "string" || !ICON.test(fresh.icon))) throw new UserError("This plugin's icon could not be read.");
  return {
    to: "file.view", run: pathIn(raw.run, ".js"), for: ends,
    ...(notes && { notes }),
    ...(raw.small && { small: true as const }),
    ...(readOnly.length && { readOnly }),
    ...(agents && { agents }),
    ...(raw.style !== undefined && { style: pathIn(raw.style, ".css") }),
    ...(fresh && { new: { label: words(fresh.label, "label", 40), ...(!isNote && { name: words(fresh.name, "file name", 80) }), text: fresh.text as string, ...(fresh.icon !== undefined && { icon: fresh.icon as string }) } }),
  };
}
function fileRead(raw: Raw): FileRead {
  const ends = names(raw.for, END, 20, "This plugin does not say which files it reads.");
  if (ends.some((one) => OURS.test(one) || isSound({ kind: "file", title: `x${one}`, file: { hash: "", mime: "", size: 0 } }))) throw new UserError("This plugin takes files that Wanderful reads itself.");
  return { to: "file.read", run: pathIn(raw.run, ".js"), for: ends };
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
/** The step of a path that marks a root. It may start with a dot, as such folders do, but leads nowhere else. */
const ROOT = /^\.?[A-Za-z0-9_-][A-Za-z0-9._-]{0,60}$/;
function format(raw: unknown): Format {
  if (!isObject(raw) || typeof raw.id !== "string" || !PLUGIN_ID.test(raw.id) || taken(raw.id)) throw new UserError("This plugin has a format without a proper id.");
  if (typeof raw.end !== "string" || !/^(\.[a-z0-9-]{1,20}){1,3}$/.test(raw.end)) throw new UserError("This plugin does not say how the names of its files end, as in .svg.");
  if (raw.root !== undefined && (typeof raw.root !== "string" || !ROOT.test(raw.root))) throw new UserError("This plugin's root is not the name of one file or folder.");
  if (raw.print !== undefined && raw.print !== true) throw new UserError("This plugin does not say properly what is printed.");
  if (raw.print && raw.end !== ".html") throw new UserError("Only a format that ends in .html can be printed.");
  if (raw.zip !== undefined && (raw.zip !== true || raw.end !== ".zip")) throw new UserError("Only a format that ends in .zip can be an archive.");
  if (raw.end === ".zip" && !raw.zip) throw new UserError("A format that ends in .zip has to be an archive.");
  if (raw.png !== undefined && (raw.png !== true || raw.end !== ".svg")) throw new UserError("Only a format that ends in .svg can become a PNG.");
  if (raw.updates !== undefined && (raw.updates !== true || raw.print || raw.zip || raw.png)) throw new UserError("This plugin does not say properly what is kept up to date.");
  return { id: raw.id, name: words(raw.name, "name of a format", 40), end: raw.end, ...(raw.root !== undefined && { root: raw.root }), ...(raw.print && { print: true as const }), ...(raw.zip && { zip: true as const }), ...(raw.png && { png: true as const }), ...(raw.updates && { updates: true as const }) };
}
function exports(raw: Raw): Export {
  if (!Array.isArray(raw.formats) || !raw.formats.length || raw.formats.length > 12) throw new UserError("This plugin does not say which formats it makes, or has too many.");
  const formats = raw.formats.map(format);
  if (new Set(formats.map(({ id }) => id)).size < formats.length) throw new UserError("This plugin has the same format twice.");
  return { to: "export", run: pathIn(raw.run, ".js"), formats };
}
/** The places where a plugin can attach. A new one is one entry here, its types in plugin-api.ts, and where it is called. */
const SEAMS: Record<string, (raw: Raw) => Place> = { "file.view": fileView, "file.read": fileRead, "link.read": linkRead, export: exports };

function attaches(raw: unknown): Place[] {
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
  return { program: name, words: line, ...about, ...(raw.from !== undefined && { from: fromPyPI(raw.from) }) };
}
/** Only the name of a package: no address, no version and no option, so the user sees all of what will be installed. */
function fromPyPI(raw: unknown): FromPyPI {
  const wrong = new UserError("This plugin names a package for its program that cannot be used.");
  if (!isObject(raw) || typeof raw.package !== "string" || raw.package.length > 80 || !/^[a-z0-9]+([._-][a-z0-9]+)*(\[[a-z0-9]+([,_-][a-z0-9]+)*\])?$/i.test(raw.package)) throw wrong;
  if (typeof raw.megabytes !== "number" || !Number.isInteger(raw.megabytes) || raw.megabytes < 1 || raw.megabytes > 2000) throw wrong;
  return { package: raw.package, megabytes: raw.megabytes };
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

/** Before there was provider.toml, a manifest itself could name chat models. One that is installed goes on working. */
function fromServe({ wants, name }: Raw, { at, start, models }: Raw): Provides {
  const want = isObject(wants) && isObject(wants[String(start)]) ? (wants[String(start)] as Raw) : {};
  const all = Array.isArray(models) ? models.filter(isObject).map(({ small, ...model }) => ({ ...model, does: small ? "summaries" : "chat" })) : [];
  return { to: "provider", file: "plugin.json", was: String(start), provider: checkProvider({ name, server: [{ url: at, start: [want.program, ...(Array.isArray(want.words) ? want.words : [])], model: all }] }) };
}
/** One that gives models does nothing else, and asks for nothing by itself. */
function provides(raw: Raw, installed: boolean, read: (name: string) => string | undefined): Provides | undefined {
  const all = Array.isArray(raw.attaches) ? raw.attaches.filter(isObject) : [];
  const [old, one] = ["models.serve", "provider"].map((to) => all.find((at) => at.to === to));
  if (!old && !one) return undefined;
  if (all.length > 1) throw new UserError("A plugin that gives models can do nothing else.");
  if (old && !installed) throw new UserError("This plugin is made for an older Wanderful. Its models belong in a provider.toml.");
  if (old) return fromServe(raw, old);
  if (raw.wants !== undefined) throw new UserError("What a provider needs is asked from its provider.toml, so it has no “wants”.");
  const file = pathIn(one!.file, ".toml");
  const text = read(file);
  if (text === undefined) throw new UserError(`${file} is not there.`);
  const provider = readProvider(text);
  const paths = provider.servers.find(({ start }) => start?.[0]!.includes("/"));
  if (paths) throw new UserError("“start” begins with the name of a program, not with where it is.");
  return { to: "provider", file, provider };
}
/** The name of what the user is asked for one model. The address and all words are in it, so with others the question is a new one. */
export const startName = ({ url, start = [] }: ProviderServer, model: ProviderModel) => JSON.stringify([url, ...lineFor(start, model)]);
/** Each line that starts a server is one question. A model for summaries has none: the server of another one has it too. */
const linesOf = ({ servers }: Provider): Record<string, Want> => Object.fromEntries(servers.flatMap((server) => (server.start ? server.models.filter(({ does }) => does !== "summaries").map((model) => {
  const [program, ...words] = lineFor(server.start!, model) as [string, ...string[]];
  return [startName(server, model), { program, words, why: `Start ${model.name} at ${new URL(server.url).host} when ${model.does === "sound" ? "you want sound as text" : "you ask it something"}`, learns: "what the program itself asks for, such as a model that is missing" }];
}) : [])));

/** `installed`: it is here already, so it may be of an older form. `read`: gives another file of its folder. */
export function readManifest(text: string, installed = false, read: (name: string) => string | undefined = () => undefined): Checked {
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
  const about = { api: 2 as const, id: from.id, name: words(from.name, "name", 60), version: words(from.version, "version", 30), description: words(from.description, "description") };
  const given = provides(from, installed, read);
  if (given) return { ...about, attaches: [given], wants: linesOf(given.provider) };
  const made: Checked = { ...about, attaches: attaches(from.attaches), wants: wants(from.wants) };
  if (Object.values(made.wants).some((want) => "program" in want || want.gives) && !seam(made, "link.read")) throw new UserError("Only a plugin that reads links can ask for a program or for sound.");
  if (Object.keys(made.wants).length && made.attaches.every(({ to }) => to === "export" || to === "file.read")) throw new UserError("A plugin that only exports or reads files asks for nothing.");
  if (readsAny(made) && !Object.values(made.wants).some(({ gives }) => gives === "page-data")) throw new UserError("Only a plugin that asks for what a page says about itself can read links to any site.");
  if (typesOf(made).some(({ uses }) => uses.some((name) => !Object.hasOwn(made.wants, name)))) throw new UserError("A type of link of this plugin uses something that the plugin does not ask for.");
  return made;
}

export const seam = <To extends Place["to"]>({ attaches }: Checked, to: To) => attaches.find((one): one is Extract<Place, { to: To }> => one.to === to);
/** The kinds of links that can be switched on and off by themselves. */
export const typesOf = (manifest: Checked): LinkType[] => seam(manifest, "link.read")?.types ?? [];
/** Whether it also reads links that no plugin names the site of. */
export const readsAny = (manifest: Checked): boolean => seam(manifest, "link.read")?.for.includes("*") === true;
const sitesOf = (sites: string[]) => { const named = sites.filter((one) => one !== "*").join(", "); return !sites.includes("*") ? named : named ? `${named}, and any other web page` : "any web page"; };
/** The files that a plugin is made of, besides plugin.json and its README. */
export const filesOf = ({ attaches }: Checked): string[] => [...new Set(attaches.flatMap((one) => (one.to === "provider" ? (one.was ? [] : [one.file]) : [one.run, ...("style" in one && one.style ? [one.style] : [])])))];
/** Where it attaches, in plain words. */
export const doesOf = ({ attaches }: Checked): string[] => attaches.flatMap((one) => (one.to === "file.view"
  ? [...(one.for.length ? [`Opens every box whose name ends in ${one.for.join(", ")}`] : []), ...(one.notes ? [`Shows and changes notes that have ${marksOf(one.notes)} at the top`] : []), ...(one.small ? ["Can be changed right on the canvas, without opening it"] : []), ...(one.readOnly ? [`Only reads ${one.readOnly.join(", ")}, and never changes these files. Gets them up to ${MAX_READ_ONLY / 1e6} MB`] : [])]
  : one.to === "file.read" ? [`Gives you and agents the text of files whose name ends in ${one.for.join(", ")}`]
  : one.to === "link.read" ? [`Reads links to ${sitesOf(one.for)}`]
  : one.to === "export" ? [`Exports canvases and boxes as ${one.formats.map(({ name, end, png }) => `${name} (${png ? ".png" : end})`).join(", ")}`, ...(one.formats.some(({ updates }) => updates) ? [`Can write to the project folder automatically: ${one.formats.filter(({ updates }) => updates).map(({ name }) => name).join(", ")}`] : [])] : [`Gives models: ${one.provider.servers.flatMap(({ models }) => models.map(({ name }) => name)).join(", ")}`]));
