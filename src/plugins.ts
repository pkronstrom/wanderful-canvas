import { closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "./errors.ts";
import { imageType } from "./items.ts";
import type { PluginInfo } from "./shared.ts";
import { appDir, privateDir } from "./store/paths.ts";

/** One thing a plugin may ask for from the web. `address` has {gaps} that the plugin fills, and {key}, which only we fill. */
type Want = { why: string; learns: string; address?: string; /** Least time between two, in milliseconds. */ every: number };
type Manifest = { id: string; name: string; version: string; description: string; opens: string[]; create?: { label: string; name: string; text: string }; wants: Record<string, Want> };
/** What the user chose. Kept outside the plugin, which can be replaced. */
type Choice = { enabled: boolean; wants: Record<string, { on: boolean; address?: string; key?: string }> };

const ID = /^[a-z][a-z0-9-]{1,40}$/;
const MAX_CODE = 3_000_000;
const MAX_ANSWER = 3_000_000;
const MAX_KEPT = 300;
/** Bigger answers are not remembered. */
const MAX_KEEP = 200_000;

const words = (value: unknown, what: string, most = 300): string => {
  if (typeof value !== "string" || !value.trim() || value.length > most) throw new UserError(`This plugin's ${what} is missing or too long.`);
  return value.trim();
};
/** The computer in an address stands before any gap, so nothing that is filled in can change it. */
export function checkAddress(address: string, open = false): string {
  const start = /^https?:\/\/[^/{}\s?#@\\]+\//.exec(address)?.[0];
  if (!start || !URL.canParse(address.replace(/\{\w+\}/g, "x"))) throw new UserError("This address does not work. It starts with https://, a name and a slash.");
  if (!open && !start.startsWith("https://")) throw new UserError("A plugin's own addresses start with https://.");
  return address;
}

function readManifest(text: string): Manifest {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new UserError("plugin.json could not be read.");
  }
  if (raw.api !== 1) throw new UserError("This plugin is made for another version of Wanderful.");
  if (typeof raw.id !== "string" || !ID.test(raw.id)) throw new UserError("This plugin's id does not work.");
  const opens = Array.isArray(raw.opens) ? raw.opens.filter((one): one is string => typeof one === "string" && /^(\.[a-z0-9-]{1,20}){1,3}$/.test(one)) : [];
  // Those have a meaning of their own here.
  if (!opens.length || opens.some((one) => /\.(md|markdown|html?|svg|pdf|png|jpe?g|gif|webp|csv|tsv|tab|txt)$|\.env(\.|$)/.test(one))) throw new UserError("This plugin does not say which files it opens, or takes files that Wanderful opens itself.");
  const create = raw.create as Record<string, unknown> | undefined;
  if (create && !opens.some((one) => String(create.name).toLowerCase().endsWith(one) && !/[/\p{Cc}\u2028\u2029]/u.test(String(create.name)))) throw new UserError("This plugin makes files that it does not open.");
  return {
    id: raw.id, name: words(raw.name, "name", 60), version: words(raw.version, "version", 30), description: words(raw.description, "description"), opens,
    create: create && { label: words(create.label, "label", 40), name: words(create.name, "file name", 80), text: words(create.text, "first text", 5000) },
    wants: Object.fromEntries(Object.entries((raw.wants ?? {}) as Record<string, Record<string, unknown>>).slice(0, 10).map(([name, want]) => {
      if (!/^[a-z]{1,20}$/.test(name)) throw new UserError("This plugin asks for something without a proper name.");
      return [name, { why: words(want.why, "reason"), learns: words(want.learns, "privacy note"), address: want.address === undefined ? undefined : checkAddress(words(want.address, "address", 500)), every: Math.min(60_000, Math.max(0, Number(want.every) || 0)) }];
    })),
  };
}

/** A file of a plugin, not by way of a link to somewhere else. */
function readPart(dir: string, name: string): string | undefined {
  let file: number;
  try {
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

export type Load = (url: string, stop: AbortSignal) => Promise<Response>;
const load: Load = (url, signal) => fetch(url, { signal, redirect: "error", headers: { "user-agent": "Wanderful", accept: "application/json, image/*" } });

/** Plugins that the user installed. They are copied, start switched off, and reach only what was allowed, through `ask`. */
export class Plugins {
  static load = load;
  private dir = join(appDir(), "plugins");
  private file = join(appDir(), "plugins.json");
  private kept = new Map<string, Answer>();
  private queues = new Map<string, { last: Promise<void>; waiting: number }>();

  private choices(): Record<string, Choice> {
    try {
      return JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      return {};
    }
  }
  private keep(id: string, choice: Choice | undefined): void {
    const all = this.choices();
    if (choice) all[id] = choice;
    else delete all[id];
    writeFileSync(`${this.file}.new`, JSON.stringify(all, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }
  private manifest(id: string): Manifest {
    const text = ID.test(id) ? readPart(join(this.dir, id), "plugin.json") : undefined;
    if (text === undefined) throw new UserError("This plugin is not installed.");
    return readManifest(text);
  }

  list(): PluginInfo[] {
    const choices = this.choices();
    const ids = existsSync(this.dir) ? readdirSync(this.dir).filter((name) => ID.test(name)).sort() : [];
    return ids.flatMap((id) => {
      try {
        const { wants, ...rest } = this.manifest(id);
        const choice = choices[id];
        return [{ ...rest, id, enabled: choice?.enabled === true, wants: Object.entries(wants).map(([name, { why, learns, address }]) => {
          const mine = choice?.wants[name];
          const at = mine?.address ?? address;
          return { name, why, learns, address: at, needsKey: !!at?.includes("{key}"), hasKey: !!mine?.key, on: mine?.on === true };
        }) }];
      } catch (error) {
        if (error instanceof UserError) return [];
        throw error;
      }
    });
  }

  /** Copies a plugin from a folder. A newer version keeps what was allowed, as long as it asks for the same and opens the same files. */
  add(folder: string): PluginInfo {
    const text = readPart(folder, "plugin.json");
    if (text === undefined) throw new UserError("There is no plugin.json in this folder.");
    const manifest = readManifest(text);
    const script = readPart(folder, "main.js");
    if (!script) throw new UserError("There is no main.js in this folder. It may have to be built first.");
    const style = readPart(folder, "main.css") ?? "";
    const before = this.list().some((one) => one.id === manifest.id) ? this.manifest(manifest.id) : undefined;
    const to = join(privateDir(this.dir), manifest.id);
    const fresh = join(this.dir, `.${manifest.id}.new`);
    rmSync(fresh, { recursive: true, force: true });
    mkdirSync(fresh, { mode: 0o700 });
    for (const [name, words] of [["plugin.json", text], ["main.js", script], ["main.css", style]] as const) writeFileSync(join(fresh, name), words, { mode: 0o600 });
    const old = this.choices()[manifest.id];
    const same = (name: string) => JSON.stringify(before?.wants[name]) === JSON.stringify(manifest.wants[name]);
    this.keep(manifest.id, { enabled: !!before && old?.enabled === true && JSON.stringify(before.opens) === JSON.stringify(manifest.opens), wants: Object.fromEntries(Object.entries(old?.wants ?? {}).filter(([name]) => before && manifest.wants[name] && same(name))) });
    // What is allowed goes first, so newer code never runs with what was allowed to the older.
    rmSync(to, { recursive: true, force: true });
    renameSync(fresh, to);
    return this.list().find((one) => one.id === manifest.id)!;
  }

  remove(id: string): void {
    this.manifest(id);
    rmSync(join(this.dir, id), { recursive: true, force: true });
    this.keep(id, undefined);
  }

  /** `key`: an empty one takes it away, none leaves it. */
  choose(id: string, wanted: { enabled?: boolean; want?: { name: string; on?: boolean; address?: string; key?: string } }): void {
    const manifest = this.manifest(id);
    const choice = this.choices()[id] ?? { enabled: false, wants: {} };
    if (wanted.enabled !== undefined) choice.enabled = wanted.enabled;
    if (wanted.want) {
      const { name, on, address, key } = wanted.want;
      const known = Object.hasOwn(manifest.wants, name) ? manifest.wants[name]! : undefined;
      if (!known) throw new UserError("This plugin does not ask for that.");
      const mine = choice.wants[name] ?? { on: false };
      if (address !== undefined) {
        const next = !address.trim() || address.trim() === known.address ? undefined : checkAddress(address.trim(), true);
        // A key is for the provider it was given for.
        if (hostOf(next ?? known.address) !== hostOf(mine.address ?? known.address)) mine.key = undefined;
        mine.address = next;
      }
      if (key !== undefined) mine.key = key.trim() || undefined;
      if (on !== undefined) mine.on = on;
      if (mine.on && !(mine.address ?? known.address)) throw new UserError("This needs the address of a service first.");
      choice.wants[name] = mine;
    }
    this.keep(id, choice);
  }

  /** The page that goes into the sealed frame. */
  page(id: string): string {
    if (!this.list().find((one) => one.id === id)?.enabled) throw new UserError("This plugin is switched off.");
    const [script, style] = [readPart(join(this.dir, id), "main.js") ?? "", readPart(join(this.dir, id), "main.css") ?? ""];
    // Neither may end its own element early.
    return `<!doctype html><meta charset="utf-8"><style>${style.replace(/<\/style/gi, "<\\/style")}</style><body><script>${script.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--")}</script>`;
  }

  /** Gets one thing for a plugin: only from an address that the user allowed, with these values in its gaps. */
  async ask(id: string, name: string, values: Record<string, unknown>): Promise<Answer> {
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
    const template = mine?.address ?? want?.address;
    if (!want || !choice?.enabled || !mine?.on || !template) throw new UserError("This plugin may not do that. See Settings, Plugins.");
    const url = template.replace(/\{(\w+)\}/g, (_, gap: string) => {
      const value = gap === "key" ? (mine.key ?? "") : Object.hasOwn(values, gap) ? String(values[gap]) : "";
      if (!value) throw new UserError(gap === "key" ? "This service needs a key. See Settings, Plugins." : `“${gap}” is missing.`);
      // Dots alone would climb up the path.
      if (value.length > 2000 || /^\.+$/.test(value)) throw new UserError(`“${gap}” does not work.`);
      return encodeURIComponent(value);
    });
    return { url, every: want.every };
  }

  /** Keeps the pause that a provider asks for. */
  private async turn(who: string, every: number): Promise<void> {
    if (!every) return;
    const queue = this.queues.get(who) ?? { last: Promise.resolve(), waiting: 0 };
    this.queues.set(who, queue);
    if (queue.waiting >= 100) throw new UserError("Too much at once. Try again in a moment.");
    queue.waiting++;
    const mine = queue.last;
    queue.last = mine.then(() => Bun.sleep(every));
    await mine;
    queue.waiting--;
  }
}

const hostOf = (address: string | undefined) => (address && URL.canParse(address.replace(/\{\w+\}/g, "x")) ? new URL(address.replace(/\{\w+\}/g, "x")).host : undefined);

type Answer = { json: unknown } | { mime: string; data: string };
async function get(url: string): Promise<Answer> {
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
