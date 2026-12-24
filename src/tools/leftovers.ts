import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateDir } from "../store/paths.ts";

export type Leftover = { id: string; command: string; group: number; started: string };
type Process = { pid: number; parent: number; group: number; started: string };
/** `known`: for a program that we started ourselves, it and what it has started, each as `lineOf` writes it. Those can be in groups of their own, and outlive it. */
type Noted = { group: number; started: string; known: string[] };
const lineOf = ({ pid, started }: Pick<Process, "pid" | "started">) => `${pid} ${started}`;

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** Changes at every start of the computer. Process numbers from before then mean nothing. */
const BOOT = (() => {
  try {
    if (process.platform === "linux") return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    return Bun.spawnSync(["/usr/sbin/sysctl", "-n", "kern.bootsessionuuid"]).stdout.toString().trim();
  } catch {
    return "";
  }
})();

/**
 * Remembers which commands may still be running. A command keeps going when we are killed, so each one writes its
 * process group and start time to a file before it does anything else.
 */
export class Leftovers {
  constructor(private dir: string) {
    privateDir(dir);
  }

  /** `runs`, which is `command` or a limited form of it, with a first line that records the shell running it. The engine makes that shell a group leader. */
  wrap(id: string, command: string, runs: string): string {
    const file = join(this.dir, id);
    writeFileSync(`${file}.cmd`, command, { mode: 0o600 });
    // Written aside and renamed, so a half-written record is never read. If it cannot be written, nothing runs.
    return `{ printf '%s\\n' "$$"; LC_ALL=C ps -o lstart= -p "$$"; echo ${quote(BOOT)}; } > ${quote(`${file}.tmp`)} && mv ${quote(`${file}.tmp`)} ${quote(`${file}.pid`)} || exit 125\n${runs}`;
  }

  /** The same for a program that we started ourselves, as the leader of its group. */
  note(id: string, command: string, pid: number): void {
    const { stdout } = Bun.spawnSync(["ps", "-o", "lstart=", "-p", String(pid)], { env: { ...process.env, LC_ALL: "C" } });
    writeFileSync(join(this.dir, `${id}.cmd`), command, { mode: 0o600 });
    const started = stdout.toString().trim();
    writeFileSync(this.file(id), [pid, started, BOOT, lineOf({ pid, started }), ""].join("\n"), { mode: 0o600 });
  }

  /** The record of one from this start of the computer. */
  private read(id: string): Noted | undefined {
    const [group, started = "", boot, ...known] = (existsSync(this.file(id)) ? readFileSync(this.file(id), "utf8") : "").split("\n").map((line) => line.trim().split(/\s+/).join(" "));
    return boot === BOOT ? { group: Number(group), started, known: known.filter(Boolean) } : undefined;
  }
  private file = (id: string) => join(this.dir, `${id}.pid`);

  /**
   * Every process of one from `note` that is there now, and surely the same: its number and its start match. What it has started is written
   * down, because nobody can tell whose it is once the first process is gone.
   */
  processes(id: string): Process[] {
    const record = this.read(id);
    if (!record) return [];
    // An older version wrote down only the first one.
    const before = record.known.length ? record.known : [lineOf({ pid: record.group, started: record.started })];
    const found = left({ ...record, known: before }, everyProcess());
    const known = found.map(lineOf);
    if (known.some((one) => !record.known.includes(one))) {
      // Written aside and renamed, so that a crash in the middle does not lose the first process.
      writeFileSync(join(this.dir, `${id}.tmp`), [record.group, record.started, BOOT, ...known, ""].join("\n"), { mode: 0o600 });
      renameSync(join(this.dir, `${id}.tmp`), this.file(id));
    }
    return found;
  }

  /** Commands with a program still running. Records of finished ones are removed. */
  running(): Leftover[] {
    const found: Leftover[] = [];
    let all: Process[] | undefined;
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith(".pid")) continue;
      const id = name.slice(0, -4);
      const record = this.read(id);
      if (record && left(record, (all ??= everyProcess())).length) found.push({ id, group: record.group, started: record.started, command: this.command(id) });
      else this.release(id);
    }
    return found;
  }

  /** Ends a command and everything it started, if it is still the one we recorded. */
  end(id: string): void {
    const record = this.running().find((item) => item.id === id);
    if (record) process.kill(-record.group, "SIGKILL");
  }

  /** Forgets a command without ending it. */
  release(id: string): void {
    for (const end of [".pid", ".cmd", ".tmp"]) rmSync(join(this.dir, id + end), { force: true });
  }

  private command(id: string): string {
    try {
      return readFileSync(join(this.dir, `${id}.cmd`), "utf8");
    } catch {
      return "(unknown command)";
    }
  }
}

/** Every process there is now. */
function everyProcess(): Process[] {
  const { stdout } = Bun.spawnSync(["ps", "-axo", "pid=,ppid=,pgid=,stat=,lstart="], { env: { ...process.env, LC_ALL: "C" } });
  return stdout.toString().trim().split("\n").map((line) => line.trim().split(/\s+/)).filter(([, , , stat]) => !stat?.startsWith("Z"))
    .map(([pid, parent, group, , ...started]) => ({ pid: Number(pid), parent: Number(parent), group: Number(group), started: started.join(" ") }));
}

/**
 * What is left of a record. Of a program that we started ourselves: those that are known, and what they have started since. Of a command: its group. If
 * the first process of that is still there, its start time must match: otherwise the number was given to somebody else. If only later members are
 * left, the number is still taken by them.
 */
function left({ group, started, known }: Noted, all: Process[]): Process[] {
  if (known.length) {
    const found = all.filter((one) => known.includes(lineOf(one)));
    for (const { pid } of found) found.push(...all.filter((one) => one.parent === pid && !found.includes(one)));
    return found;
  }
  const members = Number.isInteger(group) && group > 1 ? all.filter((one) => one.group === group) : [];
  const leader = members.find(({ pid }) => pid === group);
  return leader && started && leader.started !== started ? [] : members;
}
