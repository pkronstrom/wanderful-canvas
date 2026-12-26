import { spawn } from "node:child_process";
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { UserError } from "../errors.ts";
import { environment, findProgram } from "../programs.ts";
import { closedWords } from "../sealed.ts";

/** `part`: seconds, at most. `short`: for a service that does not say when something is said, so that each part can have a time. `rate`: bits for a second. */
export const CUT = { size: 1_000_000_000, hours: 6, part: 600, short: 300, rest: 30, rate: 48_000 };
/** Files with sound in them. Not lists, which could lead to other files and addresses. */
const KINDS = "mp3,mov,ogg,matroska,wav,flac,aac,aiff,caf,w64,mpegts,mpeg,asf,avi,flv,amr,amrnb,amrwb";
const SEAL = "/usr/bin/sandbox-exec";

export type Silence = { start: number; end: number };
export const NO_FFMPEG = "The program ffmpeg is not installed on this computer. It is needed to cut sound into parts. Get it with “brew install ffmpeg”, or from ffmpeg.org.";
export function ffmpeg(): string {
  const found = findProgram("ffmpeg");
  if (!found) throw new UserError(NO_FFMPEG);
  return found;
}

/** Where to cut: in the last silence that keeps a part short enough, and never so that only a few seconds are left. */
export function cutsFor(length: number, silences: readonly Silence[], most: number): number[] {
  const cuts: number[] = [];
  for (let from = 0; length - from > most; from = cuts.at(-1)!) {
    const last = Math.min(from + most, length - CUT.rest);
    const quiet = silences.map(({ start, end }) => (start + end) / 2).filter((at) => at > from + most / 2 && at <= last);
    cuts.push(Math.round((quiet.at(-1) ?? last) * 1000) / 1000);
  }
  return cuts;
}
/** The longest part for a service. `most`: megabytes that it takes. */
export const partFor = (times: boolean, most?: number) => Math.min(times ? CUT.part : CUT.short, most ? Math.floor((most * 900_000 * 8) / CUT.rate) : Infinity);

/** The sound comes from strangers. So what reads it can only write in its folder, and reaches neither the web nor the user's files. */
function sealed(program: string, dir: string): string[] {
  const closed = closedWords(realpathSync(program), [], realpathSync(dir));
  if (closed) return closed;
  if (process.platform !== "darwin" || !existsSync(SEAL)) return [program];
  const [at, home, own] = [realpathSync(dir), realpathSync(homedir()), realpathSync(program)];
  const path = (one: string) => `(subpath ${JSON.stringify(one)})`;
  return [SEAL, "-p", [
    "(version 1)", "(allow default)", "(deny network*)", "(deny file-write*)", `(allow file-write* ${path(at)} ${path("/dev")})`,
    // One that the user keeps in the home folder needs what lies beside it.
    ...(own.startsWith(`${home}/`) ? [] : [`(deny file-read* ${path(home)})`, `(allow file-read* ${path(at)})`]),
  ].join("\n"), program];
}

/** Runs ffmpeg in the folder of the sound. `hear`: each line that it says. */
function run(dir: string, words: string[], over: AbortSignal, hear: (line: string) => void = () => {}): Promise<boolean> {
  const [program, ...before] = sealed(ffmpeg(), dir);
  return new Promise((done, fail) => {
    const child = spawn(program!, [...before, "-hide_banner", "-nostdin", "-nostats", "-y", ...words], { cwd: dir, env: environment(), shell: false, stdio: ["ignore", "pipe", "pipe"] });
    const stop = () => void child.kill("SIGKILL");
    process.on("exit", stop);
    over.addEventListener("abort", stop);
    if (over.aborted) stop();
    for (const stream of [child.stdout, child.stderr]) {
      let rest = "";
      stream.setEncoding("utf8").on("data", (part: string) => {
        const lines = (rest + part).split(/[\r\n]+/);
        rest = lines.pop()!.slice(-2000);
        for (const line of lines) hear(line);
      });
    }
    const end = () => { process.off("exit", stop); over.removeEventListener("abort", stop); };
    child.on("error", () => { end(); fail(new UserError("ffmpeg could not be started.")); });
    child.on("close", (code) => { end(); over.aborted ? fail(new UserError("Stopped.")) : done(code === 0); });
  });
}

/** Makes a small file with one channel of any sound or video, and says how long it is and where nothing is heard. */
export async function prepare(dir: string, name: string, over: AbortSignal, tell: (done: number) => void): Promise<{ length: number; silences: Silence[] }> {
  let [whole, length] = [0, 0];
  const silences: Silence[] = [];
  let quiet: number | undefined;
  const worked = await run(dir, [
    "-progress", "pipe:1", "-protocol_whitelist", "file", "-format_whitelist", KINDS, "-i", name, "-map", "0:a:0", "-t", String(CUT.hours * 3600 + 1),
    "-af", "silencedetect=noise=-35dB:d=0.4", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", String(CUT.rate), "-reservoir", "0", "-map_metadata", "-1", "whole.mp3",
  ], over, (line) => {
    const time = /^\s*Duration: (\d+):(\d+):([\d.]+)/.exec(line);
    if (time) whole = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
    const at = /^out_time_us=(\d+)/.exec(line);
    if (at) { length = Number(at[1]) / 1e6; if (whole) tell(Math.min(1, length / whole)); }
    const [, what, when] = /silence_(start|end): (-?[\d.]+)/.exec(line) ?? [];
    if (what === "start") quiet = Math.max(0, Number(when));
    else if (what === "end" && quiet !== undefined) { silences.push({ start: quiet, end: Number(when) }); quiet = undefined; }
  });
  if (!worked || !length) throw new UserError("There is no sound in this that ffmpeg can read.");
  if (length > CUT.hours * 3600) throw new UserError(`This is longer than ${CUT.hours} hours.`);
  return { length, silences };
}

/** Cuts the small file, and gives the parts in their order. */
export async function cut(dir: string, length: number, cuts: number[], over: AbortSignal): Promise<{ file: string; at: number; length: number }[]> {
  const starts = [0, ...cuts];
  if (!await run(dir, ["-i", "whole.mp3", "-map", "0:a:0", "-c", "copy", "-f", "segment", ...(cuts.length ? ["-segment_times", cuts.join(",")] : ["-segment_time", String(length + 10)]), "-reset_timestamps", "1", "part-%03d.mp3"], over)) throw new UserError("The sound could not be cut into parts.");
  rmSync(join(dir, "whole.mp3"), { force: true });
  const files = readdirSync(dir).filter((one) => /^part-\d+\.mp3$/.test(one) && statSync(join(dir, one)).size > 0).sort();
  if (files.length !== starts.length) throw new UserError("The sound could not be cut into parts.");
  return files.map((file, at) => ({ file, at: starts[at]!, length: (starts[at + 1] ?? length) - starts[at]! }));
}
