import { parseArgs } from "node:util";
import { running } from "./app.ts";

/** What agents in other programs call. Everything that is printed may end up with a model, so the key never is. */
export const COMMANDS = ["new", "changed", "tree", "read", "open"];
export const USAGE = `Scratch canvases, for an agent in another program:
  wanderful new --name <name> --brief <file or -> [--ask <first question>] [--no-open]
                              A new canvas in the project of the current folder. Nothing is sent.
  wanderful changed <canvas>  What was added or revised since then
  wanderful tree <canvas>     Everything on it
  wanderful read <canvas> <box> [--from <number>]
                              One conversation, note or file in full
  wanderful open <canvas>     Opens it in the browser`;
const MAX_ASK = 4000;

const show = (address: string) => void Bun.spawn([process.platform === "darwin" ? "open" : "xdg-open", address], { stdout: "ignore", stderr: "ignore" });

/** Runs one command and gives the exit code. `self`: how this program is started. */
export async function scratch(args: string[], self: string[]): Promise<number> {
  try {
    const { values, positionals: [command, id, ref] } = parseArgs({
      args, allowPositionals: true,
      options: { name: { type: "string" }, brief: { type: "string" }, ask: { type: "string" }, from: { type: "string" }, "no-open": { type: "boolean" } },
    });
    if (command === "new") {
      if (!values.name?.trim() || !values.brief) throw new Error("Give --name and --brief.");
      if ((values.ask?.length ?? 0) > MAX_ASK) throw new Error("The first question is too long. Put the details in the brief.");
      const brief = values.brief === "-" ? await Bun.stdin.text() : await Bun.file(values.brief).text();
      // The folder of the whole worktree, also when we are deep inside it.
      const git = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { stderr: "ignore" });
      const app = await running(self);
      const made = await app.call<{ id: string; project: string; tab: string; conversation: string }>("scratch", { path: (git.success && git.stdout.toString().trim()) || process.cwd(), name: values.name, brief });
      const where = new URLSearchParams({ tab: made.tab, ...(values.ask?.trim() ? { in: made.conversation, ask: values.ask.trim() } : {}) });
      if (!values["no-open"]) show(`${app.address(made.project)}&${where}`);
      console.log(`Canvas: ${made.id}\nLink: ${linkTo(app.address(), made.project, values["no-open"] ? where : new URLSearchParams({ tab: made.tab }))}\n${values["no-open"] ? "Not opened yet." : "Opened in the browser."} Nothing is sent until the user presses Send.`);
      return 0;
    }
    if (!id) throw new Error("Give the canvas id that `wanderful new` printed.");
    const app = await running(self);
    if (command === "open") {
      const { project, tab } = await app.call<{ project: string; tab: string }>(`scratch/${encodeURIComponent(id)}/where`, {});
      show(`${app.address(project)}&tab=${tab}`);
      console.log(`Opened. Link: ${linkTo(app.address(), project, new URLSearchParams({ tab }))}`);
      return 0;
    }
    if (command === "read" && !ref) throw new Error("Say which box, by the id that `wanderful tree` shows.");
    console.log((await app.call<{ text: string }>(`scratch/${encodeURIComponent(id)}/${command}`, { ref, from: values.from })).text);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
}

/** Works in a browser that has had the app open since it started. Without the key. */
const linkTo = (address: string, project: string, where: URLSearchParams) => `${new URL(address).origin}/#project=${project}&${where}`;
