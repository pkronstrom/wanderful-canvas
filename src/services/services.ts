import { accessSync, constants, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { UserError } from "../errors.ts";
import { runsAnything } from "../manifest.ts";
import { findProgram } from "../programs.ts";
import type { ServiceInfo, ServicesState } from "../shared.ts";
import { appDir, privateDir } from "../store/paths.ts";
import clip from "./clip.mp3" with { type: "file" };
import { Busy, listen, modelsAt, type Piece } from "./client.ts";
import { type Preset, readPreset, SAMPLE, whereOf } from "./preset.ts";
import groq from "./presets/groq.toml" with { type: "text" };
import openai from "./presets/openai.toml" with { type: "text" };
import turbollm from "./presets/turbollm.toml" with { type: "text" };
import { NotKnown, saidOf, Servers } from "./server.ts";

/** Keys are kept with the other sign-ins, each for one host, so that no preset can have a key sent elsewhere. */
export type Keys = { read(host: string): Promise<string | undefined>; write(host: string, key: string | undefined): Promise<void> };

/** `asks`: what the user said yes to. `trusted`: what a server said that did not name its model. `hours`: the most in a month. `own`: also the user's own recordings may go out. `times`: whether it said when something was said, the last time it was tried. */
type Yes = { times?: boolean; asks: string; trusted?: string; hours?: number; own?: boolean };
/** Kept apart from the presets, so that an update can improve one without touching a choice. `used`: seconds, by month and host. */
type Choices = { chosen?: string; yes: Record<string, Yes>; used: Record<string, Record<string, number>> };

const HOURS = 10;
const OWN = /^[a-z0-9][a-z0-9-]{0,40}$/;
const SHIPPED: Record<string, string> = { turbollm, openai, groq };
const month = () => new Date().toISOString().slice(0, 7);
const hostOf = ({ url }: Preset) => new URL(url).host;

/** Where the program of a preset is. Its name can be a whole path in an own preset. */
function placeOf({ start }: Preset): string | undefined {
  const program = start?.[0];
  if (!program || !isAbsolute(program)) return program && findProgram(program);
  try {
    accessSync(program, constants.X_OK);
    // Its name could only lead to one that runs whatever it is given.
    return runsAnything(basename(realpathSync(program))) ? undefined : program;
  } catch {
    return undefined;
  }
}
/** Everything that a yes is for. With another address, key, program, place or word, the user is asked again. */
const asksOf = (preset: Preset, place = placeOf(preset)) => JSON.stringify([preset.url, preset.key ?? "", place ?? "", ...(preset.start ?? [])]);

/** What turns sound into text: the presets that come along and the user's own, which one is used, and what it may do. */
export class Services {
  readonly servers = new Servers();
  private file = join(appDir(), "services.json");
  private dir = join(appDir(), "services");
  /** `shipped`: tests put their own here. */
  constructor(private keys: Keys, private shipped = SHIPPED) {}

  private choices(): Choices {
    let kept: Partial<Choices> = {};
    try {
      kept = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {}
    // Without anything that JavaScript itself has in an object.
    const clean = <T>(all: Record<string, T> | undefined): Record<string, T> => Object.assign(Object.create(null), all);
    return { chosen: kept.chosen, yes: clean(kept.yes), used: clean(kept.used) };
  }
  private change(work: (all: Choices) => void): void {
    const all = this.choices();
    work(all);
    // What was used in earlier months counts for nothing.
    all.used = { [month()]: all.used[month()] ?? {} };
    writeFileSync(join(privateDir(appDir()), "services.json.new"), JSON.stringify(all, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }

  /** Every preset that can be read, and why the others cannot. */
  private all(): { presets: Map<string, Preset>; broken: ServicesState["broken"] } {
    const presets = new Map<string, Preset>();
    const broken: ServicesState["broken"] = [];
    const add = (id: string, file: string, read: () => string) => {
      try {
        presets.set(id, readPreset(read()));
      } catch (error) {
        broken.push({ file, why: error instanceof UserError ? error.message : "It could not be read." });
      }
    };
    for (const [id, text] of Object.entries(this.shipped)) add(id, `${id}.toml`, () => text);
    for (const name of existsSync(this.dir) ? readdirSync(this.dir).filter((one) => one.endsWith(".toml")).sort().slice(0, 50) : [])
      add(`own/${name.slice(0, -5)}`, name, () => {
        const info = lstatSync(join(this.dir, name));
        if (!OWN.test(name.slice(0, -5))) throw new UserError("Its name can have small letters, digits and -.");
        if (!info.isFile() || info.size > 20_000) throw new UserError("It is no ordinary file, or too big.");
        return readFileSync(join(this.dir, name), "utf8");
      });
    return { presets, broken };
  }
  private preset(id: string): Preset {
    const found = this.all().presets.get(id);
    if (!found) throw new UserError("This service is not there any more. Choose another in Settings, Providers.");
    return found;
  }

  /** `look`: also asks on this Mac who is running. Nothing outside is asked. */
  async state(look = false): Promise<ServicesState> {
    const { presets, broken } = this.all();
    const { chosen, yes, used } = this.choices();
    const services = await Promise.all([...presets].map(async ([id, preset]): Promise<ServiceInfo> => {
      const [where, host, place, mine] = [whereOf(preset.url), hostOf(preset), placeOf(preset), yes[id]];
      const models = look && where === "mac" ? await modelsAt(preset, undefined, 800) : undefined;
      const right = models && (models.includes(preset.model) || mine?.trusted === saidOf(models) || (!models.length && this.servers.running().includes(id)));
      const asks = asksOf(preset, place);
      return {
        id, name: preset.name, own: id.startsWith("own/"), where, host, model: preset.model, asks,
        line: preset.start && [place ?? preset.start[0]!, ...preset.start.slice(1)].join(" "), missing: preset.start && !place ? preset.start[0] : undefined,
        answers: models && (right ? "yes" : "other"),
        needsKey: !!preset.key, hasKey: !!preset.key && !!(await this.keys.read(host)), keys: preset.keys, price: preset.price,
        ...(where === "outside" && { hours: mine?.hours ?? HOURS, used: (used[month()]?.[host] ?? 0) / 3600 }),
        allowed: mine?.asks === asks, chosen: chosen === id,
      };
    }));
    // What is there comes first, and what would still need something comes last.
    const rank = (one: ServiceInfo) => (one.answers === "yes" ? 0 : one.line && !one.missing ? 1 : one.needsKey && one.hasKey ? 2 : one.missing ? 4 : 3);
    return { services: services.sort((a, b) => rank(a) - rank(b)), broken, folder: this.dir, sample: SAMPLE, ffmpeg: !!findProgram("ffmpeg") };
  }

  /** The user says yes to a service, and it is used from now on. `asks`: what was shown. */
  async use(id: string, asks: string, key?: string): Promise<void> {
    const preset = this.preset(id);
    if (asks !== asksOf(preset)) throw new UserError("This service was changed in the meantime. Look at it again.");
    if (preset.start && !placeOf(preset) && !(await modelsAt(preset))) throw new UserError(`${preset.start[0]} is not installed on this computer.`);
    if (preset.key && key?.trim()) await this.keys.write(hostOf(preset), key);
    if (preset.key && !(await this.keys.read(hostOf(preset)))) throw new UserError(`${preset.name} needs a key.`);
    this.change((all) => {
      const { hours } = all.yes[id] ?? {};
      all.yes[id] = { asks, ...(hours !== undefined && { hours }) };
      all.chosen = id;
    });
  }
  /** Takes the yes back, with the key that was given for it. */
  async forget(id: string): Promise<void> {
    const preset = this.all().presets.get(id);
    this.change((all) => {
      delete all.yes[id];
      if (all.chosen === id) all.chosen = undefined;
    });
    if (preset?.key) await this.keys.write(hostOf(preset), undefined);
    await this.servers.stop(id);
  }
  limit(id: string, hours: number): void {
    if (!(hours >= 0 && hours <= 1000)) throw new UserError("Give a number of hours.");
    this.change((all) => { if (all.yes[id]) all.yes[id].hours = hours; });
  }
  /** The user's own recordings may go to this one too. */
  allowOwn(id: string): void {
    this.change((all) => { if (all.yes[id]) all.yes[id].own = true; });
  }
  /** The user says that what answers there is the right one. Only as long as it says the same about itself. */
  async trust(id: string): Promise<void> {
    const said = await modelsAt(this.preset(id));
    if (!said) throw new UserError("Nothing answers there now.");
    this.change((all) => { if (all.yes[id]) all.yes[id].trusted = saidOf(said); });
  }
  /** Keeps an own preset, under its name. */
  add(text: string): string {
    const { name } = readPreset(text);
    const file = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    if (!OWN.test(file)) throw new UserError("Give it a name with letters or digits.");
    writeFileSync(join(privateDir(this.dir), `${file}.toml`), text, { mode: 0o600 });
    return `own/${file}`;
  }
  async remove(id: string): Promise<void> {
    if (!id.startsWith("own/") || !OWN.test(id.slice(4))) throw new UserError("Only own services can be removed.");
    await this.forget(id);
    rmSync(join(this.dir, `${id.slice(4)}.toml`), { force: true });
  }

  /** What was allowed, as it is now. Asked again before each part, because the user may have taken it back. */
  private allowed(id: string): { preset: Preset; yes: Yes; where: ReturnType<typeof whereOf> } {
    const preset = this.preset(id);
    const yes = this.choices().yes[id];
    if (yes?.asks !== asksOf(preset)) throw new UserError(`${preset.name} is not allowed, or it was changed since then. Choose it again in Settings, Providers.`);
    return { preset, yes, where: whereOf(preset.url) };
  }
  /** The one that is in use, for a question about it. Throws, with words for the user, when it could not hear anything now. */
  async inUse(): Promise<Pick<ServiceInfo, "id" | "name" | "where" | "host" | "price">> {
    const { chosen } = this.choices();
    if (!chosen) throw new UserError("Nothing is chosen yet that turns sound into text. Choose it in Settings, Providers.");
    const { preset, where } = this.allowed(chosen);
    if (preset.key && !(await this.keys.read(hostOf(preset)))) throw new UserError(`${preset.name} needs a key. See Settings, Providers.`);
    if (preset.start && !placeOf(preset) && !(await modelsAt(preset, undefined, 800))) throw new UserError(`${preset.start[0]} is not installed on this computer.`);
    return { id: chosen, name: preset.name, where, host: hostOf(preset), price: preset.price };
  }
  /** For a job: its name, how long a part can be, and whether the user has to say yes to this one first. */
  about(id: string): { name: string; by: string; outside: boolean; ownMayGo: boolean; times: boolean; most?: number } {
    const { preset, yes, where } = this.allowed(id);
    return { name: preset.name, by: `${preset.name}, ${preset.model}`, outside: where !== "mac", ownMayGo: where === "mac" || yes.own === true, times: yes.times ?? preset.format !== "json", most: preset.most };
  }

  /** Whether so many seconds still fit in this month. */
  fits(id: string, seconds: number): void {
    const { preset, yes, where } = this.allowed(id);
    if (where !== "outside") return;
    const hours = yes.hours ?? HOURS;
    const left = hours * 3600 - (this.choices().used[month()]?.[hostOf(preset)] ?? 0);
    const says = (time: number) => (time >= 5400 ? `${(time / 3600).toFixed(1)} hours` : `${Math.max(0, Math.round(time / 60))} minutes`);
    if (seconds > left) throw new UserError(`This needs ${says(seconds)}, and ${says(left)} are left of the ${hours} hours for ${preset.name} this month. You can raise that in Settings, Providers.`);
  }
  private count(preset: Preset, seconds: number): void {
    this.change(({ used }) => {
      const now = (used[month()] ??= {});
      now[hostOf(preset)] = Math.max(0, (now[hostOf(preset)] ?? 0) + seconds);
    });
  }

  /** Has one file heard, by the service that the user allowed. */
  async listen(id: string, file: string, seconds: number, over: AbortSignal): Promise<Piece[]> {
    const { preset, yes, where } = this.allowed(id);
    this.fits(id, seconds);
    const key = preset.key ? await this.keys.read(hostOf(preset)) : undefined;
    if (preset.key && !key) throw new UserError(`${preset.name} needs a key. See Settings, Providers.`);
    const place = placeOf(preset);
    if (where !== "outside") await this.servers.ready(id, preset, preset.start && place ? [place, ...preset.start.slice(1)] : undefined, over, yes.trusted);
    // Counted before, so that one that is cut off and may still cost something is not forgotten.
    if (where === "outside") this.count(preset, seconds);
    try {
      return await listen(preset, file, key, over);
    } catch (error) {
      if (where === "outside" && !over.aborted && error instanceof UserError && !(error instanceof Busy && error.unsure)) this.count(preset, -seconds);
      throw error;
    }
  }
  /** A job is done with it for now. */
  rest(id: string): void {
    const preset = this.all().presets.get(id);
    if (preset) this.servers.rest(id, preset);
  }

  /** Has the clip of five seconds heard that comes along, to see that it works. Gives what was heard. */
  async try(id: string): Promise<{ heard: string; times: boolean } | { other: string }> {
    try {
      const pieces = await this.listen(id, clip, 5, AbortSignal.timeout(180_000));
      const heard = pieces.map(({ text }) => text).join(" ").replace(/\s+/g, " ").slice(0, 200);
      if (!/frog/i.test(heard) || !/bread/i.test(heard)) throw new UserError(`It answered, but heard something else: “${heard}”. It should be: “The green frog sits by the pond, and seven ducks are looking for bread.”`);
      const times = pieces.some(({ at }) => at !== undefined);
      this.change(({ yes }) => { if (yes[id]) yes[id].times = times; });
      return { heard, times };
    } catch (error) {
      if (error instanceof NotKnown) return { other: error.message };
      throw error;
    } finally {
      this.rest(id);
    }
  }

  /** Those from before a crash that nobody needs now. */
  tidy(needed: string[]): void {
    for (const id of this.servers.running()) if (!needed.includes(id)) this.rest(id);
  }
  async close(): Promise<void> {
    const { presets } = this.all();
    await Promise.all(this.servers.running().filter((id) => presets.get(id)?.stop !== "never").map((id) => this.servers.stop(id)));
  }
}
