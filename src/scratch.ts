import { parseArgs } from "node:util";
import { basename } from "node:path";
import { running } from "./app.ts";
import { imageType } from "./items.ts";

/** What agents in other programs call. Everything that is printed may end up with a model, so the key never is. */
export const COMMANDS = ["new", "list", "changed", "tree", "read", "open", "add", "update", "remove", "restore", "connect", "disconnect", "rename"];
export const USAGE = `Canvases, for an agent in another program:
  wanderful new --name <name> --brief <file or -> [--ask <first question>] [--no-open]
                              A new canvas in the project of the current folder. Nothing is sent.
  wanderful list [--all]      The canvases of the current folder's project, or of every project, with their ids
  wanderful changed <canvas>  What was added or revised since then
  wanderful tree <canvas>     Everything on it
  wanderful read <canvas> <box> [--from <number>]
                              One conversation, note or file in full
  wanderful open <canvas>     Opens it in the browser

To change a canvas, as the user would on the page:
  wanderful add <canvas> <address>            A link
  wanderful add <canvas> --note <file or ->   A note
  wanderful add <canvas> --file <file>        A picture or another file
                              Each with [--to <conversation>], to go with the next question there
  wanderful update <canvas> <note> --note <file or -> --stamp <stamp>
                              All of a note anew. \`read\` gives the stamp, so nothing newer is lost
  wanderful remove <canvas> <box>             To the bin. A conversation goes with its branches
  wanderful restore <canvas> <box>
  wanderful connect <canvas> <box> <conversation>, and disconnect
  wanderful rename <canvas> [<conversation>] --name <name>`;
const MAX_ASK = 4000;

const show = (address: string) => void Bun.spawn([process.platform === "darwin" ? "open" : "xdg-open", address], { stdout: "ignore", stderr: "ignore" });

/** Runs one command and gives the exit code. `self`: how this program is started. */
export async function scratch(args: string[], self: string[]): Promise<number> {
  try {
    const { values, positionals: [command, id, ref, to] } = parseArgs({
      args, allowPositionals: true,
      options: { name: { type: "string" }, brief: { type: "string" }, ask: { type: "string" }, from: { type: "string" }, "no-open": { type: "boolean" }, all: { type: "boolean" }, note: { type: "string" }, file: { type: "string" }, to: { type: "string" }, stamp: { type: "string" } },
    });
    if (command === "new") {
      if (!values.name?.trim() || !values.brief) throw new Error("Give --name and --brief.");
      if ((values.ask?.length ?? 0) > MAX_ASK) throw new Error("The first question is too long. Put the details in the brief.");
      const brief = await words(values.brief);
      // The folder of the whole worktree, also when we are deep inside it.
      const git = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { stderr: "ignore" });
      const app = await running(self);
      const made = await app.call<{ id: string; project: string; tab: string; conversation: string }>("scratch", { path: (git.success && git.stdout.toString().trim()) || process.cwd(), name: values.name, brief });
      const where = new URLSearchParams({ tab: made.tab, ...(values.ask?.trim() ? { in: made.conversation, ask: values.ask.trim() } : {}) });
      if (!values["no-open"]) show(`${app.address(made.project)}&${where}`);
      console.log(`Canvas: ${made.id}\nLink: ${linkTo(app.address(), made.project, values["no-open"] ? where : new URLSearchParams({ tab: made.tab }))}\n${values["no-open"] ? "Not opened yet." : "Opened in the browser."} Nothing is sent until the user presses Send.`);
      return 0;
    }
    if (command !== "list" && !id) throw new Error("Give the canvas id. `wanderful list` shows them.");
    const app = await running(self);
    if (command === "list") {
      console.log((await app.call<{ text: string }>("canvases", { path: process.cwd(), all: !!values.all })).text);
      return 0;
    }
    if (command === "open") {
      const { project, tab } = await app.call<{ project: string; tab: string }>(`scratch/${encodeURIComponent(id!)}/where`, {});
      show(`${app.address(project)}&tab=${tab}`);
      console.log(`Opened. Link: ${linkTo(app.address(), project, new URLSearchParams({ tab }))}`);
      return 0;
    }
    const change = async (wanted: Record<string, string | undefined>) => {
      console.log((await app.call<{ text: string }>(`scratch/${encodeURIComponent(id!)}/change/${command}`, wanted)).text);
      return 0;
    };
    if (command === "add") {
      if ([ref, values.note, values.file].filter((one) => one !== undefined).length !== 1) throw new Error("Give one thing to add: an address, --note or --file.");
      if (values.note !== undefined) return await change({ kind: "note", text: await words(values.note), to: values.to });
      if (values.file === undefined) return await change({ kind: "link", text: ref, to: values.to });
      // The same way as from the page: first the content, then the box.
      const bytes = await Bun.file(values.file).bytes();
      const { project } = await app.call<{ project: string }>(`scratch/${encodeURIComponent(id!)}/where`, {});
      const { hash } = await app.call<{ hash: string }>(`projects/${project}/file`, bytes);
      return await change({ kind: imageType(bytes) ? "image" : "file", name: basename(values.file), file: hash, to: values.to });
    }
    if (command === "rename") {
      if (!values.name?.trim()) throw new Error("Give --name.");
      return await change({ box: ref, name: values.name });
    }
    if (["update", "remove", "restore", "connect", "disconnect"].includes(command!)) {
      if (!ref) throw new Error("Say which box, by the id that `wanderful tree` shows.");
      if (command === "update" && (values.note === undefined || !values.stamp)) throw new Error("Give --note, and --stamp from `wanderful read`.");
      if (command!.endsWith("connect") && !to) throw new Error("Say which conversation too.");
      return await change({ box: ref, to, stamp: values.stamp, ...(command === "update" ? { text: await words(values.note!) } : {}) });
    }
    if (command === "read" && !ref) throw new Error("Say which box, by the id that `wanderful tree` shows.");
    console.log((await app.call<{ text: string }>(`scratch/${encodeURIComponent(id!)}/${command}`, { ref, from: values.from })).text);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
}

const words = (from: string) => (from === "-" ? Bun.stdin : Bun.file(from)).text();

/** Works in a browser that has had the app open since it started. Without the key. */
const linkTo = (address: string, project: string, where: URLSearchParams) => `${new URL(address).origin}/#project=${project}&${where}`;
