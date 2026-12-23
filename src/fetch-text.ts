import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { Started, TextAsk, TextNow, TextWanted } from "./engine/fetch-text.ts";
import { UserError } from "./errors.ts";
import { nameFor } from "./names.ts";
import { goesTo, hearingSays, isGoing, isUnheard, lengthOf } from "./says.ts";
import { Plugins } from "./plugins.ts";
import type { Jobs, Source } from "./services/jobs.ts";
import type { Hearing, Item, ServiceWhere } from "./shared.ts";
import { NO_VIDEO, videoOf } from "./video.ts";
import { isPublic } from "./web.ts";

/** What can turn the sound of a project's boxes into text, and whether links can be read. */
export type Hears = {
  /** Which service would hear it, and whether an own recording needs a yes first. Throws, with words for the user, when it could not work. */
  offer(from: Source, length?: number): Promise<{ id: string; name: string; where: ServiceWhere; host: string; price?: number; own: boolean }>;
  start(item: string, name: string, from: Source, service: string, own: boolean): { ask?: string };
  stop(item: string): Promise<void>;
  state(item: string): Hearing | undefined;
  /** Why nothing could be read at an address, when that is known before anybody is asked. */
  unreadable(address: string): string | undefined;
};
/** The boxes of a project, as far as this needs them. */
export type Boxes = {
  /** Those that one conversation may see, its own canvas first. */
  seen(me: string): Item[];
  get(id: string): Item | undefined;
  add(me: string, id: string, address: string): Promise<void>;
  read(id: string): void;
  isRead(id: string): boolean;
  soundOf(id: string): { title: string; from: Source };
};

/** The jobs of the app for one project. They are asked for each time, because a project can be open before they are there. */
export function hearsWith(jobs: () => Jobs | undefined, project: string): Hears {
  const there = () => {
    const all = jobs();
    if (!all) throw new UserError("Sound cannot become text here.");
    return all;
  };
  return {
    offer: async (from, length) => there().offer(from, length),
    start: (item, name, from, service, own) => there().start(project, item, name, from, service, own),
    stop: async (item) => jobs()?.stop(project, item),
    state: (item) => jobs()?.hearing(project, item),
    unreadable: (address) => (videoOf(address) && !new Plugins().reader(address) ? NO_VIDEO : undefined),
  };
}

/** An address with more characters may not fit in the question. */
const LONG = 400;
const NOTHING_MORE = "Nothing was fetched: what can be had of it is here already.";
/** After these the agent goes on by itself, so it has to know what it does not have. */
const WITHOUT_IT = "Go on without it, say that it was not read, and do not ask for it again unless the user wants that.";

/** Words that may be those of a plugin or a server. */
const quote = (problem: string) => `“${nameFor(problem).slice(0, 300)}”`;

/** The address of a page on the web as the user is shown it, or why it is none. */
function webAddress(wanted: string): { address: string } | { refuse: string } {
  const url = URL.parse(wanted);
  if (!url || !/^https?:$/.test(url.protocol) || url.href.length > 4000) return { refuse: "This is not a web address." };
  if (url.username || url.password) return { refuse: "An address with a name or a password in it is not read." };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || (isIP(host) && !isPublic(host))) return { refuse: "This address is not on the public web, so it cannot be read." };
  return { address: url.href };
}

/** Texts that agents ask for: of a link that nobody read, and of sound. The user says yes to each one. */
export class Texts {
  /** Links that were read since the start. After a restart, one that was cut off is read again. */
  private tried = new Set<string>();
  constructor(private boxes: Boxes, private hears: Hears) {}

  /** What a conversation wants the text of. `more`: also what is said, when the rest is here. `call`: the box that is made for an address follows from it, so there is only one after a crash. */
  async wanted(me: string, call: string, id: string, more: boolean): Promise<TextWanted> {
    const wanted = id.trim();
    if (!/^https?:/i.test(wanted)) {
      const found = this.boxes.seen(me).filter((one) => wanted.length >= 4 && one.id.toLowerCase().startsWith(wanted.toLowerCase()));
      // A conversation, or nothing that is there: canvas_open says that itself.
      return found.length === 1 ? this.of(found[0]!, more) : { open: id };
    }
    const web = webAddress(wanted);
    if ("refuse" in web) return web;
    const { address } = web;
    const there = this.boxes.seen(me).find((one) => one.kind === "link" && one.text === address);
    if (there) return this.of(there, more);
    return this.link(address, address, async () => {
      const id = boxFor(me, call);
      await this.boxes.add(me, id, address);
      return id;
    });
  }

  private async of(item: Item, more: boolean): Promise<TextWanted> {
    const box = { id: item.id, title: item.title };
    if (this.boxes.isRead(item.id)) return { box, going: { box: item.id, sound: false, mine: false } };
    if (isGoing(this.hears.state(item.id))) return { box, going: { box: item.id, sound: true, mine: false } };
    if (item.kind === "link" && !item.file) return this.link(item.text, item.title, async () => item.id, box);
    if (!more) return { open: item.id };
    if (!isUnheard(item)) return { open: item.id, note: NOTHING_MORE };
    return this.sound(item, box);
  }

  private link(address: string, title: string, box: () => Promise<string>, there?: { id: string; title: string }): TextWanted {
    const refuse = this.hears.unreadable(address);
    if (refuse) return { refuse };
    // All of the address: it can carry words out. A long one has to be scrolled, and not every screen shows that.
    const about = [address.length > LONG && `It has ${address.length} characters. Look at all of them: an address can carry words to that site.`, !there && "It also goes on the canvas, as a box."].filter(Boolean).join(" ");
    const asks: TextAsk[] = [{ reason: "Read this web address", subject: address, about: about || undefined, of: address }];
    return { box: there, title, asks, address, start: async () => {
      const id = await box();
      this.tried.add(id);
      this.boxes.read(id);
      return { box: id, sound: false, mine: true };
    } };
  }

  private async sound(item: Item, box: { id: string; title: string }): Promise<TextWanted> {
    const { title, from } = this.boxes.soundOf(item.id);
    const length = item.sound?.length;
    let service: Awaited<ReturnType<Hears["offer"]>>;
    try {
      service = await this.hears.offer(from, length);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      return { refuse: `What is said in it cannot be written down now: ${error.message} Tell the user. Until then, do not say what is said there.` };
    }
    const subject = nameFor(title);
    const about = [length !== undefined && lengthOf(length), goesTo(service), item.sound?.host && `The sound is at ${item.sound.host}`].filter(Boolean).join(". ");
    // A yes is for this sound and this service. With another of either, the user is asked again.
    const of = JSON.stringify([item.id, from, service.id, service.host]);
    const asks: TextAsk[] = [{ reason: `Transcribe this with ${service.name}`, subject, about: `${about}.`, of }];
    if (service.own) asks.push({ reason: `Send your own recording to ${service.name}`, subject, about: `${goesTo(service)}. From now on, your other recordings would go there too when you press Transcribe or say yes to an agent.`, of: `own ${of}` });
    return { box, title, asks, start: async () => {
      const { ask } = this.hears.start(item.id, title, from, service.id, service.own);
      if (ask) throw new UserError(ask);
      return { box: item.id, sound: true, mine: true };
    } };
  }

  /** How far something is that was started, also before a restart. */
  now({ box, sound }: Started): TextNow {
    const item = this.boxes.get(box);
    if (!item || item.removed) return { ended: `The box was removed. ${WITHOUT_IT}` };
    return sound ? this.heard(item) : this.read(item);
  }
  private heard(item: Item): TextNow {
    const hearing = this.hears.state(item.id);
    if (isGoing(hearing)) return { note: hearingSays(hearing) };
    if (!isUnheard(item)) return { done: { box: item.id } };
    if (hearing?.state === "failed") return { ended: `What is said in it could not be written down: ${quote(hearing.problem ?? "It did not work.")} ${WITHOUT_IT}` };
    return { ended: `The user stopped this before what is said was written down. ${WITHOUT_IT}` };
  }
  private read(item: Item): TextNow {
    const going = { note: `Reading ${URL.parse(item.text)?.hostname ?? "the page"}` };
    if (this.boxes.isRead(item.id)) return going;
    const problem = item.reading?.problem && quote(item.reading.problem);
    if (item.file) return { done: { box: item.id, ...(problem && { note: `A part did not work: ${problem}` }) } };
    if (problem) return { ended: `It could not be read: ${problem} ${WITHOUT_IT}` };
    if (this.tried.has(item.id)) return { ended: `No text was found at this address. ${WITHOUT_IT}` };
    this.tried.add(item.id);
    this.boxes.read(item.id);
    return going;
  }

  stop = (box: string): Promise<void> => this.hears.stop(box);
}

const boxFor = (me: string, call: string) => {
  const hash = createHash("sha256").update(`text ${me} ${call}`).digest("hex");
  return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join("-");
};
