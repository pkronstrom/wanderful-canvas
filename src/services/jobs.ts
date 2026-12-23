import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { UserError } from "../errors.ts";
import type { Hearing } from "../shared.ts";
import { appDir, privateDir } from "../store/paths.ts";
import { Busy } from "./client.ts";
import { cut, cutsFor, ffmpeg, partFor, prepare } from "./cut.ts";
import type { Services } from "./services.ts";
import { type Heard, written } from "./text.ts";

/** What a box has: a file of its own, or sound that a plugin can find behind its link. */
export type Source = { kind: "file"; hash: string } | { kind: "link"; address: string; plugin: string; want: string; values: Record<string, string> };
/** The projects, as far as a job knows them. */
export type Place = {
  /** Whether the box is still there. */
  has(project: string, item: string): Promise<boolean>;
  /** Puts what is said in the box. */
  keep(project: string, item: string, from: Source, said: string): Promise<void>;
  /** There is something new to show about it. */
  tell(project: string, item: string): void;
  /** Throws, with words for the user, when nobody is allowed to get this sound. */
  check(from: Source): void;
  /** Gets the sound into the folder, and gives the name of the file. `tell`: from where, and how much of it is here. */
  fetch(project: string, from: Source, dir: string, over: AbortSignal, tell: (from?: string, done?: number) => void): Promise<string>;
};

type Part = { file: string; at: number; length: number; by?: string; pieces?: Heard["pieces"] };
/** Kept in a file, so that nothing is done or paid twice after a restart. `parts`: once the sound was cut. */
type Job = { project: string; item: string; service: string; name: string; from: Source; state: "waiting" | "working" | "stopped" | "failed"; problem?: string; parts?: Part[]; changed: number };

/** Milliseconds. `keeps`: so long one that did not end can go on. `waits`: before it asks a busy service again. */
export const WAITS = { keeps: 24 * 3600_000, waits: [2000, 10_000, 30_000], longest: 90_000 };
const CLOSING = "closing";

/** Turns the sound of boxes into text, one after the other. The app has one of these for all projects. */
export class Jobs {
  private dir = privateDir(join(appDir(), "sound"));
  private jobs = new Map<string, Job>();
  private now?: { id: string; over: AbortController; show: Pick<Hearing, "state" | "from" | "done">; ended: Promise<void> };
  private closed = false;
  private timer: Timer;

  constructor(private services: Services, private place: Place) {
    for (const id of readdirSync(this.dir)) {
      try {
        this.jobs.set(id, JSON.parse(readFileSync(join(this.dir, id, "job.json"), "utf8")));
      } catch {
        rmSync(join(this.dir, id), { recursive: true, force: true }); // ended before anything was written down
      }
    }
    this.tidy();
    this.timer = setInterval(() => this.tidy(), 3600_000);
    this.timer.unref();
  }

  /** Goes on with what was in the middle. The user had said yes to those. */
  resume(): void {
    this.services.tidy([...this.jobs.values()].filter(({ state }) => state === "waiting" || state === "working").map(({ service }) => service));
    for (const [id, job] of this.jobs) if (job.state === "working") this.save(id, { ...job, state: "waiting" });
    this.next();
  }

  /** What a question about this sound has to say, for an agent that asks for its text. Throws when it could not work. `length`: in seconds, when it is known. */
  async offer(from: Source, length = 1): Promise<Awaited<ReturnType<Services["inUse"]>> & { own: boolean }> {
    const service = await this.services.inUse();
    ffmpeg();
    this.place.check(from);
    this.services.fits(service.id, length);
    return { ...service, own: from.kind === "file" && !this.services.about(service.id).ownMayGo };
  }

  /**
   * The user pressed the button that names this service. `own`: yes, also a recording of the user's own may go out. Without that, and when it
   * is needed, nothing happens and the question comes back.
   */
  start(project: string, item: string, name: string, from: Source, service: string, own = false): { ask?: string } {
    const { name: called, outside, ownMayGo } = this.services.about(service);
    ffmpeg();
    this.place.check(from);
    if (from.kind === "file" && outside && !ownMayGo) {
      if (!own) return { ask: `“${name}” is your own recording. It would be sent to ${called}. From now on, your other recordings would go there too when you press Transcribe or say yes to an agent.` };
      this.services.allowOwn(service);
    }
    const id = idOf(project, item);
    const old = this.jobs.get(id);
    if (old && (old.state === "waiting" || old.state === "working")) return {};
    const same = old && JSON.stringify(old.from) === JSON.stringify(from) && !!old.parts?.every((one) => one.pieces || existsSync(join(this.dir, id, one.file)));
    if (old && !same) this.forget(id);
    this.save(id, { project, item, name, from, service, state: "waiting", parts: same ? old.parts : undefined, changed: Date.now() });
    this.next();
    return {};
  }

  /** What was done is kept for a day, so that it can go on. */
  async stop(project: string, item: string): Promise<void> {
    const id = idOf(project, item);
    const job = this.jobs.get(id);
    if (this.now?.id === id) {
      const { ended, over } = this.now;
      over.abort();
      await ended;
    } else if (job?.state === "waiting") this.save(id, { ...job, state: "stopped" });
  }
  /** Forgets it, with all that was heard. */
  async drop(project: string, item: string): Promise<void> {
    await this.stop(project, item);
    this.forget(idOf(project, item));
    this.place.tell(project, item);
  }

  /** For the box. */
  hearing(project: string, item: string): Hearing | undefined {
    const id = idOf(project, item);
    const job = this.jobs.get(id);
    if (!job) return undefined;
    const parts = job.parts ?? [];
    const all = parts.reduce((sum, { length }) => sum + length, 0);
    const heard = all ? parts.reduce((sum, { length, pieces }) => sum + (pieces ? length : 0), 0) / all : 0;
    const by = this.nameOf(job.service);
    if (job.state === "stopped" || job.state === "failed") return { state: job.state, by, problem: job.problem, done: heard };
    return this.now?.id === id ? { by, ...this.now.show, ...(parts.length && { done: heard }) } : { state: "waiting", by };
  }
  itemsOf = (project: string): string[] => [...this.jobs.values()].filter((one) => one.project === project).map(({ item }) => item);

  /** What is in the middle goes on after the next start. */
  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.timer);
    this.now?.over.abort(CLOSING);
    await this.now?.ended;
  }

  private nameOf(service: string): string {
    try {
      return this.services.about(service).name;
    } catch {
      return "the service";
    }
  }
  private save(id: string, job: Job): void {
    this.jobs.set(id, job);
    const file = join(privateDir(join(this.dir, id)), "job.json");
    writeFileSync(`${file}.new`, JSON.stringify(job), { mode: 0o600 });
    renameSync(`${file}.new`, file);
    this.place.tell(job.project, job.item);
  }
  private forget(id: string): void {
    this.jobs.delete(id);
    rmSync(join(this.dir, id), { recursive: true, force: true });
  }
  /** Sound does not stay here for nothing. */
  private tidy(): void {
    for (const [id, job] of this.jobs) {
      if ((job.state !== "stopped" && job.state !== "failed") || Date.now() - job.changed < WAITS.keeps) continue;
      this.forget(id);
      this.place.tell(job.project, job.item);
    }
  }

  private next(): void {
    if (this.now || this.closed) return;
    const [id, job] = [...this.jobs].filter(([, one]) => one.state === "waiting").sort(([, a], [, b]) => a.changed - b.changed)[0] ?? [];
    if (!id || !job) return;
    const over = new AbortController();
    const ended = this.run(id, { ...job, state: "working" }, over.signal).finally(() => {
      this.now = undefined;
      const left = this.jobs.get(id);
      if (left) this.place.tell(left.project, left.item);
      this.next();
    });
    this.now = { id, over, show: { state: "getting" }, ended };
  }

  private async run(id: string, job: Job, over: AbortSignal): Promise<void> {
    // Not in the middle of what started it.
    await Bun.sleep(0);
    try {
      this.save(id, job);
      const parts = job.parts ?? await this.parts(id, job, over);
      await this.listen(id, { ...job, parts }, over);
      const heard = this.jobs.get(id)!.parts!.map(({ at, length, by, pieces }): Heard => ({ at, length, by: by!, pieces: pieces! }));
      await this.place.keep(job.project, job.item, job.from, written(heard, new Date().toLocaleDateString("sv-SE")));
      this.forget(id);
      this.place.tell(job.project, job.item);
    } catch (error) {
      const now = this.jobs.get(id) ?? job;
      // It stays as it is, and goes on after the next start.
      if (over.reason === CLOSING) return;
      if (over.aborted) return this.save(id, { ...now, state: "stopped", changed: Date.now() });
      if (!(error instanceof UserError)) console.error("sound", error);
      this.save(id, { ...now, state: "failed", problem: error instanceof UserError ? error.message : "The sound could not be turned into text.", changed: Date.now() });
    } finally {
      this.services.rest(job.service);
    }
  }
  private show(id: string, { project, item }: Job, show: Pick<Hearing, "state" | "from" | "done">): void {
    // Small steps of one thing would only make the page work.
    const before = this.now?.id === id ? this.now.show : undefined;
    if (!before || (before.state === show.state && before.from === show.from && Math.floor((before.done ?? -1) * 50) === Math.floor((show.done ?? -1) * 50))) return;
    this.now!.show = show;
    this.place.tell(project, item);
  }

  /** Gets the sound, and cuts it. The sound itself is gone right after that. */
  private async parts(id: string, job: Job, over: AbortSignal): Promise<Part[]> {
    const dir = join(this.dir, id, "sound");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { mode: 0o700 });
    this.show(id, job, { state: "getting" });
    const file = await this.place.fetch(job.project, job.from, dir, over, (from, done) => this.show(id, job, { state: "getting", from, done }));
    this.show(id, job, { state: "preparing" });
    const { length, silences } = await prepare(dir, basename(file), over, (done) => this.show(id, job, { state: "preparing", done }));
    rmSync(join(dir, basename(file)), { force: true });
    // Before anything is sent, so that nobody pays for a half.
    this.services.fits(job.service, length);
    const { times, most } = this.services.about(job.service);
    const parts = (await cut(dir, length, cutsFor(length, silences, partFor(times, most)), over)).map((one) => ({ ...one, file: join("sound", one.file) }));
    this.save(id, { ...job, parts });
    return parts;
  }

  private async listen(id: string, job: Job & { parts: Part[] }, over: AbortSignal): Promise<void> {
    let parts = job.parts;
    const left = () => parts.filter((one) => !one.pieces);
    this.services.fits(job.service, left().reduce((sum, { length }) => sum + length, 0));
    this.show(id, job, { state: "listening" });
    for (const part of left()) {
      if (!await this.place.has(job.project, job.item)) throw new UserError("The box was removed.");
      const { by } = this.services.about(job.service);
      const pieces = await this.patient(() => this.services.listen(job.service, join(this.dir, id, part.file), part.length, over), over);
      parts = parts.map((one) => (one === part ? { ...one, by, pieces } : one));
      this.save(id, { ...job, parts });
      rmSync(join(this.dir, id, part.file), { force: true });
    }
  }
  /** Asks a busy service again, a few times. */
  private async patient<T>(work: () => Promise<T>, over: AbortSignal): Promise<T> {
    for (const wait of [...WAITS.waits, undefined]) {
      try {
        return await work();
      } catch (error) {
        if (!(error instanceof Busy) || wait === undefined || over.aborted) throw error;
        const time = error.wait === undefined ? wait : error.wait * 1000;
        if (time > WAITS.longest) throw error;
        await new Promise<void>((done) => { const timer = setTimeout(done, time); over.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true }); });
        if (over.aborted) throw error;
      }
    }
    throw new Error("unreachable");
  }
}

/** One for each box. */
const idOf = (project: string, item: string) => createHash("sha256").update(`${project} ${item}`).digest("hex").slice(0, 32);
