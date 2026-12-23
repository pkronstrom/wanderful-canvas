import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { UserError } from "./errors.ts";
import { type CheckedCard, readCard } from "./cards.ts";
import { asksOf, hostOf, previewsBy, quoted, usedOf } from "./consent.ts";
import { imageType } from "./items.ts";
import type { Drawn } from "./drawn.ts";
import { changesOf, type Checked, checkAddress, detailsOf, doesOf, filesOf, givesOf, type Place as At, PLUGIN_ID as ID, readManifest, readsAny, seam, startName, typesOf } from "./manifest.ts";
import type { Answer, Want, WebAnswer } from "./plugin-api.ts";
import { fillWords, findProgram, runForSound, runProgram } from "./programs.ts";
import type { LinkFound, PageOf, Reader } from "./readable.ts";
import { runSealed } from "./sealed.ts";
import { soundFromWeb } from "./services/fetch.ts";
import type { Place, Source } from "./services/jobs.ts";
import type { Served } from "./services/model-servers.ts";
import { lineFor, listenersOf, wordOf } from "./services/provider.ts";
import { type FolderSound, wasAllowed } from "./services/services.ts";
import { type PluginAnswer, type PluginInfo, type PluginOffer, type PluginShelf, type PluginWant, type SoundOffer, viewOf } from "./shared.ts";
import { videoOf } from "./video.ts";
import { appDir, privateDir } from "./store/paths.ts";

/** What the user chose. `types`: only those that were switched, because all others are on. Kept outside the plugin, which can be replaced. `at`: the program that was allowed. `agents`: pages of links from agents load by themselves, which the user chose apart from `on`. `from`: the folder it came from, unless that is the one that comes with Wanderful. `agents`: the line for agents that the user agreed to, word for word, or "" after a no. `on`: missing until the user decided. */
type Choice = { agents?: string; enabled: boolean; from?: string; wants: Record<string, { on?: boolean; address?: string; key?: string; at?: string; agents?: boolean }>; types?: Record<string, boolean> };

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
/** The folder that comes with Wanderful. Beside the program when it is one file. */
const ownShelf = () => join(import.meta.dir.startsWith("/$bunfs") ? dirname(process.execPath) : join(import.meta.dir, ".."), "plugins");
const idsIn = (dir: string) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((one) => ID.test(one.name) && one.isDirectory()).map(({ name }) => name).sort() : []);
const whyOf = (error: unknown) => {
  if (error instanceof UserError) return error.message;
  throw error;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/**
 * What it is for decides where it attaches. The names of its files say nothing to the user. What it only reads counts too: to change
 * files is more than to read them, and larger files are more than it was given before.
 */
const onlyReads = (manifest: Checked) => seam(manifest, "file.view")?.readOnly ?? [];
const agentsOf = (manifest: Checked) => seam(manifest, "file.view")?.agents;
/** Each line that starts a model is allowed by itself, so a provider with other models is still the same. */
const forOf = (one: At) => (one.to === "provider" ? [] : one.for);
const placesOf = ({ attaches }: Checked) => attaches.map((one) => ({ to: one.to, for: forOf(one).toSorted(), readOnly: "readOnly" in one ? one.readOnly!.toSorted() : [] })).sort((a, b) => (a.to < b.to ? -1 : 1));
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
const siteIs = (host: string, sites: string[]) => sites.some((site) => host === site || host.endsWith(`.${site}`));

/** What is different in a newer version, besides what the user has to allow. */
function newsOf(before: Checked, next: Checked): string[] {
  const changes = onlyReads(before).filter((one) => seam(next, "file.view")?.for.includes(one) && !onlyReads(next).includes(one));
  return [
    ...(same(placesOf(before), placesOf(next)) ? [] : doesOf(next).filter((one) => !doesOf(before).includes(one)).map((one) => `New: ${one}.`)),
    ...givesOf(next).filter((one) => !givesOf(before).includes(one)).map((one) => `New: ${one}.`),
    ...(changes.length ? [`New: Can change files that end in ${changes.join(", ")}. Until now it only read them.`] : []),
    ...(agentsOf(before) && !agentsOf(next) ? ["No longer tells agents how to make its files."] : []),
    ...typesOf(next).filter(({ id }) => typesOf(before).length && !typesOf(before).some((one) => one.id === id)).map(({ name, shows }) => `New type of link: ${quoted(name)}, ${quoted(shows)}.`),
    ...Object.entries(before.wants).flatMap(([name, want]) => (next.wants[name] || seam(next, "provider") ? [] : [`No longer asks for: ${quoted(want.why)}.`])),
  ];
}
/** Everything that the user sees of what a plugin asks for, with the places of its programs and the addresses that are used. */
const stampOf = (manifest: Checked, wants: PluginWant[]) =>
  createHash("sha256").update(JSON.stringify([manifest, wants.map(({ name, address, program }) => [name, address, program?.found])])).digest("hex");
const CHANGED = "This plugin has changed since you looked, so nothing was allowed. Look at it again.";

export type Load = (url: string, stop: AbortSignal) => Promise<Response>;
const load: Load = (url, signal) => fetch(url, { signal, redirect: "error", headers: { "user-agent": "Wanderful", accept: "application/json, image/*" } });

/** Plugins that the user installed. They are copied, start switched off, and reach only what was allowed, through `ask`. */
export class Plugins {
  static load = load;
  /** The folder that plugins can be installed from. Tests put their own here. */
  static shelf = ownShelf();
  private dir = join(appDir(), "plugins");
  private file = join(appDir(), "plugins.json");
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

  /** What the user chose for this one. Its lines were once allowed all at once, under one name. */
  private choiceOf(manifest: Checked, choice = this.choices()[manifest.id]): Choice | undefined {
    const was = seam(manifest, "provider")?.was;
    const mine = was && choice?.wants[was];
    return mine ? { ...choice!, wants: Object.fromEntries(Object.keys(manifest.wants).map((name) => [name, choice!.wants[name] ?? { ...mine }])) } : choice;
  }
  private info(id: string, choice: Choice | undefined): PluginInfo {
    const manifest = this.manifest(id);
    return this.describe(manifest, this.choiceOf(manifest, choice), readPart(join(this.dir, id), "README.md"));
  }
  /** Also of one that is not installed, with the choices that it would get. */
  private describe(manifest: Checked, choice: Choice | undefined, readme = ""): PluginInfo {
    const { id, name, version, description } = manifest;
    const view = seam(manifest, "file.view");
    const wants = this.wants(manifest, choice);
    return {
      ...(view?.agents && { agents: { says: view.agents, on: choice?.agents === view.agents, ...(choice?.agents === "" && { refused: true as const }) } }),
      id, stamp: stampOf(manifest, wants), name, version, description, enabled: choice?.enabled === true, opens: view?.for ?? [], readOnly: onlyReads(manifest), create: view?.new, serves: !!seam(manifest, "provider"), does: doesOf(manifest), details: detailsOf(manifest),
      readme: readme.slice(0, 20_000),
      types: typesOf(manifest).map((one) => ({ ...one, on: isTypeOn(choice, one.id) })),
      wants,
    };
  }
  private wants(manifest: Checked, choice: Choice | undefined): PluginWant[] {
    const { wants } = manifest;
    return Object.entries(wants).map(([name, want]) => {
      const mine = choice?.wants[name];
      const about = { name, why: want.why, learns: want.learns, needsKey: false, hasKey: false, ...(mine?.on === false && { refused: true as const }), ...(want.gives === "sound" && { sound: true as const }) };
      if ("program" in want) {
        const found = findProgram(want.program);
        return { ...about, on: !!found && mine?.on === true && mine.at === found, program: { name: want.program, line: want.words.join(" "), found } };
      }
      if (want.gives === "page-data") return { ...about, on: mine?.on === true, page: { ...(!readsAny(manifest) && { sites: seam(manifest, "link.read")!.for }), agents: mine?.on === true && mine.agents === true } };
      if (want.web === "any") return { ...about, on: mine?.on === true };
      const at = mine?.address ?? (want.web === true ? undefined : want.web);
      return { ...about, address: at, needsKey: !!at?.includes("{key}"), hasKey: !!mine?.key, on: mine?.on === true };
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

  /** What agents hear of: files that they can make, and that plugins which are on draw. */
  drawn(): Drawn[] {
    const choices = this.choices();
    return idsIn(this.dir).filter((id) => choices[id]?.enabled === true).flatMap((id) => {
      try {
        const manifest = this.manifest(id);
        const view = seam(manifest, "file.view");
        const makes = view ? changesOf(view) : [];
        if (!view || !makes.length) return [];
        // Word for word what the user saw. After an update with other words, nothing of them is told before the user agrees.
        return [{ name: manifest.name, opens: view.for, readOnly: view.readOnly ?? [], makes, ...(view.agents && choices[id]!.agents === view.agents && { says: view.agents }) }];
      } catch (error) {
        return whyOf(error), [];
      }
    });
  }

  /** The models for chats and summaries of folders that are on, and whose line the user allowed. Asked again before each start, because that can be taken back. */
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
  /** Their models that turn sound into text, also those that may not be used yet. */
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
        const { before, choice, stranger } = this.carried(next.manifest);
        const news = stranger ? ["This one is from another folder than the one that you have, so it starts with nothing.", ...doesOf(next.manifest).map((one) => `${one}.`)] : before ? newsOf(before, next.manifest) : [];
        return [{ ...this.describe(next.manifest, choice, next.files["README.md"]), installed: here.has(id), news }];
      } catch (error) {
        broken.push({ id, why: whyOf(error), installed: false });
        return [];
      }
    });
    return { folder: Plugins.shelf, offers, broken };
  }
  /** Installs one from the shelf, or puts it in the place of an older one. */
  install(id: string, answer?: PluginAnswer): PluginInfo {
    if (!idsIn(Plugins.shelf).includes(id)) throw new UserError("This plugin is not in the folder any more.");
    return this.add(join(Plugins.shelf, id), id, answer);
  }
  /**
   * What stays of the user's choices when this plugin comes in the place of the one that is there: what was allowed, as long as it asks
   * for the same, and every no. `from`: its folder, unless that is the shelf. `stranger`: the one that is there came from elsewhere.
   */
  private carried(manifest: Checked, from?: string): { before?: Checked; choice: Choice; wasOn: boolean; stranger: boolean } {
    let before: Checked | undefined;
    try {
      before = this.manifest(manifest.id);
    } catch (error) {
      whyOf(error);
    }
    const known = before && this.choiceOf(before);
    const stranger = !!known && known.from !== from;
    const old = stranger ? undefined : known;
    const wants = Object.entries(old?.wants ?? {}).flatMap(([name, mine]) => (!manifest.wants[name] ? [] : same(before!.wants[name], manifest.wants[name]) ? [[name, mine] as const] : mine.on === false ? [[name, { on: false }] as const] : []));
    // A line that was allowed when it came along with Wanderful is not asked again.
    const given = (seam(manifest, "provider")?.provider.servers ?? []).flatMap((server) => server.models.flatMap((model) => {
      const [name, start] = [startName(server, model), server.start && lineFor(server.start, model)];
      const at = start && findProgram(start[0]!);
      return at && manifest.wants[name] && !old?.wants[name] && wasAllowed({ ...server, start }, at) ? [[name, { on: true, at }] as const] : [];
    }));
    return { before, stranger, wasOn: known?.enabled === true, choice: {
      from,
      agents: old?.agents,
      enabled: old?.enabled === true && same(placesOf(before!), placesOf(manifest)),
      wants: Object.fromEntries([...wants, ...given]),
      types: Object.fromEntries(Object.entries(old?.types ?? {}).filter(([type]) => typesOf(manifest).some(({ id }) => id === type))),
    } };
  }

  /**
   * Copies a plugin from a folder. A newer version keeps what was allowed, as long as it asks for the same and attaches to the same.
   * From another folder it is another plugin, whatever it calls itself, and starts with nothing. `wanted`: it is from the shelf. With an `answer`, what the user agreed to
   * is allowed at once. It is on then, unless an older one was there and off.
   */
  add(folder: string, wanted?: string, answer?: PluginAnswer): PluginInfo {
    const { manifest, files } = readPackage(folder);
    const { id } = manifest;
    if (wanted !== undefined && id !== wanted) throw new UserError("Its folder has another name than its id.");
    const { before, choice, wasOn } = this.carried(manifest, wanted === undefined ? realpathSync(folder) : undefined);
    // Before anything is written, so that a refused answer changes nothing.
    const agreed = answer && { ...this.agreed(manifest, choice, answer), enabled: !before || wasOn };
    const to = join(privateDir(this.dir), id);
    const fresh = join(this.dir, `.${id}.new`);
    rmSync(fresh, { recursive: true, force: true });
    for (const [name, words] of Object.entries(files)) {
      mkdirSync(dirname(join(fresh, name)), { recursive: true, mode: 0o700 });
      writeFileSync(join(fresh, name), words, { mode: 0o600 });
    }
    this.keep(id, choice);
    // What is allowed goes first, so newer code never runs with what was allowed to the older. What is new comes last, for the same reason.
    rmSync(to, { recursive: true, force: true });
    renameSync(fresh, to);
    if (agreed) this.keep(id, agreed);
    return this.info(id, this.choices()[id]);
  }

  /** Also one that is broken. What it made stays on the canvases. */
  remove(id: string): void {
    if (!idsIn(this.dir).includes(id)) throw new UserError("This plugin is not installed.");
    rmSync(join(this.dir, id), { recursive: true, force: true });
    this.keep(id, undefined);
  }

  /** Switches it on with the user's answer to all that it asks for. */
  allow(id: string, answer: PluginAnswer): void {
    const manifest = this.manifest(id);
    this.keep(id, this.agreed(manifest, this.choiceOf(manifest) ?? { enabled: false, wants: {} }, answer));
  }
  /** The choices after an answer. Only what is asked right now, just as it was shown, can be answered. */
  private agreed(manifest: Checked, choice: Choice, { stamp, yes, no, agents }: PluginAnswer): Choice {
    const now = this.describe(manifest, choice);
    const asks = asksOf(now);
    const asked = (name: string) => asks.wants.find((want) => want.name === name);
    if (stamp !== now.stamp || ![...yes, ...no].every(asked) || (agents !== undefined && !asks.agents)) throw new UserError(CHANGED);
    const wants = { ...choice.wants };
    // Links from agents are never a part of this answer: the user chooses that by itself.
    for (const name of yes) wants[name] = { ...wants[name], on: true, at: asked(name)!.program?.found, agents: undefined };
    for (const name of no) wants[name] = { ...wants[name], on: false, at: undefined, agents: undefined };
    return { ...choice, enabled: true, wants, ...(agents !== undefined && { agents: agents ? now.agents!.says : "" }) };
  }
  /** Refuses to allow something that the page showed otherwise. */
  checkSeen(id: string, stamp: string | undefined): void {
    if (this.info(id, this.choices()[id]).stamp !== stamp) throw new UserError(CHANGED);
  }

  /** One choice by itself. Switching on allows nothing. `key`: an empty one takes it away, none leaves it. */
  choose(id: string, wanted: { enabled?: boolean; agents?: boolean; want?: { name: string; on?: boolean; address?: string; key?: string; agents?: boolean }; type?: { id: string; on: boolean } }): void {
    const manifest = this.manifest(id);
    const choice = this.choiceOf(manifest) ?? { enabled: false, wants: {} };
    const line = agentsOf(manifest);
    if (wanted.agents !== undefined) {
      if (!line) throw new UserError("This plugin has no words for agents.");
      choice.agents = wanted.agents ? line : "";
    }
    if (wanted.enabled !== undefined) choice.enabled = wanted.enabled;
    if (wanted.type) {
      const { id: type, on } = wanted.type;
      if (!typesOf(manifest).some((one) => one.id === type)) throw new UserError("This plugin does not have this type of link.");
      choice.types = { ...choice.types, [type]: on };
    }
    if (wanted.want) {
      const { name, on, address, key, agents } = wanted.want;
      const known = Object.hasOwn(manifest.wants, name) ? manifest.wants[name]! : undefined;
      if (!known) throw new UserError("This plugin does not ask for that.");
      const mine = choice.wants[name] ?? {};
      if ("program" in known) {
        const at = findProgram(known.program);
        if (on && !at) throw new UserError(`${known.program} is not installed on this computer.`);
        if (on !== undefined) Object.assign(mine, { on, at: on ? at : undefined });
      } else if (known.gives === "page-data") {
        // Forbidding takes this along, so that a later yes to the plugin does not bring it back.
        if (on !== undefined) Object.assign(mine, { on, agents: undefined });
        if (agents && (!mine.on || !readsAny(manifest))) throw new UserError("Allow previews first.");
        if (agents !== undefined) mine.agents = agents;
      } else if (known.web === "any") {
        if (on !== undefined) mine.on = on;
      } else {
        const own = known.web === true ? undefined : known.web;
        if (address !== undefined) {
          const next = !address.trim() || address.trim() === own ? undefined : checkAddress(address.trim(), true);
          // A key is for the provider it was given for.
          if (hostOf(next ?? own) !== hostOf(mine.address ?? own)) mine.key = undefined;
          mine.address = next;
        }
        if (key !== undefined) mine.key = key.trim() || undefined;
        if (on !== undefined) mine.on = on;
        if (mine.on && !(mine.address ?? own)) throw new UserError("This needs the address of a service first.");
      }
      choice.wants[name] = mine;
    }
    this.keep(id, choice);
  }

  /**
   * Refuses a change of a file that this plugin only reads. The page refuses it already. This is for a page that is still open
   * from before, and for mistakes there.
   */
  checkChange(id: string, name: string): void {
    const manifest = this.manifest(id);
    if (viewOf({ opens: seam(manifest, "file.view")?.for ?? [], readOnly: onlyReads(manifest) }, name)?.readOnly) throw new UserError(`${manifest.name} only reads this kind of file, so nothing was saved.`);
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
   * Who reads this link: the first plugin that is on and attaches to its site. One that asks for something, and may do nothing of it,
   * is left out, so that the link is read as if it were not there. So is one whose types are all off.
   */
  reader(address: string): (Reader & { id: string }) | undefined {
    const url = pageAt(address);
    if (!url) return undefined;
    const one = this.list().find((one) => {
      const types = one.types.filter(({ on }) => on);
      if (!one.enabled || !siteIs(url.hostname, seam(this.manifest(one.id), "link.read")?.for ?? []) || (one.types.length && !types.length)) return false;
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
  /** Whether the user allowed a plugin to get this sound. Gives how. */
  sound({ plugin: id, want: name, address }: Extract<Source, { kind: "link" }>): { program?: { at: string; words: string[] } } {
    const one = this.list().find((one) => one.id === id);
    if (!one?.enabled) throw new UserError("The plugin that can get this sound is not on. See Settings, Plugins.");
    const { wants } = this.manifest(id);
    const want = Object.hasOwn(wants, name) ? wants[name]! : undefined;
    const url = URL.parse(address);
    if (want?.gives !== "sound" || !url || url.port || url.username || url.password || !siteIs(url.hostname, seam(this.manifest(id), "link.read")?.for ?? [])) throw new UserError(`${one.name} cannot get this sound. Read the link again.`);
    const mine = one.wants.find((one) => one.name === name)!;
    if (mine.program && !mine.program.found) throw new UserError(`${mine.program.name} is not installed on this computer. ${one.name} needs it to get the sound.`);
    if (!mine.on || !isUsed(this.manifest(id), this.choices()[id], name)) throw new UserError(`${one.name} may not get the sound yet. Allow “${want.why}” in Settings, Plugins.`);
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
  /** What the script of a link reader asks for: a program that the user allowed, or an address as in `ask`. */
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
      // Only now, because the user may have forbidden it while it waited.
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
  /** Looked at again each time, because the user may have forbidden it meanwhile. */
  private checkPage(id: string, name: string): void {
    const one = this.list().find((one) => one.id === id && one.enabled);
    if (!one || !usedOf(one).some((want) => want.on && want.name === name)) throw new UserError("This plugin may not do that. See Settings, Plugins.");
  }
  private static programs: Promise<void> = Promise.resolve();

  /** Gets one thing for a plugin: only from an address that the user allowed, with these values in its gaps. */
  async ask(id: string, name: string, values: Record<string, unknown>): Promise<WebAnswer> {
    const { url, every } = this.allowed(id, name, values);
    const at = `${id} ${url}`;
    const had = this.kept.get(at);
    if (had) return had;
    await this.turn(`${id} ${name}`, every);
    // The user may have forbidden it, or changed the service, while it waited.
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
    if (!want || !choice?.enabled || !mine?.on || !template) throw new UserError("This plugin may not do that. See Settings, Plugins.");
    const url = template.replace(/\{(\w+)\}/g, (_, gap: string) => {
      const value = gap === "key" ? (mine.key ?? "") : Object.hasOwn(values, gap) ? String(values[gap]) : "";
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
