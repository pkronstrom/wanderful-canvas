import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { UserError } from "./errors.ts";
import { type CheckedCard, readCard } from "./cards.ts";
import { hostOf, previewsBy, usedOf } from "./plugin-state.ts";
import { imageType } from "./items.ts";
import { limited } from "./parse.ts";
import type { Drawn } from "./drawn.ts";
import { changesOf, type Checked, checkAddress, doesOf, filesOf, PLUGIN_ID as ID, readManifest, readsAny, seam, startName, typesOf } from "./manifest.ts";
import type { Answer, Board, Format, Want, WebAnswer } from "./plugin-api.ts";
import { canInstall, installOwn, ownProgram, removeOwn } from "./own-programs.ts";
import { fillWords, findProgram, runForSound, runProgram } from "./programs.ts";
import type { LinkFound, PageOf, Reader } from "./readable.ts";
import { runExport, runFile, runSealed } from "./sealed.ts";
import { soundFromWeb } from "./services/fetch.ts";
import type { Place, Source } from "./services/jobs.ts";
import type { Served } from "./services/model-servers.ts";
import { lineFor, listenersOf, wordOf } from "./services/provider.ts";
import type { FolderSound } from "./services/services.ts";
import { fileName } from "./canvas/names.ts";
import { isMarked, type PluginInfo, type PluginOffer, type PluginShelf, type PluginWant, type SoundOffer, endsIn, type PluginHelp, siteOf, viewOf } from "./shared.ts";
import { type ContentOf, madeBy, type TextFile, zippedBy } from "./made.ts";
import { videoOf } from "./video.ts";
import { appDir, privateDir } from "./store/paths.ts";

/**
 * What the user chose. On is the yes to all that the manifest asks for. `types`: only those that were switched, because all others are on.
 * `keeps`: the formats of an export that stay up to date in the folder.
 * Kept outside the plugin, which can be replaced. `agents`: pages of links from agents load by themselves, which the user chooses by itself. `from`: its folder, unless that is the shelf.
 */
type Choice = { enabled: boolean; from?: string; wants: Record<string, { address?: string; key?: string; agents?: boolean }>; types?: Record<string, boolean>; keeps?: string[] };

const MAX_CODE = 3_000_000;
const MAX_ANSWER = 3_000_000;
const MAX_KEPT = 300;
/** Bigger answers are not remembered. */
const MAX_KEEP = 200_000;

/** A file of a plugin. Neither it nor a folder on the way to it may be a link to somewhere else. */
function readPart(dir: string, name: string): string | undefined {
  let file: number;
  try {
    for (let at = dirname(name); at !== "."; at = dirname(at)) if (!lstatSync(join(dir, at)).isDirectory()) return undefined;
    file = openSync(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.size > MAX_CODE) throw new UserError(`${name} of this plugin is too big, or no file.`);
    return readFileSync(file, "utf8");
  } finally {
    closeSync(file);
  }
}
/** A plugin in a folder: its manifest and the words of all its files, which is all that is ever copied. */
type Package = { manifest: Checked; files: Record<string, string> };
function readPackage(dir: string, installed = false): Package {
  const text = readPart(dir, "plugin.json");
  if (text === undefined) throw new UserError("There is no plugin.json in this folder.");
  const manifest = readManifest(text, installed, (name) => readPart(dir, name));
  const files: Record<string, string> = { "plugin.json": text };
  for (const name of filesOf(manifest)) {
    const words = readPart(dir, name);
    // The first form may leave out its style.
    if (words === undefined && !(installed && name.endsWith(".css"))) throw new UserError(`${name} is not there. The plugin may have to be built first.`);
    files[name] = words ?? "";
  }
  const readme = readPart(dir, "README.md");
  return { manifest, files: readme === undefined ? files : { ...files, "README.md": readme } };
}
/** A format, and what makes its files. */
export type Exporting = { format: Format; make(board: Board, contentOf?: ContentOf): Promise<TextFile[]> };
/** Gives the text of a file, or nothing when the plugin knows none. */
export type FileTextOf = (bytes: Uint8Array) => Promise<string | undefined>;
/** `id`: of the plugin and the format. */
export type Keeping = Exporting & { id: string; version: string; /** The user wants it. Otherwise its files go away. */ on: boolean };
/** The folder that comes with Wanderful. Beside the program when it is one file. */
const ownShelf = () => join(import.meta.dir.startsWith("/$bunfs") ? dirname(process.execPath) : join(import.meta.dir, ".."), "plugins");
const idsIn = (dir: string) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((one) => ID.test(one.name) && one.isDirectory()).map(({ name }) => name).sort() : []);
const whyOf = (error: unknown) => {
  if (error instanceof UserError) return error.message;
  throw error;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const onlyReads = (manifest: Checked) => seam(manifest, "file.view")?.readOnly ?? [];
const isTypeOn = (choice: Choice | undefined, id: string) => choice?.types?.[id] !== false;
/** Whether something is asked for by a type of link that is on. What no type names belongs to the whole plugin. */
const isUsed = (manifest: Checked, choice: Choice | undefined, name: string) => {
  const using = typesOf(manifest).filter(({ uses }) => uses.includes(name));
  return !using.length || using.some(({ id }) => isTypeOn(choice, id));
};
/** The address of a page that a plugin may read. A public page needs no port and no name to sign in with, and a program should not be led to something else with them. */
const pageAt = (address: string): URL | undefined => {
  const url = URL.parse(address);
  return url && /^https?:$/.test(url.protocol) && !url.port && !url.username && !url.password ? url : undefined;
};

export type Load = (url: string, stop: AbortSignal) => Promise<Response>;
const load: Load = (url, signal) => fetch(url, { signal, redirect: "error", headers: { "user-agent": "Wanderful", accept: "application/json, image/*" } });

/** Plugins that the user installed. They are copied, and reach only what their manifest names, through `ask`, while they are on. */
export class Plugins {
  static load = load;
  /** The folder that plugins can be installed from. Tests put their own here. */
  static shelf = ownShelf();
  private dir = join(appDir(), "plugins");
  private file = join(appDir(), "plugins.json");
  /** The kinds of boxes for which no plugin is offered any more. */
  private nos = join(appDir(), "plugins-not-for.json");
  private kept = new Map<string, WebAnswer>();
  /** For all copies of this class, so the pause that a provider asks for is kept. */
  private static queues = new Map<string, { last: Promise<void>; waiting: number }>();

  private choices(): Record<string, Choice> {
    try {
      // Without anything that JavaScript itself has in an object, so nothing is found that the user did not choose.
      return JSON.parse(readFileSync(this.file, "utf8"), (_, value) => (value && typeof value === "object" && !Array.isArray(value) ? Object.assign(Object.create(null), value) : value));
    } catch {
      return Object.create(null);
    }
  }
  private keep(id: string, choice: Choice | undefined): void {
    const all = this.choices();
    if (choice) all[id] = choice;
    else delete all[id];
    writeFileSync(`${this.file}.new`, JSON.stringify(all, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }
  private manifest(id: string): Checked {
    const text = ID.test(id) ? readPart(join(this.dir, id), "plugin.json") : undefined;
    if (text === undefined) throw new UserError("This plugin is not installed.");
    const manifest = readManifest(text, true, (name) => readPart(join(this.dir, id), name));
    if (manifest.id !== id) throw new UserError("Its folder has another name than its id.");
    return manifest;
  }

  private info(id: string, choice: Choice | undefined): PluginInfo {
    const manifest = this.manifest(id);
    return this.describe(manifest, choice, readPart(join(this.dir, id), "README.md"));
  }
  /** Also of one that is not installed, with the choices that it would get. */
  private describe(manifest: Checked, choice: Choice | undefined, readme = ""): PluginInfo {
    const { id, name, version, description } = manifest;
    const view = seam(manifest, "file.view");
    return {
      id, name, version, description, enabled: choice?.enabled === true, opens: view?.for ?? [], reads: seam(manifest, "file.read")?.for ?? [], readOnly: onlyReads(manifest), sites: (seam(manifest, "link.read")?.for ?? []).filter((site) => site !== "*"), ...(view?.notes && { notes: view.notes }), ...(view?.small && { small: view.small }), create: view?.new, serves: !!seam(manifest, "provider"), does: doesOf(manifest),
      readme: readme.slice(0, 20_000),
      types: typesOf(manifest).map((one) => ({ ...one, on: isTypeOn(choice, one.id) })),
      wants: this.wants(manifest, choice),
      exports: (seam(manifest, "export")?.formats ?? []).map(({ id, name, print, png, updates }) => ({ id, name, ...(print && { print }), ...(png && { png }), ...(updates && { kept: choice?.keeps?.includes(id) === true }) })),
    };
  }
  private wants(manifest: Checked, choice: Choice | undefined): PluginWant[] {
    const { wants } = manifest;
    return Object.entries(wants).map(([name, want]) => {
      const mine = choice?.wants[name];
      const about = { name, why: want.why, needsKey: false, hasKey: false, ...(want.gives === "sound" && { sound: true as const }) };
      if ("program" in want) {
        // One that the user has anyway comes first.
        const theirs = findProgram(want.program);
        const own = theirs ? undefined : ownProgram(want.program);
        const found = theirs ?? own?.at;
        return { ...about, on: !!found, program: { name: want.program, found, ...(own && { own: own.version }), ...(want.from && canInstall() && { from: want.from }) } };
      }
      if (want.gives === "page-data") return { ...about, on: true, page: { ...(!readsAny(manifest) && { sites: seam(manifest, "link.read")!.for }), agents: mine?.agents === true } };
      if (want.web === "any") return { ...about, on: true };
      const at = mine?.address ?? (want.web === true ? undefined : want.web);
      return { ...about, address: at, ...((want.web === true || mine?.address) && { yours: true as const }), needsKey: !!at?.includes("{key}"), hasKey: !!mine?.key, on: !!at };
    });
  }
  /** Those that work, in the order in which they are asked. */
  list(): PluginInfo[] {
    const choices = this.choices();
    return idsIn(this.dir).flatMap((id) => {
      try {
        return [this.info(id, choices[id])];
      } catch (error) {
        return whyOf(error), [];
      }
    });
  }

  /** A format of a plugin that is on, and what makes its files. */
  exporter(id: string, format: string): Exporting & { /** For a format that is one archive. */ zip(board: Board, contentOf: ContentOf): Promise<{ name: string; bytes: Uint8Array }> } {
    const manifest = this.manifest(id);
    const place = this.choices()[id]?.enabled === true ? seam(manifest, "export") : undefined;
    const wanted = place?.formats.find((one) => one.id === format);
    if (!place || !wanted) throw new UserError("The plugin that makes this format is not on. See Settings, Plugins.");
    const run = async <T>(board: Board, read: (made: unknown) => Promise<T>): Promise<T> => {
      const code = readPart(join(this.dir, id), place.run);
      if (!code) throw new UserError("Its script is not there any more.");
      try {
        return await read(await runExport({ code, format, board }));
      } catch (error) {
        throw new UserError(`${manifest.name} could not export this. ${whyOf(error)}`);
      }
    };
    const none: ContentOf = async () => { throw new UserError("Files of boxes come only in a download."); };
    return {
      format: wanted,
      make: (board, contentOf = none) => run(board, (made) => madeBy(made, wanted, board, contentOf)),
      zip: (board, contentOf) => run(board, async (made) => ({ name: fileName(board.part && board.boxes.length === 1 ? board.boxes[0]!.title : board.name, ".zip"), bytes: await zippedBy(made, board, contentOf) })),
    };
  }

  /** Who gives the text of a file with this name: the first plugin that is on and reads such files. */
  fileReader(name: string): FileTextOf | undefined {
    const one = this.list().find(({ enabled, reads }) => enabled && endsIn(reads, name));
    return one && (async (bytes) => {
      const code = readPart(join(this.dir, one.id), seam(this.manifest(one.id), "file.read")!.run);
      if (!code) throw new UserError("Its script is not there any more.");
      try {
        const text = await runFile({ code, name, bytes: Buffer.from(bytes).toString("base64") });
        return text === undefined ? undefined : limited({ title: "", text }).text;
      } catch (error) {
        throw new UserError(`${one.name} could not read this file. ${whyOf(error)}`);
      }
    });
  }

  /** The formats that plugins which are on can keep up to date, also those that the user does not want. */
  keeping(): Keeping[] {
    return this.list().flatMap(({ id, version, enabled, exports }) => (enabled ? exports.filter(({ kept }) => kept !== undefined).map((one) => ({ id: `${id} ${one.id}`, version, on: one.kept!, ...this.exporter(id, one.id) })) : []));
  }

  /** What agents hear of: files that they can make, and that plugins which are on draw. */
  drawn(): Drawn[] {
    const choices = this.choices();
    return idsIn(this.dir).filter((id) => choices[id]?.enabled === true).flatMap((id) => {
      try {
        const manifest = this.manifest(id);
        const view = seam(manifest, "file.view");
        const makes = view ? changesOf(view) : [];
        if (!view || (!makes.length && !view.notes)) return [];
        return [{ name: manifest.name, opens: view.for, readOnly: view.readOnly ?? [], makes, ...(view.notes && { notes: view.notes }), ...(view.agents && { says: view.agents }) }];
      } catch (error) {
        return whyOf(error), [];
      }
    });
  }

  /** The models for chats and summaries of folders that are on, and whose program is there. Asked again before each start, because they can be switched off. */
  served(): Served[] {
    return this.list().filter(({ enabled, serves }) => enabled && serves).flatMap(({ id: plugin, wants }) => seam(this.manifest(plugin), "provider")!.provider.servers.flatMap((server) => {
      const all = server.models.filter(({ does }) => does !== "sound").map((model): Served => {
        const found = wants.find(({ name, on }) => on && name === startName(server, model))?.program?.found;
        return { key: `${plugin}/${wordOf(model)}`, plugin, id: model.id, name: model.name, context: model.context!, thinks: model.thinks === true, small: model.does === "summaries", address: server.url, line: found ? [found, ...lineFor(server.start!, model).slice(1)] : [] };
      });
      const may = all.filter(({ line }) => line.length);
      return may.length ? [...may, ...all.filter(({ small }) => small)] : [];
    }));
  }
  /** Their models that turn sound into text, also those that cannot be used yet. */
  sounds(): FolderSound[] {
    return this.list().filter(({ serves }) => serves).flatMap(({ id: plugin, name, enabled, wants }) => {
      const { provider } = seam(this.manifest(plugin), "provider")!;
      return listenersOf(provider).map(([word, listener]): FolderSound => ({
        id: `plugin:${plugin}/${word}`, plugin, listener: { ...listener, name },
        allowed: enabled && (!listener.start || wants.some(({ on, name }) => on && name === JSON.stringify([listener.url, ...listener.start!]))),
      }));
    });
  }

  /** What there is to install or to update, and what is broken, with the reason. */
  shelf(): PluginShelf {
    const broken: PluginShelf["broken"] = [];
    const here = new Map<string, Package | undefined>();
    for (const id of idsIn(this.dir)) {
      here.set(id, undefined);
      try {
        this.manifest(id);
        here.set(id, readPackage(join(this.dir, id), true));
      } catch (error) {
        broken.push({ id, why: whyOf(error), installed: true });
      }
    }
    const offers = idsIn(Plugins.shelf).flatMap((id): PluginOffer[] => {
      try {
        const next = readPackage(join(Plugins.shelf, id));
        if (next.manifest.id !== id) throw new UserError("Its folder has another name than its id.");
        const now = here.get(id);
        if (now && same(now.files, next.files)) return [];
        return [{ ...this.describe(next.manifest, this.carried(next.manifest), next.files["README.md"]), installed: here.has(id) }];
      } catch (error) {
        broken.push({ id, why: whyOf(error), installed: false });
        return [];
      }
    });
    return { folder: Plugins.shelf, offers, broken };
  }
  /** What could help with boxes that nothing takes. Only from the manifests: nothing of these plugins runs, and none is checked any further before the user wants it. */
  help(): PluginHelp {
    const here = this.list();
    const installed = new Set(idsIn(this.dir));
    const fresh = idsIn(Plugins.shelf).filter((id) => !installed.has(id)).flatMap((id): PluginInfo[] => {
      try {
        const dir = join(Plugins.shelf, id);
        const manifest = readManifest(readPart(dir, "plugin.json") ?? "", false, (name) => readPart(dir, name));
        return manifest.id === id ? [this.describe(manifest, undefined)] : [];
      } catch (error) {
        return whyOf(error), [];
      }
    });
    const offer = (installed: boolean) => ({ id, name, opens, reads, sites, wants }: PluginInfo) => ({ id, name, opens, reads, sites, wants, installed });
    return { offers: [...here.filter(({ enabled }) => !enabled).map(offer(true)), ...fresh.map(offer(false))].filter(({ opens, reads, sites }) => opens.length + reads.length + sites.length), never: this.never() };
  }
  private never(): string[] {
    try {
      const all: unknown = JSON.parse(readFileSync(this.nos, "utf8"));
      return Array.isArray(all) ? all.filter((one) => typeof one === "string") : [];
    } catch {
      return [];
    }
  }
  /** The user does not want to hear of plugins for this kind of box. */
  notFor(kind: string): PluginHelp {
    writeFileSync(`${this.nos}.new`, JSON.stringify([...new Set([...this.never(), kind.slice(0, 200)])].slice(-500)), { mode: 0o600 });
    renameSync(`${this.nos}.new`, this.nos);
    return this.help();
  }
  /** Installs one from the shelf and switches it on, or puts it in the place of an older one, which stays on or off. */
  install(id: string): PluginInfo {
    if (!idsIn(Plugins.shelf).includes(id)) throw new UserError("This plugin is not in the folder any more.");
    return this.add(join(Plugins.shelf, id), id);
  }
  /** What stays of the user's choices when this plugin comes in the place of the one that is there. From another folder it is another plugin, whatever it calls itself. */
  private carried(manifest: Checked, from?: string): Choice {
    const old = this.choices()[manifest.id];
    if (!old || old.from !== from) return { from, enabled: false, wants: {} };
    let before: Checked | undefined;
    try {
      before = this.manifest(manifest.id);
    } catch (error) {
      whyOf(error);
    }
    return {
      from,
      enabled: old.enabled === true,
      wants: Object.fromEntries(Object.entries(old.wants).filter(([name]) => manifest.wants[name]).map(([name, { address, key, agents }]) => {
        const hostIn = (one?: Checked) => { const want = one?.wants[name]; return hostOf(address ?? (want && "web" in want && typeof want.web === "string" ? want.web : undefined)); };
        // A key is for the provider it was given for.
        return [name, { address, agents, key: hostIn(before) === hostIn(manifest) ? key : undefined }];
      })),
      types: Object.fromEntries(Object.entries(old.types ?? {}).filter(([type]) => typesOf(manifest).some(({ id }) => id === type))),
      keeps: old.keeps,
    };
  }

  /** Copies a plugin from a folder. A newer version stays on or off. A new one from outside the shelf starts off. `wanted`: it is from the shelf. */
  add(folder: string, wanted?: string): PluginInfo {
    const { manifest, files } = readPackage(folder);
    const { id } = manifest;
    if (wanted !== undefined && id !== wanted) throw new UserError("Its folder has another name than its id.");
    const choice = this.carried(manifest, wanted === undefined ? realpathSync(folder) : undefined);
    if (wanted !== undefined && !idsIn(this.dir).includes(id)) choice.enabled = true;
    const to = join(privateDir(this.dir), id);
    const fresh = join(this.dir, `.${id}.new`);
    rmSync(fresh, { recursive: true, force: true });
    for (const [name, words] of Object.entries(files)) {
      mkdirSync(dirname(join(fresh, name)), { recursive: true, mode: 0o700 });
      writeFileSync(join(fresh, name), words, { mode: 0o600 });
    }
    // Off while its files are replaced, so a plugin from elsewhere never runs with the yes that another one got.
    this.keep(id, { ...choice, enabled: false });
    rmSync(to, { recursive: true, force: true });
    renameSync(fresh, to);
    this.keep(id, choice);
    return this.info(id, this.choices()[id]);
  }

  /** Also one that is broken. What it made stays on the canvases. */
  remove(id: string): void {
    if (!idsIn(this.dir).includes(id)) throw new UserError("This plugin is not installed.");
    const had = this.list().find((one) => one.id === id)?.wants.flatMap(({ program }) => program?.name ?? []) ?? [];
    rmSync(join(this.dir, id), { recursive: true, force: true });
    this.keep(id, undefined);
    const used = new Set(this.list().flatMap(({ wants }) => wants.flatMap(({ program }) => program?.name ?? [])));
    for (const program of had) if (!used.has(program)) removeOwn(program);
  }
  /** Installs a program that the manifest names, or gets a newer one. Only the user asks for this, in Settings. */
  async getProgram(id: string, name: string): Promise<void> {
    const from = Object.values(this.manifest(id).wants).flatMap((want) => ("program" in want && want.program === name && want.from) || [])[0];
    if (!from) throw new UserError("This plugin does not say where that program comes from.");
    await installOwn(name, from);
  }
  dropProgram(id: string, name: string): void {
    if (!Object.values(this.manifest(id).wants).some((want) => "program" in want && want.program === name)) throw new UserError("This plugin has no such program.");
    removeOwn(name);
  }

  /** One choice. Switching on allows all that the manifest asks for. `key`: an empty one takes it away, none leaves it. */
  choose(id: string, wanted: { enabled?: boolean; want?: { name: string; address?: string; key?: string; agents?: boolean }; type?: { id: string; on: boolean }; keep?: { id: string; on: boolean } }): void {
    const manifest = this.manifest(id);
    const choice = this.choices()[id] ?? { enabled: false, wants: {} };
    if (wanted.enabled !== undefined) choice.enabled = wanted.enabled;
    if (wanted.type) {
      const { id: type, on } = wanted.type;
      if (!typesOf(manifest).some((one) => one.id === type)) throw new UserError("This plugin does not have this type of link.");
      choice.types = { ...choice.types, [type]: on };
    }
    if (wanted.keep) {
      const { id: format, on } = wanted.keep;
      if (!seam(manifest, "export")?.formats.some((one) => one.id === format && one.updates)) throw new UserError("This plugin cannot keep that up to date.");
      choice.keeps = [...(choice.keeps ?? []).filter((one) => one !== format), ...(on ? [format] : [])];
    }
    if (wanted.want) {
      const { name, address, key, agents } = wanted.want;
      const known = Object.hasOwn(manifest.wants, name) ? manifest.wants[name]! : undefined;
      if (!known) throw new UserError("This plugin does not ask for that.");
      const mine = choice.wants[name] ?? {};
      if (!("program" in known) && known.gives === "page-data") {
        if (agents && !readsAny(manifest)) throw new UserError("This plugin makes no previews of other pages.");
        if (agents !== undefined) mine.agents = agents;
      } else if (!("program" in known) && known.web !== "any") {
        const own = known.web === true ? undefined : known.web;
        if (address !== undefined) {
          const next = !address.trim() || address.trim() === own ? undefined : checkAddress(address.trim(), true);
          // A key is for the provider it was given for.
          if (hostOf(next ?? own) !== hostOf(mine.address ?? own)) mine.key = undefined;
          mine.address = next;
        }
        if (key !== undefined) mine.key = key.trim() || undefined;
      }
      choice.wants[name] = mine;
    }
    this.keep(id, choice);
  }

  /**
   * Refuses a change of a file that this plugin only reads or does not show, or while it is off. The page refuses it already. This is for a page that is still open
   * from before, and for mistakes there.
   */
  checkChange(id: string, name: string): void {
    const manifest = this.manifest(id);
    const view = this.choices()[id]?.enabled === true && viewOf({ opens: seam(manifest, "file.view")?.for ?? [], readOnly: onlyReads(manifest) }, name);
    if (!view) throw new UserError(`${manifest.name} is off or does not show this kind of file, so nothing was saved.`);
    if (view.readOnly) throw new UserError(`${manifest.name} only reads this kind of file, so nothing was saved.`);
  }

  /** The same for a note: it changes only those with its mark, and only while it is on. */
  checkNote(id: string, words: string): void {
    const manifest = this.manifest(id);
    const notes = this.choices()[id]?.enabled === true && seam(manifest, "file.view")?.notes;
    if (!notes || !isMarked(notes, words)) throw new UserError(`${manifest.name} does not show this note any more, so nothing was saved.`);
  }

  /** The page that goes into the sealed frame. */
  page(id: string): string {
    if (!this.list().find((one) => one.id === id)?.enabled) throw new UserError("This plugin is switched off.");
    const view = seam(this.manifest(id), "file.view");
    if (!view) throw new UserError("This plugin shows no files.");
    const [script, style] = [readPart(join(this.dir, id), view.run) ?? "", (view.style && readPart(join(this.dir, id), view.style)) ?? ""];
    // Neither may end its own element early.
    return `<!doctype html><meta charset="utf-8"><style>${style.replace(/<\/style/gi, "<\\/style")}</style><body><script>${script.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--")}</script>`;
  }

  /**
   * Who reads this link: the first plugin that is on and attaches to its site. One that asks for something, and can do nothing of it,
   * is left out, so that the link is read as if it were not there. So is one whose types are all off.
   */
  reader(address: string): (Reader & { id: string }) | undefined {
    const url = pageAt(address);
    if (!url) return undefined;
    const one = this.list().find((one) => {
      const types = one.types.filter(({ on }) => on);
      if (!one.enabled || !siteOf(seam(this.manifest(one.id), "link.read")?.for ?? [], url.hostname) || (one.types.length && !types.length)) return false;
      return !one.wants.length || types.some(({ uses }) => !uses.length)  || usedOf(one).some(({ on }) => on);
    });
    return one && this.readerOf(one, url);
  }
  /** Who makes a preview of any other page, when nobody who knows its site gave something. A video is shown as one. */
  previewer(address: string): Reader | undefined {
    const [url, one] = [pageAt(address), this.list().find(previewsBy)];
    return url && one && !videoOf(address) && this.reader(address)?.id !== one.id ? this.readerOf(one, url, true) : undefined;
  }
  /** What is known before a link is read. `quiet`: only for a preview. `agents`: also when an agent added it, because the user chose that for the one plugin that reads it. */
  previewed(address: string): { quiet: boolean; agents: boolean } | undefined {
    const one = this.list().find(previewsBy);
    if (!one || !pageAt(address) || videoOf(address)) return undefined;
    const named = this.reader(address);
    // A program would get this address too, and that is more than what the user chose.
    const own = named?.id === one.id && !one.wants.some(({ on, program }) => on && program);
    return { quiet: !named, agents: previewsBy(one)!.page!.agents && (!named || own) };
  }
  /** `any`: the plugin does not name this site. Then it may only look at the page, and cannot tell its services about the link. */
  private readerOf(one: PluginInfo, url: URL, any = false): Reader & { id: string } {
    const { id, name, types } = one;
    const may = usedOf(one).filter(({ on, page }) => on && (!any || page)).map(({ name }) => name);
    return { id, name, read: async (page) => {
      const code = readPart(join(this.dir, id), seam(this.manifest(id), "link.read")!.run);
      if (!code) throw new UserError("Its script is not there any more.");
      const said = await runSealed({ code, address: url.href, may, types: types.filter(({ on }) => on).map(({ id }) => id) }, async (what, values, over) => {
        if (any && !may.includes(what)) throw new UserError("Here the plugin may only ask for what the page says about itself.");
        return this.answer(id, what, values, url.href, over, page);
      });
      if (!said) return undefined;
      const [card, sound] = [readCard(said.card), this.offered(id, said.sound)];
      return { title: said.title, text: said.text, ...(card && { card: await this.withPicture(id, card, any ? may : undefined, page) }), ...(sound && { sound }) };
    } };
  }
  /** The sound that a script offers, if it is something that the plugin may ask the user for. */
  private offered(id: string, raw: unknown): SoundOffer | undefined {
    if (typeof raw !== "object" || raw === null) return undefined;
    const { want: name, values = {}, length } = raw as Record<string, unknown>;
    const { wants } = this.manifest(id);
    const want = typeof name === "string" && Object.hasOwn(wants, name) ? wants[name]! : undefined;
    if (want?.gives !== "sound" || typeof values !== "object" || values === null) return undefined;
    const all = Object.entries(values);
    if (all.length > 10 || !all.every(([gap, value]) => /^\w{1,40}$/.test(gap) && typeof value === "string" && value.length <= 2000)) return undefined;
    const known = typeof length === "number" && length > 0 && length < 1e6;
    const offer = { plugin: id, want: name as string, values: Object.fromEntries(all) as Record<string, string>, ...(known && { length: Math.round(length) }) };
    if ("program" in want) return offer;
    const url = URL.parse(offer.values.address ?? "");
    return url && /^https?:$/.test(url.protocol) ? { ...offer, host: url.hostname } : undefined;
  }
  /** Whether a plugin that is on can get this sound. Gives how. */
  sound({ plugin: id, want: name, address }: Extract<Source, { kind: "link" }>): { program?: { at: string; words: string[] } } {
    const one = this.list().find((one) => one.id === id);
    if (!one?.enabled) throw new UserError("The plugin that can get this sound is not on. See Settings, Plugins.");
    const { wants } = this.manifest(id);
    const want = Object.hasOwn(wants, name) ? wants[name]! : undefined;
    const url = URL.parse(address);
    if (want?.gives !== "sound" || !url || url.port || url.username || url.password || !siteOf(seam(this.manifest(id), "link.read")?.for ?? [], url.hostname)) throw new UserError(`${one.name} cannot get this sound. Read the link again.`);
    const mine = one.wants.find((one) => one.name === name)!;
    if (mine.program && !mine.program.found) throw new UserError(`${mine.program.name} is not installed on this computer. ${one.name} needs it to get the sound.`);
    if (!isUsed(this.manifest(id), this.choices()[id], name)) throw new UserError("This type of link is switched off. See Settings, Plugins.");
    return "program" in want ? { program: { at: mine.program!.found!, words: want.words } } : {};
  }
  /** Gets the sound into a folder, for the user who asked for its text. */
  async getSound(from: Extract<Source, { kind: "link" }>, dir: string, over: AbortSignal, tell: Parameters<Place["fetch"]>[4]): Promise<string> {
    const { program } = this.sound(from);
    if (!program) return soundFromWeb(from.values.address!, dir, over, tell);
    const words = fillWords(program.words, from.values, from.address);
    tell(new URL(from.address).hostname);
    return runForSound(program.at, words, dir, over);
  }
  /** Gets the picture of a card like anything else that the plugin asks for. Without it, the card is only plainer. */
  private async withPicture(id: string, { picture, ...card }: CheckedCard, only?: string[], page?: PageOf): Promise<NonNullable<LinkFound["card"]>> {
    if (picture && only && !only.includes(picture.want)) return card;
    if (picture && page && this.isPage(id, picture.want)) {
      this.checkPage(id, picture.want);
      const bytes = await page.picture(picture.values?.address ?? "").catch((error) => void whyOf(error));
      return bytes ? { ...card, picture: bytes } : card;
    }
    const got = picture && (await this.ask(id, picture.want, picture.values ?? {}).catch((error) => void whyOf(error)));
    return got && "mime" in got ? { ...card, picture: new Uint8Array(Buffer.from(got.data, "base64")) } : card;
  }
  /** What the script of a link reader asks for: a program, or an address as in `ask`. */
  private async answer(id: string, name: string, values: Record<string, unknown>, address: string, over: AbortSignal, page?: PageOf): Promise<Answer> {
    const { wants } = this.manifest(id);
    const want = Object.hasOwn(wants, name) ? wants[name]! : undefined;
    if (page && this.isPage(id, name)) {
      this.checkPage(id, name);
      return { json: await page.data() };
    }
    if (want?.gives === "sound") throw new UserError("Sound is only offered, and never asked for.");
    if (seam(this.manifest(id), "provider")) throw new UserError("This program is only for the models.");
    if (!want || !("program" in want)) return this.ask(id, name, values);
    const words = fillWords(want.words, values, address);
    const wait = Plugins.programs;
    let done = () => {};
    Plugins.programs = new Promise((go) => (done = go));
    try {
      await wait; // one after the other
      if (over.aborted) throw new UserError("Nobody waits for this any more.");
      // Only now, because the user may have switched it off while it waited.
      const mine = this.list().find((one) => one.id === id && one.enabled)?.wants.find((one) => one.name === name);
      if (!mine?.on || !mine.program?.found || !isUsed(this.manifest(id), this.choices()[id], name) || !same(this.manifest(id).wants[name], want)) throw new UserError("This plugin may not do that. See Settings, Plugins.");
      return await runProgram(mine.program.found, words, over);
    } finally {
      done();
    }
  }
  private isPage(id: string, name: string): boolean {
    const { wants } = this.manifest(id);
    return Object.hasOwn(wants, name) && wants[name]!.gives === "page-data";
  }
  /** Looked at again each time, because the user may have switched it off meanwhile. */
  private checkPage(id: string, name: string): void {
    const one = this.list().find((one) => one.id === id && one.enabled);
    if (!one || !usedOf(one).some((want) => want.on && want.name === name)) throw new UserError("This plugin may not do that. See Settings, Plugins.");
  }
  private static programs: Promise<void> = Promise.resolve();

  /** Gets one thing for a plugin: only from an address in its manifest or from the user, with these values in its gaps. */
  async ask(id: string, name: string, values: Record<string, unknown>): Promise<WebAnswer> {
    const { url, every } = this.allowed(id, name, values);
    const at = `${id} ${url}`;
    const had = this.kept.get(at);
    if (had) return had;
    await this.turn(`${id} ${name}`, every);
    // The user may have switched it off, or changed the service, while it waited.
    if (this.allowed(id, name, values).url !== url) throw new UserError("The service was changed. Try again.");
    const answer = await get(url);
    if ("json" in answer ? JSON.stringify(answer.json).length > MAX_KEEP : answer.data.length > MAX_KEEP) return answer;
    this.kept.set(at, answer);
    if (this.kept.size > MAX_KEPT) this.kept.delete(this.kept.keys().next().value!);
    return answer;
  }

  private allowed(id: string, name: string, values: Record<string, unknown>): { url: string; every: number } {
    const manifest = this.manifest(id);
    const choice = this.choices()[id];
    const want = Object.hasOwn(manifest.wants, name) ? manifest.wants[name]! : undefined;
    const mine = choice?.wants[name];
    if (want && ("program" in want || want.gives)) throw new UserError("This plugin may not do that here.");
    if (want && choice?.enabled && !isUsed(manifest, choice, name)) throw new UserError("This type of link is switched off. See Settings, Plugins.");
    const template = mine?.address ?? (want?.web === true ? undefined : want?.web);
    if (!want || !choice?.enabled) throw new UserError("This plugin may not do that. See Settings, Plugins.");
    if (!template) throw new UserError("This needs the address of a service. See Settings, Plugins.");
    const url = template.replace(/\{(\w+)\}/g, (_, gap: string) => {
      const value = gap === "key" ? (mine?.key ?? "") : Object.hasOwn(values, gap) ? String(values[gap]) : "";
      if (!value) throw new UserError(gap === "key" ? "This service needs a key. See Settings, Plugins." : `“${gap}” is missing.`);
      // Dots alone would climb up the path.
      if (value.length > 2000 || /^\.+$/.test(value)) throw new UserError(`“${gap}” does not work.`);
      return encodeURIComponent(value);
    });
    return { url, every: ("every" in want && want.every) || 0 };
  }

  /** Keeps the pause that a provider asks for. */
  private async turn(who: string, every: number): Promise<void> {
    if (!every) return;
    const queue = Plugins.queues.get(who) ?? { last: Promise.resolve(), waiting: 0 };
    Plugins.queues.set(who, queue);
    if (queue.waiting >= 100) throw new UserError("Too much at once. Try again in a moment.");
    queue.waiting++;
    const mine = queue.last;
    queue.last = mine.then(() => Bun.sleep(every));
    await mine;
    queue.waiting--;
  }
}

async function get(url: string): Promise<WebAnswer> {
  const from = new URL(url).hostname;
  // The address can hold a key, so it is in no message.
  let response: Response;
  try {
    response = await Plugins.load(url, AbortSignal.timeout(15_000));
  } catch {
    throw new UserError(`${from} could not be reached.`);
  }
  if (!response.ok) throw new UserError(`${from} did not answer that (${response.status}).`);
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const part of response.body ?? []) {
      size += part.length;
      if (size > MAX_ANSWER) break;
      parts.push(part);
    }
  } catch {
    throw new UserError(`${from} stopped in the middle.`);
  }
  if (size > MAX_ANSWER) throw new UserError(`${from} sent too much.`);
  const bytes = new Uint8Array(Buffer.concat(parts));
  const mime = imageType(bytes);
  if (mime) return { mime, data: Buffer.from(bytes).toString("base64") };
  try {
    return { json: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    throw new UserError(`${from} sent something that is neither data nor a picture.`);
  }
}
