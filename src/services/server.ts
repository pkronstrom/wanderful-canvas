import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { UserError } from "../errors.ts";
import { environment } from "../programs.ts";
import { appDir, privateDir } from "../store/paths.ts";
import { Leftovers } from "../tools/leftovers.ts";
import { modelsAt } from "./client.ts";
import type { Preset } from "./preset.ts";

/** Seconds. `start`: loading a model can take a while. `idle`: so long a server that we started waits for more work. `end`: to put its things away. */
export const TIMES = { start: 120, idle: 300, end: 10 };
/** What of a preset counts here. A model that a plugin gives has it too. */
type Server = Pick<Preset, "name" | "url" | "model" | "stop">;

/** Something answers, but does not say that it has the model. The user can say that it is the right one. `said`: what it did say. */
export class NotKnown extends UserError {
  constructor(name: string, { url, model }: Server, readonly said: string) {
    super(`Something answers at ${new URL(url).host}, but it does not say that it has the model ${model}. It may be another program. If it is ${name}, say so in Settings, Providers.`);
  }
}
export const saidOf = (models: string[]) => JSON.stringify(models.toSorted().slice(0, 100));

/** Everything that a process has started, and what those have. Some of them can be in groups of their own. */
function below(pid: number): number[] {
  const all = Bun.spawnSync(["ps", "-axo", "pid=,ppid="]).stdout.toString().trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
  const found = [pid];
  for (const one of found) found.push(...all.filter(([, parent]) => parent === one).map(([id]) => id!));
  return found.slice(1);
}
const isThere = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const send = (pid: number, signal: "SIGTERM" | "SIGKILL") => {
  try {
    process.kill(pid, signal);
  } catch {}
};
/** Whether anybody listens there, also when it speaks something else. */
const isTaken = (url: string) => new Promise<boolean>((done) => {
  const { hostname, port } = new URL(url);
  const socket = connect({ host: hostname.replace(/^\[|\]$/g, ""), port: Number(port) || 80, timeout: 2000 });
  const end = (taken: boolean) => { socket.destroy(); done(taken); };
  socket.on("connect", () => end(true)).on("error", () => end(false)).on("timeout", () => end(false));
});

/** Starts servers when they are needed, and stops those, and only those, that it started. */
export class Servers {
  private dir: string;
  /** Also knows those from before, when the app was ended in the middle. */
  private ours: Leftovers;
  private timers = new Map<string, Timer>();
  private stopping = new Map<string, Promise<void>>();
  private starting = new Map<string, Promise<void>>();

  /** `folder`: where it notes what is running. Each kind of server has its own. */
  constructor(folder = "services-running", private times = TIMES) {
    this.dir = privateDir(join(appDir(), folder));
    this.ours = new Leftovers(this.dir);
  }

  private pidOf = (id: string) => this.ours.running().find((one) => one.id === fileOf(id))?.group;

  /** Resolves when the right one answers. `trusted`: what it said when the user said that it is the right one. `starts`: called when it is not there and has to be started. */
  async ready(id: string, preset: Server, line: string[] | undefined, over: AbortSignal, trusted?: string, starts = () => {}): Promise<void> {
    clearTimeout(this.timers.get(id));
    // Two that need the same one wait for the same start.
    const before = this.starting.get(id);
    if (before) await before.catch(() => {});
    const work = this.reach(id, preset, line, over, trusted, starts);
    this.starting.set(id, work);
    try {
      await work;
    } finally {
      if (this.starting.get(id) === work) this.starting.delete(id);
    }
  }
  private async reach(id: string, preset: Server, line: string[] | undefined, over: AbortSignal, trusted: string | undefined, starts: () => void): Promise<void> {
    // One that is just ending can still answer.
    await this.stopping.get(id);
    let models = await modelsAt(preset);
    if (!models && this.pidOf(id) !== undefined) {
      // Ours, and too busy to say anything. Without anybody at the address it is stuck, or from before a crash, and is started anew.
      if (await isTaken(preset.url)) return;
      await this.stop(id);
    }
    if (!models) {
      if (!line) throw new UserError(`${preset.name} does not answer at ${new URL(preset.url).host}. Start it, and try again.`);
      if (await isTaken(preset.url)) throw new UserError(`Another program is at ${new URL(preset.url).host}, where ${preset.name} should be.`);
      starts();
      models = await this.start(id, preset, line, over);
    }
    if (models.includes(preset.model)) return;
    // Ours may name a model only once it was used.
    if (!models.length && this.pidOf(id) !== undefined) return;
    if (trusted !== saidOf(models)) throw new NotKnown(preset.name, preset, saidOf(models));
  }

  private async start(id: string, preset: Server, line: string[], over: AbortSignal): Promise<string[]> {
    // A folder of its own, because some write beside where they are started.
    const dir = privateDir(join(this.dir, `${fileOf(id)}.folder`));
    const log = openSync(join(dir, "output.txt"), "w", 0o600);
    const child = spawn(line[0]!, line.slice(1), { cwd: dir, env: environment(), shell: false, detached: true, stdio: ["ignore", log, log] });
    closeSync(log);
    let gone = false;
    child.on("exit", () => (gone = true)).on("error", () => (gone = true));
    child.unref();
    if (child.pid) this.ours.note(fileOf(id), line.join(" "), child.pid);
    try {
      for (const end = Date.now() + this.times.start * 1000; Date.now() < end; await Bun.sleep(300)) {
        if (over.aborted) throw new UserError("Stopped.");
        if (gone) throw new UserError(`${preset.name} did not start. ${lastOf(join(dir, "output.txt"))}`.trim());
        const models = await modelsAt(preset, undefined, 1000);
        // The answer is only worth something from one that is still there: another program can have been faster.
        if (models && !gone) return models;
      }
      throw new UserError(`${preset.name} was started, but did not answer.`);
    } catch (error) {
      await this.stop(id);
      throw error;
    }
  }

  /** Nothing needs it for now. */
  rest(id: string, preset: Pick<Server, "stop">): void {
    clearTimeout(this.timers.get(id));
    if (preset.stop === "never" || this.pidOf(id) === undefined) return;
    const timer = setTimeout(() => void this.stop(id).catch((error) => console.error("service", error)), this.times.idle * 1000);
    timer.unref();
    this.timers.set(id, timer);
  }

  /** Asks it to end, so that it can end what it started itself. What is still there after that is ended. */
  stop(id: string): Promise<void> {
    const work = this.stopping.get(id) ?? this.end(id).finally(() => this.stopping.delete(id));
    this.stopping.set(id, work);
    return work;
  }
  private async end(id: string): Promise<void> {
    clearTimeout(this.timers.get(id));
    const pid = this.pidOf(id);
    if (pid !== undefined) {
      const all = [...below(pid), pid];
      send(pid, "SIGTERM");
      for (let at = 0; at < this.times.end * 10 && isThere(pid); at++) await Bun.sleep(100);
      for (const one of all) if (isThere(one)) send(one, "SIGKILL");
      this.ours.end(fileOf(id));
    }
    this.ours.release(fileOf(id));
  }
  /** Resolves when those that are just ending are gone, with everything that they started. */
  settled = (): Promise<unknown> => Promise.all(this.stopping.values());
  /** Those that we started and that are still there. */
  running = (): string[] => this.ours.running().map(({ id }) => id.replace(".", "/"));
}

/** Own presets are "own/name", and a slash cannot be in the name of a file. */
const fileOf = (id: string) => id.replace("/", ".");
function lastOf(file: string): string {
  try {
    const lines = readFileSync(file, "utf8").replace(/\u001b\[[\d;]*m/g, "").trim().split("\n");
    return `It said: ${lines.at(-1)!.trim().slice(0, 200)}`;
  } catch {
    return "";
  }
}
