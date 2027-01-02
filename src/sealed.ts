import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { UserError } from "./errors.ts";
import type { Answer } from "./plugin-api.ts";
import { type FromSealed, SEALED, type Start, type ToSealed } from "./sealed/child.ts";

const TOOL = "/usr/bin/sandbox-exec";
/** What a sealed script may use. `seconds` includes the programs that it waits for. */
export const SEAL = { seconds: 150, memory: 500_000_000, said: 4_000_000, asks: 20 };
let running = 0;
const waiting: (() => void)[] = [];

const list = (paths: string[]) => paths.map((path) => `(literal ${JSON.stringify(path)})`).join(" ");
/** Everything is closed: files, web, other programs. Only what Bun itself needs to start can be read. */
function profile(program: string, source?: string): string {
  const above: string[] = [];
  if (source) for (let at = dirname(dirname(source)); at !== "/"; at = dirname(at)) above.push(at);
  return [
    "(version 1)",
    "(deny default)",
    `(allow process-exec ${list([program])})`,
    "(allow signal (target self))",
    "(allow sysctl-read)",
    // The system would tell the words and the environment of every process of the user, with any keys in them. Rules about names
    // alone do not stop that, so a script also cannot make machine code, which is what it needs to ask the system directly.
    '(deny sysctl-read (sysctl-name-prefix "kern.proc"))',
    "(deny dynamic-code-generation)",
    ...(above.length ? [`(allow file-read-metadata ${list(above)})`] : []),
    `(allow file-read* (subpath "/usr/lib") (subpath "/System/Library") (subpath "/System/Volumes/Preboot/Cryptexes") ${list(["/", "/dev/null", "/dev/random", "/dev/urandom", program, ...(source ? [source, dirname(source)] : [])])})`,
  ].join("\n");
}

/** What the script gave. Its card and its sound can be anything until `Plugins` has checked them. */
export type Said = { title: string; text: string; card?: unknown; sound?: unknown };
/** `over`: the script has ended, so nobody waits for this any more. */
type Answers = (what: string, values: Record<string, unknown>, over: AbortSignal) => Promise<Answer>;

const PYTHON = "/usr/bin/python3";
const LINUX = join(import.meta.dir, "sealed-linux.py");
/** Whether this computer can seal a script. Elsewhere none runs. */
export const canSeal = () => (process.platform === "darwin" ? existsSync(TOOL) : canClose());
const canClose = () => process.platform === "linux" && process.arch === "x64" && existsSync(PYTHON) && existsSync(LINUX);
/** On Linux, the words that start a program that reaches no web, no other program and no files but these. Python itself in its closed way: it takes nothing from the folder or the environment. */
export const closedWords = (program: string, read: string[] = [], write?: string): string[] | undefined =>
  canClose() ? [PYTHON, "-I", LINUX, ...(write ? ["--write", write] : []), "/usr/lib/x86_64-linux-gnu", "/etc/ld.so.cache", "/dev/urandom", ...read, "--", program] : undefined;

/** The words that start `program` with everything closed. */
function sealedWords(program: string, source?: string): string[] {
  const start = closedWords(program, source ? [dirname(source)] : []) ?? [TOOL, "-p", profile(program, source), program];
  // Without this, Bun looks on the web for a package that a script names and that is not there, and the closed process ends without a word.
  return [...start, ...(source ? ["--no-install", source] : [SEALED])];
}

/** Runs the script of a plugin for one link, in a process of its own that reaches nothing. What it needs, it asks for with `answer`. */
export const runSealed = (start: Start, answer: Answers): Promise<Said | undefined> => inTurn(start, answer, SEAL.seconds, saidOf);
/** The same for an export. It asks for nothing, and what it gives can be anything. */
export const runExport = (start: Start, seconds = 30): Promise<unknown> => inTurn(start, async () => { throw new UserError("An export asks for nothing."); }, seconds, (done) => done);

/** The same for a file. It asks for nothing either. Gives its text, or nothing when the script knows none. */
export const runFile = (start: Start): Promise<string | undefined> => inTurn(start, async () => { throw new UserError("Reading a file asks for nothing."); }, 60, (done) => {
  if (done === undefined || done === null) return undefined;
  const { text } = done as { text?: unknown };
  if (typeof text !== "string" || !text.trim()) throw new UserError("It found no text.");
  return text;
});

async function inTurn<T>(start: Start, answer: Answers, seconds: number, read: (done: unknown) => T): Promise<T | undefined> {
  if (!canSeal()) throw new UserError("Plugins that read links or files, or export, work only on a Mac, and on Linux with an Intel or AMD processor and Python.");
  if (running >= 2) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await run(start, answer, seconds, read);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** What a script says about a link. */
function saidOf(done: unknown): Said {
  const { title, text, card, sound } = (done ?? {}) as Partial<Said>;
  if (typeof title !== "string" || typeof text !== "string" || (!text.trim() && card === undefined)) throw new UserError("It gave no text.");
  return { title, text, ...(card !== undefined && { card }), ...(sound !== undefined && { sound }) };
}

async function run<T>(start: Start, answer: Answers, seconds: number, read: (done: unknown) => T): Promise<T | undefined> {
  const program = realpathSync(process.execPath);
  const source = import.meta.dir.startsWith("/$bunfs") ? undefined : realpathSync(join(import.meta.dir, "sealed/child.ts"));
  const child = Bun.spawn(sealedWords(program, source), { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: {}, cwd: "/", timeout: seconds * 1000, killSignal: "SIGKILL" });
  const stop = () => child.kill("SIGKILL");
  process.on("exit", stop);
  const watch = setInterval(async () => {
    const used = Number(await new Response(Bun.spawn(["/bin/ps", "-o", "rss=", "-p", String(child.pid)], { stdout: "pipe", stderr: "ignore" }).stdout).text()) * 1024;
    if (used > SEAL.memory) stop();
  }, 200);
  const tell = (line: Start | ToSealed) => {
    // It may be gone by now.
    try {
      child.stdin.write(`${JSON.stringify(line)}\n`);
      void Promise.resolve(child.stdin.flush()).catch(() => {});
    } catch {}
  };
  const over = new AbortController();
  let asks = 0;
  /** `done`: nothing more comes. */
  const hear = (line: FromSealed): { done: T | undefined } | undefined => {
    if ("ask" in line) {
      const { ask, what, values } = line;
      if (++asks > SEAL.asks) throw new UserError("It asked for too much.");
      answer(String(what), typeof values === "object" && values ? values : {}, over.signal).then((got) => tell({ answer: ask, got }), (error) => tell({ answer: ask, error: error instanceof UserError ? error.message : "This did not work." }));
      return undefined;
    }
    if ("problem" in line) throw new UserError(String(line.problem).replace(/\s+/g, " ").slice(0, 300) || "It did not work.");
    if (!("done" in line)) return { done: undefined };
    return { done: read(line.done) };
  };
  try {
    tell(start);
    for await (const line of linesOf(child.stdout)) {
      const end = hear(line);
      if (end) return end.done;
    }
    throw new UserError("It stopped before it was done. It may have taken too long.");
  } finally {
    clearInterval(watch);
    process.off("exit", stop);
    stop();
    over.abort();
  }
}

async function* linesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<FromSealed> {
  const words = new TextDecoder();
  let rest = "", size = 0;
  for await (const part of stream) {
    size += part.length;
    if (size > SEAL.said) throw new UserError("It said too much.");
    const lines = (rest + words.decode(part, { stream: true })).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      let said: unknown;
      try {
        said = JSON.parse(line);
      } catch {}
      if (typeof said !== "object" || said === null) throw new UserError("It said something that could not be read.");
      yield said as FromSealed;
    }
  }
}
