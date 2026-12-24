import { existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../errors.ts";
import { findProgram } from "../programs.ts";
import type { ServiceInfo, ServicesState } from "../shared.ts";
import { appDir, privateDir } from "../store/paths.ts";
import clip from "./clip.mp3" with { type: "file" };
import { Busy, listen, modelsAt, type Piece } from "./client.ts";
import { MODEL_TIMES, ModelServers, type Served } from "./model-servers.ts";
import { asksOf, type Listener, listenersOf, placeOf, readProvider, SAMPLE, whereOf } from "./provider.ts";
import groq from "./providers/groq.toml" with { type: "text" };
import openai from "./providers/openai.toml" with { type: "text" };
import openrouter from "./providers/openrouter.toml" with { type: "text" };
import { NotKnown, saidOf, Servers } from "./server.ts";

/** Keys are kept with the other sign-ins, each for one host, so that no file can have a key sent elsewhere. */
export type Keys = { read(host: string): Promise<string | undefined>; write(host: string, key: string | undefined): Promise<void> };

/** `asks`: what the user said yes to. `trusted`: what a server said that did not name its model. `hours`: the most in a month. `own`: also the user's own recordings may go out. `times`: whether it said when something was said, the last time it was tried. */
type Yes = { times?: boolean; asks: string; trusted?: string; hours?: number; own?: boolean };
/** Kept apart from the files, so that an update can improve one without touching a choice. `chosen`: empty when the user stopped one that would be taken again by itself. `used`: seconds, by month and host. `was`: names from older versions, and what they are now. */
type Choices = { chosen?: string; was: Record<string, string>; yes: Record<string, Yes>; used: Record<string, Record<string, number>> };

const HOURS = 10;
const OWN = /^[a-z0-9][a-z0-9-]{0,40}$/;
const SHIPPED: Record<string, string> = { openai, groq, openrouter };
const month = () => new Date().toISOString().slice(0, 7);
const hostOf = ({ url }: Pick<Listener, "url">) => new URL(url).host;
/** One from a folder. `allowed`: the folder is on, and its program may be started. */
export type FolderSound = { id: string; plugin: string; listener: Listener; allowed: boolean };

/** Older versions kept this in `services.json`. It stays as it is, and is read until there is something new to keep. */
function kept(): Partial<Choices> {
  for (const name of ["sound.json", "services.json"]) {
    try {
      return JSON.parse(readFileSync(join(appDir(), name), "utf8"));
    } catch {}
  }
  return {};
}
/** Whether an older version was allowed to start just this line at this address, when its server came along with Wanderful. */
export const wasAllowed = (server: Parameters<typeof asksOf>[0], place: string): boolean => Object.entries(kept().yes ?? {}).some(([id, { asks }]) => !/^(own\/|plugin:)/.test(id) && asks === asksOf(server, place));

/** The models that turn sound into text: those of accounts, of folders and of the user's own files. Which one is used, and what it may do. */
export class Services {
  private file = join(appDir(), "sound.json");
  private dir = join(appDir(), "services");
  readonly pool: ModelServers;
  /** `shipped`: tests put their own here. `pool`: starts and stops the servers, together with those for chats. */
  constructor(private keys: Keys, private shipped = SHIPPED, pool?: ModelServers, private folders: () => FolderSound[] = () => []) {
    this.pool = pool ?? new ModelServers(() => this.served());
  }

  private choices(all = this.all()): Choices {
    const { chosen, yes, used, was } = kept();
    // Without anything that JavaScript itself has in an object.
    const clean = <T>(all: Record<string, T> | undefined): Record<string, T> => Object.assign(Object.create(null), all);
    const now: Choices = { chosen, yes: Object.create(null), used: clean(used), was: clean(was) };
    // An older version named one by its file only. One that came along with it can be in a folder by now: it is known by its line.
    for (const [id, mine] of Object.entries(yes ?? {})) {
      const started = /^\["[^"]*","[^"]*","[^"]/.test(mine.asks);
      const next = all.listeners.has(id) ? id : [...all.listeners].find(([one, { listener }]) => one.startsWith(`${id}/`) || (started && !id.startsWith("own/") && asksOf(listener) === mine.asks))?.[0];
      now.yes[next ?? id] ??= mine;
      if (next && next !== id) now.was[id] = next;
    }
    now.chosen = chosen && (now.was[chosen] ?? chosen);
    // The folder of one on this Mac was already asked about its whole line. Only a choice is a yes of its own, which a change takes back.
    for (const [id, { listener, folder }] of all.listeners) if (folder?.allowed && id !== now.chosen && whereOf(listener.url) === "mac") {
      const asks = asksOf(listener);
      if (now.yes[id]?.asks !== asks) now.yes[id] = { asks };
    }
    return now;
  }
  /** What the user chose, or else the only one that is allowed, when it runs on this Mac. Nothing is sent away without a choice. */
  private using({ listeners }: ReturnType<Services["all"]>, { chosen, yes }: Choices): string | undefined {
    if (chosen !== undefined) return chosen || undefined;
    const may = [...listeners].filter(([id, { listener, folder }]) => (folder ? folder.allowed : yes[id]?.asks === asksOf(listener)));
    return may.length === 1 && whereOf(may[0]![1].listener.url) === "mac" ? may[0]![0] : undefined;
  }
  private change(work: (all: Choices) => void): void {
    const all = this.choices();
    work(all);
    // What was used in earlier months counts for nothing.
    all.used = { [month()]: all.used[month()] ?? {} };
    writeFileSync(join(privateDir(appDir()), "sound.json.new"), JSON.stringify(all, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }

  /** Every model for sound whose file can be read, and why the others cannot. */
  private all(): { listeners: Map<string, { listener: Listener; folder?: FolderSound }>; broken: ServicesState["broken"] } {
    const listeners = new Map<string, { listener: Listener; folder?: FolderSound }>();
    const broken: ServicesState["broken"] = [];
    const add = (id: string, file: string, read: () => string) => {
      try {
        const provider = readProvider(read());
        if (provider.servers.some(({ models }) => models.some(({ does }) => does !== "sound"))) throw new UserError("A file by itself is for sound. One with models for chats stands in a folder with a plugin.json.");
        for (const [word, listener] of listenersOf(provider)) listeners.set(`${id}/${word}`, { listener });
      } catch (error) {
        broken.push({ file, why: error instanceof UserError ? error.message : "It could not be read." });
      }
    };
    for (const folder of this.folders()) listeners.set(folder.id, { listener: folder.listener, folder });
    for (const [id, text] of Object.entries(this.shipped)) add(id, `${id}.toml`, () => text);
    for (const name of existsSync(this.dir) ? readdirSync(this.dir).filter((one) => one.endsWith(".toml")).sort().slice(0, 50) : [])
      add(`own/${name.slice(0, -5)}`, name, () => {
        const info = lstatSync(join(this.dir, name));
        if (!OWN.test(name.slice(0, -5))) throw new UserError("Its name can have small letters, digits and -.");
        if (!info.isFile() || info.size > 20_000) throw new UserError("It is no ordinary file, or too big.");
        return readFileSync(join(this.dir, name), "utf8");
      });
    return { listeners, broken };
  }
  /** What is known about one now, also by the name that it had in an older version. */
  private find(id: string): { id: string; listener?: Listener; folder?: FolderSound; yes?: Yes } {
    const all = this.all();
    const { was, yes } = this.choices(all);
    const now = all.listeners.has(id) ? id : (was[id] ?? [...all.listeners.keys()].find((one) => one.startsWith(`${id}/`)) ?? id);
    return { id: now, yes: yes[now], ...all.listeners.get(now) };
  }
  private listener(id: string): { id: string; listener: Listener; folder?: FolderSound; yes?: Yes } {
    const { listener, ...found } = this.find(id);
    if (!listener) throw new UserError("What turned sound into text is not there any more. Choose another in Settings, Jobs.");
    return { ...found, listener };
  }

  /** The servers for sound that the user allows now, for the pool. */
  served(): Served[] {
    const all = this.all();
    const { yes } = this.choices(all);
    return [...all.listeners].flatMap(([id, { listener, folder }]) => {
      const place = placeOf(listener.start);
      return whereOf(listener.url) !== "outside" && (folder ? folder.allowed : yes[id]?.asks === asksOf(listener, place)) ? [servedOf(id, listener, place, folder)] : [];
    });
  }

  /** `look`: also asks on this Mac who is running. Nothing outside is asked. */
  async state(look = false): Promise<ServicesState> {
    const all = this.all();
    const { listeners, broken } = all;
    const choices = this.choices(all);
    const [{ yes, used }, chosen] = [choices, this.using(all, choices)];
    // One that its folder may not start yet is answered there first.
    const shown = [...listeners].filter(([id, { folder }]) => !folder || folder.allowed || chosen === id);
    const services = await Promise.all(shown.map(async ([id, { listener, folder }]): Promise<ServiceInfo> => {
      const [where, host, place, mine, { start }] = [whereOf(listener.url), hostOf(listener), placeOf(listener.start), yes[id], listener];
      const models = look && where === "mac" ? await modelsAt(listener, undefined, 800) : undefined;
      const right = models && (models.includes(listener.model) || mine?.trusted === saidOf(models) || (!models.length && this.pool.servers.running().includes(id)));
      const asks = asksOf(listener, place);
      const off = !!folder && !folder.allowed;
      return {
        id, name: listener.name, title: listener.title, own: id.startsWith("own/"), where, host, asks, ...(off && { off }),
        line: start && [place ?? start[0]!, ...start.slice(1)].join(" "), missing: start && !place ? start[0] : undefined,
        answers: models && (right ? "yes" : "other"),
        needsKey: !!listener.key, hasKey: !!listener.key && !!(await this.keys.read(host)), keys: listener.keys, price: listener.price,
        ...(where === "outside" && { hours: mine?.hours ?? HOURS, used: (used[month()]?.[host] ?? 0) / 3600 }),
        ...(folder && { plugin: folder.plugin }), allowed: !off && mine?.asks === asks, chosen: chosen === id,
      };
    }));
    // What is there comes first, and what would still need something comes last.
    const rank = (one: ServiceInfo) => (one.answers === "yes" ? 0 : one.line && !one.missing ? 1 : one.needsKey && one.hasKey ? 2 : one.missing ? 4 : 3);
    return { services: services.sort((a, b) => rank(a) - rank(b)), ...(chosen && !listeners.has(chosen) && { gone: true as const }), broken, folder: this.dir, sample: SAMPLE, ffmpeg: !!findProgram("ffmpeg") };
  }

  /** The user says yes to one, and it is used from now on. `asks`: what was shown. */
  async use(name: string, asks: string, key?: string): Promise<void> {
    const { id, listener, folder } = this.listener(name);
    if (asks !== asksOf(listener)) throw new UserError("This was changed in the meantime. Look at it again.");
    if (folder && !folder.allowed) throw new UserError(`${listener.name} is off, or may not start its program. See Settings, Jobs.`);
    if (listener.start && !placeOf(listener.start) && !(await modelsAt(listener))) throw new UserError(`${listener.start[0]} is not installed on this computer.`);
    if (listener.key && key?.trim()) await this.keys.write(hostOf(listener), key);
    if (listener.key && !(await this.keys.read(hostOf(listener)))) throw new UserError(`${listener.name} needs a key.`);
    this.change((all) => {
      const { hours } = all.yes[id] ?? {};
      all.yes[id] = { asks, ...(hours !== undefined && { hours }) };
      all.chosen = id;
    });
  }
  /** Takes the yes back, with a key that was only for sound. That of a folder stays with the folder. */
  async forget(name: string): Promise<void> {
    const { id, listener, folder } = this.find(name);
    this.change((all) => {
      if (this.using(this.all(), all) === id) all.chosen = folder ? "" : undefined;
      delete all.yes[id];
    });
    if (listener?.key) await this.keys.write(hostOf(listener), undefined);
    await this.pool.servers.stop(id);
  }
  private note(name: string, work: (yes: Yes) => void): void {
    const { id } = this.find(name);
    this.change(({ yes }) => { if (yes[id]) work(yes[id]); });
  }
  limit(id: string, hours: number): void {
    if (!(hours >= 0 && hours <= 1000)) throw new UserError("Give a number of hours.");
    this.note(id, (yes) => (yes.hours = hours));
  }
  /** The user's own recordings may go to this one too. */
  allowOwn(id: string): void {
    this.note(id, (yes) => (yes.own = true));
  }
  /** The user says that what answers there is the right one. Only as long as it says the same about itself. */
  async trust(id: string): Promise<void> {
    const said = await modelsAt(this.listener(id).listener);
    if (!said) throw new UserError("Nothing answers there now.");
    this.note(id, (yes) => (yes.trusted = saidOf(said)));
  }
  /** Keeps a file of the user's own, under its name. */
  add(text: string): string {
    const provider = readProvider(text);
    const file = provider.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    if (!OWN.test(file)) throw new UserError("Give it a name with letters or digits.");
    if (!listenersOf(provider).length) throw new UserError("It has no model for sound.");
    writeFileSync(join(privateDir(this.dir), `${file}.toml`), text, { mode: 0o600 });
    return `own/${file}`;
  }
  /** The whole file, with all of its models. */
  async remove(id: string): Promise<void> {
    const file = /^own\/([a-z0-9][a-z0-9-]{0,40})(\/[^/]|$)/.exec(id)?.[1];
    if (!file) throw new UserError("Only own files can be removed.");
    for (const one of this.all().listeners.keys()) if (one.startsWith(`own/${file}/`)) await this.forget(one);
    rmSync(join(this.dir, `${file}.toml`), { force: true });
  }

  /** What was allowed, as it is now. Asked again before each part, because the user may have taken it back. */
  private allowed(name: string): { id: string; listener: Listener; folder?: FolderSound; yes: Yes; where: ReturnType<typeof whereOf> } {
    const { id, listener, folder, yes } = this.listener(name);
    if (yes?.asks !== asksOf(listener) || (folder && !folder.allowed)) throw new UserError(`${listener.name} is not allowed, or it was changed since then. Choose it again in Settings, Jobs.`);
    return { id, listener, folder, yes, where: whereOf(listener.url) };
  }
  /** The one that is in use, for a question about it. Throws, with words for the user, when it could not hear anything now. */
  async inUse(): Promise<Pick<ServiceInfo, "id" | "name" | "where" | "host" | "price">> {
    const all = this.all();
    const chosen = this.using(all, this.choices(all));
    if (!chosen) throw new UserError("Nothing is chosen yet that turns sound into text. Choose it in Settings, Jobs.");
    const { listener, where } = this.allowed(chosen);
    if (listener.key && !(await this.keys.read(hostOf(listener)))) throw new UserError(`${listener.name} needs a key. See Settings, Jobs.`);
    if (listener.start && !placeOf(listener.start) && !(await modelsAt(listener, undefined, 800))) throw new UserError(`${listener.start[0]} is not installed on this computer.`);
    return { id: chosen, name: listener.name, where, host: hostOf(listener), price: listener.price };
  }
  /** For a job: its name, how long a part can be, and whether the user has to say yes to this one first. */
  about(id: string): { name: string; by: string; outside: boolean; ownMayGo: boolean; times: boolean; most?: number } {
    const { listener, yes, where } = this.allowed(id);
    return { name: listener.name, by: `${listener.name}, ${listener.model}`, outside: where !== "mac", ownMayGo: where === "mac" || yes.own === true, times: yes.times ?? listener.format !== "json", most: listener.most };
  }

  /** Whether so many seconds still fit in this month. */
  fits(id: string, seconds: number): void {
    const { listener, yes, where } = this.allowed(id);
    if (where !== "outside") return;
    const hours = yes.hours ?? HOURS;
    const left = hours * 3600 - (this.choices().used[month()]?.[hostOf(listener)] ?? 0);
    const says = (time: number) => (time >= 5400 ? `${(time / 3600).toFixed(1)} hours` : `${Math.max(0, Math.round(time / 60))} minutes`);
    if (seconds > left) throw new UserError(`This needs ${says(seconds)}, and ${says(left)} are left of the ${hours} hours for ${listener.name} this month. You can raise that in Settings, Jobs.`);
  }
  private count(listener: Listener, seconds: number): void {
    this.change(({ used }) => {
      const now = (used[month()] ??= {});
      now[hostOf(listener)] = Math.max(0, (now[hostOf(listener)] ?? 0) + seconds);
    });
  }

  /** Has one file heard, by the service that the user allowed. */
  async listen(id: string, file: string, seconds: number, over: AbortSignal): Promise<Piece[]> {
    const { id: now, listener, folder, yes, where } = this.allowed(id);
    this.fits(id, seconds);
    const key = listener.key ? await this.keys.read(hostOf(listener)) : undefined;
    if (listener.key && !key) throw new UserError(`${listener.name} needs a key. See Settings, Jobs.`);
    const turn = where === "outside" ? undefined : await this.pool.take(servedOf(now, listener, placeOf(listener.start), folder), over, yes.trusted);
    // Counted before, so that one that is cut off and may still cost something is not forgotten.
    if (where === "outside") this.count(listener, seconds);
    try {
      return await listen(listener, file, key, over);
    } catch (error) {
      if (where === "outside" && !over.aborted && error instanceof UserError && !(error instanceof Busy && error.unsure)) this.count(listener, -seconds);
      throw error;
    } finally {
      // It stays a while, for the next part.
      turn?.ended();
    }
  }

  /** Has the clip of five seconds heard that comes along, to see that it works. Gives what was heard. */
  async try(id: string): Promise<{ heard: string; times: boolean } | { other: string }> {
    const over = AbortSignal.timeout(180_000);
    try {
      const pieces = await this.listen(id, clip, 5, over);
      const heard = pieces.map(({ text }) => text).join(" ").replace(/\s+/g, " ").slice(0, 200);
      if (!/frog/i.test(heard) || !/bread/i.test(heard)) throw new UserError(`It answered, but heard something else: “${heard}”. It should be: “The green frog sits by the pond, and seven ducks are looking for bread.”`);
      const times = pieces.some(({ at }) => at !== undefined);
      this.note(id, (yes) => (yes.times = times));
      return { heard, times };
    } catch (error) {
      if (error instanceof NotKnown) return { other: error.message };
      throw over.aborted ? new UserError("It was not ready within three minutes. Try it again.") : error;
    }
  }

  /** Writes down what an old name means now, as soon as that is known. Later its program can be somewhere else, and nobody could tell any more. */
  settle(): void {
    if (Object.keys(this.choices().was).length > Object.keys(kept().was ?? {}).length) this.change(() => {});
  }
  /** Older versions noted their servers elsewhere. After a crash one can still be there, and nobody else would end it. */
  async tidy(): Promise<void> {
    this.settle();
    if (!existsSync(join(appDir(), "services-running"))) return;
    const old = new Servers("services-running", MODEL_TIMES);
    await Promise.all(old.running().filter((id) => this.find(id.replace(".", "/")).listener?.stop !== "never").map((id) => old.stop(id)));
  }
}
const servedOf = (key: string, { name, title, model, url, start, stop }: Listener, place?: string, folder?: FolderSound): Served => ({
  key, plugin: folder?.plugin ?? "", id: model, name, title, context: 0, thinks: false, sound: true, address: url, line: start && place ? [place, ...start.slice(1)] : [], ...(stop === "never" && { stop }),
});
