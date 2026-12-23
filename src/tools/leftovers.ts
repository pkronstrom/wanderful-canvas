import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateDir } from "../store/paths.ts";

export type Leftover = { id: string; command: string; group: number; started: string };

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
    writeFileSync(join(this.dir, `${id}.pid`), `${pid}\n${stdout.toString().trim()}\n${BOOT}\n`, { mode: 0o600 });
  }

  /** Commands with a program still running. Records of finished ones are removed. */
  running(): Leftover[] {
    const found: Leftover[] = [];
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith(".pid")) continue;
      const id = name.slice(0, -4);
      const [group, started = "", boot] = readFileSync(join(this.dir, name), "utf8").split("\n").map((line) => line.trim());
      const record = { id, group: Number(group), started, command: this.command(id) };
      if (boot === BOOT && alive(record)) found.push(record);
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

/**
 * Whether the recorded group still has a program in it. If its first process is still there, its start time must match:
 * otherwise the number was given to somebody else. If only later members are left, the number is still taken by them.
 */
function alive({ group, started }: { group: number; started: string }): boolean {
  if (!Number.isInteger(group) || group <= 1) return false;
  try {
    process.kill(-group, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
  }
  const { stdout } = Bun.spawnSync(["ps", "-axo", "pid=,pgid=,stat=,lstart="], { env: { ...process.env, LC_ALL: "C" } });
  const members = stdout
    .toString()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([, pgid, stat]) => Number(pgid) === group && !stat?.startsWith("Z"));
  const leader = members.find(([pid]) => Number(pid) === group);
  if (leader && started) return leader.slice(3).join(" ") === started.split(/\s+/).join(" ");
  return members.length > 0;
}
