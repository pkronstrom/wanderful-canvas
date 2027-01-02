import type { Answer, Board } from "../plugin-api.ts";

/**
 * The inside of a sealed process: runs the script of a plugin. It is alone in its folder, because the source folder of this
 * file is the only one that the process may look into. Outside, `src/sealed.ts` starts it and answers what it asks.
 * One JSON object per line: in come the script and answers, out go questions and the end.
 */
/** `code`, and what the script is given: a link, a canvas, or a file. */
export type Start = { code: string } & ({ address: string; may: string[]; types: string[] } | { format: string; board: Board } | { name: string; /** In base64. */ bytes: string });
export type FromSealed = { ask: number; what: string; values: Record<string, unknown> } | { done?: unknown } | { problem: string };
export type ToSealed = { answer: number; got?: Answer; error?: string };
/** The word that makes the finished app run one script instead of starting. */
export const SEALED = "--run-sealed";

export async function sealed(): Promise<void> {
  // What a script logs would stand between the lines.
  for (const name of ["log", "info", "warn", "error", "debug"] as const) console[name] = () => {};
  const waiting = new Map<number, { done: (answer: Answer) => void; fail: (error: Error) => void }>();
  let asked = 0;
  const say = (line: FromSealed) => Bun.write(Bun.stdout, `${JSON.stringify(line)}\n`);
  const run = async ({ code, ...given }: Start) => {
    const from = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    const work = ((await import(from)) as { default: (given: object) => unknown }).default;
    return work({ ...given, ...("bytes" in given && { bytes: new Uint8Array(Buffer.from(given.bytes, "base64")) }), ask: (what: string, values: Record<string, unknown> = {}) => new Promise<Answer>((done, fail) => { waiting.set(++asked, { done, fail }); void say({ ask: asked, what, values }); }) });
  };
  /** The start of a line whose end has not come. In pieces, because a file comes as one long line. */
  let rest: string[] = [];
  let started = false;
  const words = new TextDecoder();
  for await (const part of Bun.stdin.stream()) {
    const [first, ...more] = words.decode(part, { stream: true }).split("\n");
    rest.push(first!);
    if (!more.length) continue;
    const lines = [rest.join(""), ...more];
    rest = [lines.pop()!];
    for (const line of lines) {
      if (!started) {
        started = true;
        run(JSON.parse(line)).then((done) => say({ done }), (error) => say({ problem: error instanceof Error ? error.message : String(error) })).then(() => process.exit(0));
        continue;
      }
      const { answer, got, error } = JSON.parse(line) as ToSealed;
      const one = waiting.get(answer);
      waiting.delete(answer);
      error === undefined ? one?.done(got!) : one?.fail(new Error(error));
    }
  }
  // Wanderful is gone.
  process.exit(1);
}
if (import.meta.main) await sealed();
