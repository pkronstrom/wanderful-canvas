import { homedir } from "node:os";
import { extname, resolve } from "node:path";
import { createHash, timingSafeEqual } from "node:crypto";
import { type Connections, found } from "./connections/connections.ts";
import type { ModelAccess } from "./engine/models.ts";
import { providerOf } from "./engine/providers.ts";
import { Plugins } from "./plugins.ts";
import type { Door } from "./password.ts";
import type { Projects } from "./projects.ts";
import { Changed, UserError } from "./errors.ts";
import { CHANGES } from "./outside.ts";
import { imageType } from "./items.ts";
import { isFolderName } from "./canvas/names.ts";
import { type AlwaysOffer, type ItemKind, type LiveEvent, type Mode, type ModelRef, type NodeLayout, type Place, placeIn, THINKING, type Thinking } from "./shared.ts";
import type { Jobs } from "./services/jobs.ts";
import type { ModelServers } from "./services/model-servers.ts";
import type { Services } from "./services/services.ts";
import type { AppDb } from "./store/app-db.ts";
import { allowByHand, listAllowed, offersByHand, removeAllowed } from "./tools/allowed.ts";

export type Page = { html: string; js: string; /** What reads PDFs in the page. */ pdf: string; css: string };
type Options = { port: number; secret: string; page: Page; projects: Projects; access: ModelAccess; db: AppDb; services: Services; jobs: Jobs; served: ModelServers; connections?: Connections; also?: string; /** The address of this computer to listen at. */ at?: string; door?: Door };
type Body = Record<string, unknown>;

const SAFE = {
  // The page may load nothing from elsewhere, so an answer cannot send text out through a picture address.
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

/**
 * Where a page that an agent wrote is shown. It gets its text from our page, and can neither load, send nor open anything,
 * nor reach our page: the sandbox gives it an origin of its own, also when somebody opens this address by itself.
 * It says how high its page is, so that a box can show all of it, and when Escape was pressed.
 * Browsers do not know the rule against calls (webrtc) yet, so what makes them is taken away. That is a hurdle, not a wall.
 */
const FRAME = `<!doctype html><meta charset="utf-8"><script>for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection"]) Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }); addEventListener("message", (event) => { if (event.source !== parent || parent === window) return; document.open(); document.write(event.data); document.close(); addEventListener("keydown", (key) => { if (key.key === "Escape" && !key.defaultPrevented) parent.postMessage("escape", "*"); }); const high = (one) => (!one ? 0 : one.scrollHeight > one.clientHeight + 1 ? one.scrollHeight : one.offsetHeight); const tell = () => parent.postMessage({ height: Math.max(high(document.documentElement), high(document.body)) }, "*"); const watch = new ResizeObserver(tell); for (const one of [document.documentElement, document.body]) if (one) watch.observe(one); }, { once: true })</script>`;
const FRAMED = {
  ...SAFE,
  "content-security-policy":
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; webrtc 'block'; sandbox allow-scripts",
  "x-dns-prefetch-control": "off",
  "content-type": "text/html; charset=utf-8",
};

/**
 * A video, in a page of its own. Only this page may show YouTube: were it our main page, any sealed frame in it could go
 * there by itself with what it holds in the address. A sealed frame that comes here has no origin, and gets nothing.
 */
const VIDEO = `<!doctype html><meta charset="utf-8"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block;overflow:hidden;background:#000}</style><body><script>const [, id, start] = /^#([\\w-]{5,20}),(\\d{1,6})$/.exec(location.hash) ?? []; if (id && origin !== "null") { const frame = document.createElement("iframe"); frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture"; frame.referrerPolicy = "strict-origin-when-cross-origin"; frame.title = "Video"; frame.src = "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&start=" + start; document.body.append(frame); }</script>`;
const VIDEOS = {
  ...SAFE,
  "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  "content-type": "text/html; charset=utf-8",
};

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const text = (body: Body, key: string): string => {
  const value = body[key];
  if (typeof value !== "string") throw new UserError(`"${key}" is missing.`);
  return value;
};
const MAX_JSON = 2_000_000;
const MAX_FILE = 50_000_000;
const KINDS = ["note", "link", "image", "file", "ref"];
const list = (value: unknown): string[] => (Array.isArray(value) ? value.slice(0, 100).map(String) : []);
const optional = (body: Body, key: string) => (body[key] === undefined ? undefined : text(body, key));
/** Null takes a colour off. */
const colourOf = (body: Body) => (body.colour === null ? null : optional(body, "colour"));
/** Without leaving any out: the project says when these are too many. */
const all = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
/** Words by their name. */
const words = (value: unknown): Record<string, string> => {
  const all = Object.entries((value ?? {}) as Body);
  if (all.length > 1000 || all.some(([, one]) => typeof one !== "string")) throw new UserError("This does not fit.");
  return Object.fromEntries(all) as Record<string, string>;
};
const pairs = (value: unknown): [string, string][] => (Array.isArray(value) ? value : []).map((one) => {
  if (!Array.isArray(one) || one.length !== 2 || one.some((id) => typeof id !== "string" || !id || id.length > 100)) throw new UserError("These are not pairs of boxes.");
  return one as [string, string];
});
/** Null takes one off. */
const badgesOf = (body: Body) => {
  if (!Array.isArray(body.badges) || body.badges.length > 1000) throw new UserError("No marks to set.");
  return body.badges.map((one: unknown): [string, string | null] => {
    if (!Array.isArray(one) || typeof one[0] !== "string" || !(one[1] === null || typeof one[1] === "string")) throw new UserError("This is not a mark.");
    return [one[0], one[1]];
  });
};
const relationsOf = (body: Body) => {
  if (!Array.isArray(body.relations) || body.relations.length > 1000) throw new UserError("No lines to draw.");
  return body.relations.map((one: Body) => ({ id: text(one, "id"), tab: text(one, "tab"), from: text(one, "from"), to: text(one, "to"), label: optional(one, "label") ?? "", plain: one.plain === true, removed: one.removed === true }));
};
const nodes = (body: Body): NodeLayout[] => {
  if (!Array.isArray(body.nodes) || body.nodes.length > 5000) throw new UserError("Nothing to place.");
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
  // Far less than what lies over all boxes on the page.
  const layer = (value: unknown) => (number(value) === undefined ? undefined : Math.max(-100_000, Math.min(100_000, Math.round(value as number))));
  return body.nodes.map((node: Body) => ({
    id: text(node, "id"), x: number(node.x), y: number(node.y), w: number(node.w), h: number(node.h), lowW: number(node.lowW), lowH: number(node.lowH),
    open: typeof node.open === "boolean" ? node.open : undefined, z: layer(node.z), roomy: node.roomy === true || undefined, locked: typeof node.locked === "boolean" ? node.locked : undefined,
  }));
};
const placeOf = (value: string): Place => {
  if (value === "expanded" || value === "contained") return value;
  if (!value.startsWith("in/")) throw new UserError("Unknown place.");
  const name = value.slice(3).trim();
  if (!isFolderName(name)) throw new UserError(name ? `“${name}” cannot be the name of the folder. Use a plain name without signs such as / or :.` : "Give the folder a name.");
  return placeIn(name);
};
const provider = (value: string) => {
  if (value !== "local" && !providerOf(value)) throw new UserError("Unknown sign-in.");
  return value;
};

/**
 * `also`: one more address that is let in, for a private HTTPS proxy on this computer such as Tailscale Serve.
 * Listens on this computer only. Every call needs the secret of this copy, and other websites are refused.
 */
export function serve({ port, secret, page, projects, access, db, services, jobs, served, connections, also, at = "127.0.0.1", door }: Options) {
  const fileOf = (text: string, type: string) => ({ text, type, zipped: Bun.gzipSync(text), version: createHash("sha256").update(text).digest("hex").slice(0, 16) });
  const [js, pdf, css] = [fileOf(page.js, "text/javascript; charset=utf-8"), fileOf(page.pdf, "text/javascript; charset=utf-8"), fileOf(page.css, "text/css; charset=utf-8")];
  // The page names the exact version of its large files, so a phone loads each of them only once.
  const html = page.html.replace('"/app.js"', `"/app.js?v=${js.version}"`).replace('"/pdf.js"', `"/pdf.js?v=${pdf.version}"`).replace('"/app.css"', `"/app.css?v=${css.version}"`);
  const files: Record<string, ReturnType<typeof fileOf>> = { "/": fileOf(html, "text/html; charset=utf-8"), "/app.js": js, "/pdf.js": pdf, "/app.css": css };

  const plugins = new Plugins();
  const defaultModel = async (): Promise<ModelRef | undefined> => (await access.state()).suggested;

  /** A model that a request names, when it can be used. */
  const wantedModel = async (body: Body): Promise<ModelRef> => {
    const model: ModelRef = { provider: text(body, "provider"), modelId: text(body, "modelId"), thinking: optional(body, "thinking") as Thinking | undefined };
    if (!(await access.state()).models.some((known) => known.provider === model.provider && known.modelId === model.modelId)) throw new UserError("This model is not available.");
    return model;
  };

  /** `from`: our own address, as the browser knows it. */
  async function call(method: string, path: string[], body: Body, from: string): Promise<unknown> {
    const [area, id, what, item] = path;
    if (area === "projects" && !id) {
      if (method === "GET") return projects.list();
      const place = optional(body, "place");
      if (place === undefined) return projects.look(text(body, "path"));
      return projects.add(text(body, "path"), place === "suggested" ? undefined : placeOf(place));
    }
    if (area === "canvas" && method === "POST") return projects.newCanvas(optional(body, "about"));
    if (area === "canvases" && !id && method === "POST") return { text: await projects.canvasList(text(body, "path"), body.all === true) };
    if (area === "scratch" && method === "POST") {
      if (!id) return projects.scratch(text(body, "path"), text(body, "name"), text(body, "brief"), await defaultModel());
      const { project, projectId, tab } = await projects.scratched(id);
      if (what === "where") return { project: projectId, tab };
      if (what === "read") return { text: await project.pickup(tab, { open: text(body, "ref"), from: Number(body.from) || 0 }) };
      if (what === "change" && Object.hasOwn(CHANGES, item ?? "")) {
        const wanted = Object.fromEntries(["kind", "text", "name", "file", "box", "to", "stamp"].map((key) => [key, optional(body, key)]));
        return { text: await CHANGES[item!]!(project, tab, wanted) };
      }
      if (what === "changed" || what === "tree") return { text: await project.pickup(tab, { all: what === "tree" }) };
    }
    if (area === "settings") {
      if (method === "POST") await projects.setCanvases(text(body, "canvases"));
      return { canvases: await projects.canvases() };
    }
    if (area === "allowed") {
      if (method === "POST" && id === "remove") removeAllowed(text(body, "id"));
      if (method === "POST" && (id === "offers" || id === "add")) {
        const wanted = text(body, "project");
        const path = (await projects.list()).find((one) => one.id === wanted)?.path;
        if (!path) throw new UserError("This project is not there.");
        const command = text(body, "command").trim();
        if (id === "offers") return offersByHand(path, command).map(({ rules, ...offer }): AlwaysOffer => offer);
        allowByHand(path, command, text(body, "choice"));
      }
      return listAllowed();
    }
    if (area === "pick-folder" && method === "POST") return { path: await pickFolder() };
    if (area === "models" && method === "GET") return access.state();
    if (area === "start" && method === "POST") {
      await access.setStart(body.provider ? await wantedModel(body) : undefined);
      return access.state();
    }
    if (area === "helpers" && method === "POST") {
      const { search: level } = (body.levels ?? {}) as Record<string, unknown>;
      const known = (level: unknown): level is Thinking => THINKING.includes(level as Thinking);
      const one = (from: unknown): ModelRef | undefined => (from ? { provider: text(from as Body, "provider"), modelId: text(from as Body, "modelId"), thinking: known((from as Body).thinking) ? ((from as Body).thinking as Thinking) : undefined } : undefined);
      await access.setHelpers({ on: body.on === true, search: optional(body, "search"), levels: { search: known(level) ? level : undefined }, words: optional(body, "words"), all: one(body.all), judge: one(body.judge) });
      return access.state();
    }
    if (area === "picked" && method === "POST") {
      await access.setPicked(text(body, "provider"), Array.isArray(body.ids) ? body.ids.slice(0, 200).map(String) : []);
      return access.state();
    }
    if (area === "skills") {
      if (method === "GET") return projects.skillsIn(id);
      const from = text(body, "from");
      if (from !== "project" && from !== "personal") throw new UserError("Unknown kind of skill.");
      return projects.setSkill({ name: Array.isArray(body.name) ? body.name.slice(0, 2000).map((one) => String(one).slice(0, 100)) : text(body, "name").slice(0, 100), from, on: body.on === true }, id);
    }
    if (area === "sign-in" && method === "POST" && id) {
      const who = provider(id);
      const done = async (work: Promise<unknown>) => {
        await work.catch((error) => {
          throw new UserError(error instanceof Error ? error.message : String(error));
        });
        return access.state();
      };
      if (what === "out") return done(access.signOut(who));
      if (who === "local") return done(access.connectLocal(text(body, "address")));
      if (what === "key") return done(access.setKey(who, text(body, "key")));
      if (what === "browser") {
        const url = await access.signInByBrowser(who).catch((error) => {
          throw new UserError(error instanceof Error ? error.message : String(error));
        });
        const { code, paste } = (await access.state()).signIn.pending ?? {};
        return { url, code, paste };
      }
      if (what === "paste") return done((async () => access.pasteSignIn(who, text(body, "address")))());
    }
    if (area === "services") {
      if (method === "GET") return services.state(id === "look");
      const [which, words] = [optional(body, "id") ?? "", async (work: Promise<unknown>) => {
        await work.catch((error) => {
          throw error instanceof UserError ? error : new UserError(error instanceof Error ? error.message : String(error));
        });
      }];
      if (id === "try") return services.try(which);
      if (id === "use") await words(services.use(which, text(body, "asks"), optional(body, "key")));
      else if (id === "trust") await services.trust(which);
      else if (id === "forget") await services.forget(which);
      else if (id === "limit") services.limit(which, Number(body.hours));
      else if (id === "add") services.add(text(body, "text").slice(0, 20_000));
      else if (id === "remove") await services.remove(which);
      else return NOT_FOUND;
      return services.state(true);
    }
    if (area === "connections" && connections) {
      if (method === "POST") {
        if (id === "find") return found(text(body, "line"));
        if (id === "add") await connections.add({ name: text(body, "name"), line: text(body, "line"), shown: all(body.shown), keys: words(body.keys) });
        else if (id === "keys") await connections.setKeys(text(body, "id"), words(body.keys));
        else if (id === "switch") connections.switch(text(body, "id"), words(body.tools), body.on === true);
        else if (id === "sign-in") return { url: await connections.signIn(text(body, "id"), from) };
        else if (id === "look") connections.look(text(body, "id"));
        else if (id === "remove") await connections.remove(text(body, "id"));
        else return NOT_FOUND;
      }
      return connections.state();
    }
    if (area === "served") {
      if (method === "POST" && id === "start") served.startNow(text(body, "key"));
      if (method === "POST" && id === "stop") await served.stopNow(text(body, "key"));
      return served.state();
    }
    if (area === "plugins") {
      const heard = <T>(done: T): T => (projects.instructionsChanged(), services.settle(), served.changed(), done);
      if (!id) return plugins.list();
      if (id === "add" && method === "POST") return heard(plugins.add(resolve(text(body, "folder").trim().replace(/^~(?=\/)/, homedir()))));
      if (id === "help" && !what) return method === "POST" ? plugins.notFor(text(body, "kind")) : plugins.help();
      if (id === "shelf" && !what && method === "GET") return plugins.shelf();
      if (what === "install" && method === "POST") return heard(plugins.install(id));
      if (what === "page" && method === "GET") return { html: plugins.page(id) };
      if (what === "ask" && item && method === "POST") return plugins.ask(id, item, (body.values ?? {}) as Body);
      if (what === "remove" && method === "POST") return plugins.remove(id), heard(plugins.list());
      if (what === "program" && method === "POST") {
        if (item === "install") await plugins.getProgram(id, text(body, "name"));
        else if (item === "remove") plugins.dropProgram(id, text(body, "name"));
        else return NOT_FOUND;
        return heard(plugins.list());
      }
      if (what === "set" && method === "POST") {
        const [want, type, keep] = [body.want, body.type, body.keep] as (Body | undefined)[];
        const yes = (value: unknown) => (typeof value === "boolean" ? value : undefined);
        plugins.choose(id, { enabled: yes(body.enabled), want: want && { name: text(want, "name"), address: optional(want, "address"), key: optional(want, "key"), agents: yes(want.agents) }, type: type && { id: text(type, "id"), on: type.on === true }, keep: keep && { id: text(keep, "id"), on: keep.on === true } });
        return heard(plugins.list());
      }
    }
    // Before it is opened: its folder may be gone.
    if (area === "projects" && id && what === "remove" && method === "POST") return projects.remove(id);
    if (area === "projects" && id) {
      const project = await projects.get(id);
      if (what === "open") return {};
      if (what === "branch" && method === "POST") {
        const { id: conversation, questionId, question } = { id: text(body, "id"), questionId: text(body, "questionId"), question: text(body, "question") };
        return project.branch({ id: conversation, tab: optional(body, "tab"), here: body.here === true, from: optional(body, "from"), quote: optional(body, "quote"), questionId, question, items: list(body.items), named: list(body.named), model: body.model ? await wantedModel(body.model as Body) : body.from ? undefined : (await access.state()).start }, await defaultModel());
      }
      if (what === "rewind" && item && method === "POST") return project.rewind(item, { questionId: text(body, "questionId"), question: text(body, "question"), items: list(body.items), named: list(body.named) });
      if (what === "others" && method === "GET") return project.others();
      if (what === "name" && method === "POST") return projects.rename(id, text(body, "name"));
      if (what === "show-folder" && method === "POST") return showFolder(project.info.path);
      if (what === "git-known" && method === "POST") return project.gitKnown();
      if (what === "conversation-files" && method === "POST") return project.keepConversations(body.on === true);
      if (what === "kept-exports" && method === "POST") return project.keepExports(body.on === true);
      if (what === "arrivals" && method === "POST") return body.seen === true ? project.arrivalsSeen() : project.takeArrivals(body.on === true);
      if (what === "place" && method === "POST") return projects.setPlace(id, placeOf(text(body, "place")));
      if (what === "export" && method === "POST") {
        const { format, make, zip } = plugins.exporter(text(body, "plugin"), text(body, "format"));
        const board = await project.board(text(body, "tab"), { ids: body.ids === undefined ? undefined : list(body.ids), hidden: body.hidden === true, root: format.root });
        if (!format.zip) return { files: await make(board, project.contentOf) };
        const { name, bytes } = await zip(board, project.contentOf);
        return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { ...SAFE, "content-type": "application/zip", "x-name": encodeURIComponent(name) } });
      }
      if (what === "tabs" && method === "POST") return project.orderTabs(list(body.ids));
      if (what === "tab" && item && method === "POST") {
        if (path[4] === "add") return project.addTab(item, text(body, "name"));
        if (path[4] === "name") return project.renameTab(item, text(body, "name"));
        if (path[4] === "remove" || path[4] === "restore") return project.removeTab(item, path[4] === "remove");
      }
      if (what === "frame" && item && method === "POST") return project.setFrame({ id: item, tab: text(body, "tab"), title: text(body, "title"), removed: body.removed === true, colour: colourOf(body), boxes: body.boxes === undefined || body.boxes === null ? body.boxes : all(body.boxes) });
      if (what === "relations" && method === "POST") return project.setRelations(relationsOf(body));
      if (what === "badges" && method === "POST") return project.setBadges(badgesOf(body));
      if (what === "marks" && method === "POST") return project.setMarks(Array.isArray(body.marks) ? body.marks : []);
      if (what === "sizes" && method === "POST") return project.setSizes(nodes(body));
      if (what === "layout" && method === "POST") return project.setLayout(nodes(body), text(body, "by"));
      if (what === "move" && method === "POST") return project.moveBoxes({ items: all(body.items), frames: all(body.frames), to: text(body, "to"), nodes: nodes(body), by: text(body, "by"), attach: pairs(body.attach) });
      if (what === "duplicate" && method === "POST") return project.duplicate({ items: pairs(body.items), frames: pairs(body.frames), to: optional(body, "to"), nodes: nodes(body), by: text(body, "by") });
      if (what === "restore" && method === "POST") return project.restore(list(body.ids));
      if (what === "trash" && method === "POST") return project.trash(list(body.ids));
      if (what === "item" && item && path[4] === "notes" && method === "GET") return project.pdfNotes(item);
      if (what === "item" && method === "POST") {
        if (!item) {
          const kind = text(body, "kind") as ItemKind;
          if (!KINDS.includes(kind)) throw new UserError("Unknown kind.");
          const file = optional(body, "file");
          return project.addItem({
            id: text(body, "id"), tab: optional(body, "tab"), kind, text: optional(body, "text"), name: optional(body, "name"), small: optional(body, "small"), attach: optional(body, "attach"), pin: body.pin === true, from: optional(body, "from"),
            file: file === undefined ? undefined : { hash: file, mime: optional(body, "mime") ?? "" },
          });
        }
        switch (path[4]) {
          case "text":
            if (body.plugin === undefined) return project.editItem(item, text(body, "text"), optional(body, "stamp"));
            return project.editItem(item, text(body, "text"), optional(body, "stamp"), false, (words) => plugins.checkNote(text(body, "plugin"), words));
          case "sketch":
            return project.redraw(item, text(body, "file"), text(body, "small"), text(body, "stamp"));
          case "data": {
            const plugin = text(body, "plugin");
            return project.rewrite(item, text(body, "text"), text(body, "stamp"), (name) => plugins.checkChange(plugin, name));
          }
          case "notes":
            return project.setPdfNotes(item, { put: Array.isArray(body.put) ? body.put : [], drop: list(body.drop), pdf: optional(body, "pdf") });
          case "read":
            return project.readItem(item);
          case "sound": {
            const wanted = text(body, "what");
            if (wanted === "stop") return jobs.stop(id, item);
            if (wanted === "drop") return jobs.drop(id, item);
            const { title, from } = project.soundOf(item);
            return jobs.start(id, item, title, from, text(body, "service"), body.own === true);
          }
          case "colour":
            return project.setColour(item, colourOf(body) ?? null);
          case "recover":
            return project.recoverItem(item);
          case "attach":
            return project.attach(item, text(body, "to"), body.on === true);
          case "remove":
            return project.removeItem(item, true);
          case "restore":
            return project.removeItem(item, false);
          case "trash":
            return project.trashItem(item);
        }
      }
      if (what === "command" && item && method === "POST") {
        const action = text(body, "what");
        if (action !== "end" && action !== "release") throw new UserError("Unknown action.");
        return project.command(item, action);
      }
      if (what === "pin" && item && method === "POST") return project.setPinned(item, body.on === true);
      if (what === "private" && item && method === "POST") return project.setPrivate(item, body.on === true);
      if (what === "conversation" && item && method === "POST") {
        switch (path[4]) {
          case "ask":
            return project.ask(item, text(body, "id"), text(body, "question"), list(body.items), list(body.named));
          case "again":
            return project.again(item);
          case "decide":
            return project.decide(item, text(body, "action"), text(body, "key"), body.allow === true, body.forConversation === true, optional(body, "always"));
          case "answer":
            return project.answerAgent(item, text(body, "action"), text(body, "key"), { chosen: Array.isArray(body.chosen) ? body.chosen.slice(0, 20).map(Number) : [], words: optional(body, "words") ?? "", skip: body.skip === true });
          case "go-on":
            return project.goOn(item, body.go === true);
          case "name":
            return project.rename(item, text(body, "name"));
          case "save":
            return project.saveConversation(item, text(body, "id"));
          case "seen":
            return project.seen(item);
          case "remove":
            return { removed: await project.remove(item) };
          case "stop":
            return project.stop(item);
          case "mode": {
            const mode = text(body, "mode") as Mode;
            if (!["ask", "edits", "auto"].includes(mode)) throw new UserError("Unknown mode.");
            return project.setMode(item, mode);
          }
          case "instructions":
            return project.useNewInstructions(item);
          case "model":
            return db.set("model", await project.setModel(item, await wantedModel(body)));
        }
      }
    }
    return NOT_FOUND;
  }

  const server = Bun.serve({
    hostname: at,
    port,
    maxRequestBodySize: MAX_FILE,
    async fetch(request, server) {
      const url = new URL(request.url);
      const json = (value: unknown, status = 200) => Response.json(value ?? null, { status, headers: SAFE });
      // Another name in Host means a website pointed its own address at this computer.
      const host = request.headers.get("host");
      if (host !== `127.0.0.1:${server.port}` && host !== `localhost:${server.port}` && (!also || host !== also)) return json({ error: "Wrong address" }, 403);
      const origin = request.headers.get("origin");
      const own = `${host === also ? "https" : "http"}://${host}`;
      if (origin !== null && origin !== own) return json({ error: "Other websites are not allowed" }, 403);

      const file = request.method === "GET" ? files[url.pathname] : undefined;
      if (file) {
        const zip = /\bgzip\b/.test(request.headers.get("accept-encoding") ?? "");
        const headers: Record<string, string> = { ...SAFE, "content-type": file.type, vary: "accept-encoding" };
        if (zip) headers["content-encoding"] = "gzip";
        if (url.searchParams.get("v") === file.version) headers["cache-control"] = "private, max-age=31536000, immutable";
        return new Response(zip ? file.zipped : file.text, { headers });
      }
      if (request.method === "GET" && url.pathname === "/video") return new Response(VIDEO, { headers: VIDEOS });
      if (request.method === "GET" && url.pathname === "/frame") return new Response(FRAME, { headers: FRAMED });
      // Back from a sign-in. The browser comes from elsewhere, without our key. The secret in `state` says which one it is, and works once.
      if (request.method === "GET" && url.pathname === "/signed-in" && connections) {
        const page = (title: string, words: string, status = 200) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Wanderful</title><body style="font:16px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 20px"><h1 style="font-size:20px">${Bun.escapeHTML(title)}</h1><p>${Bun.escapeHTML(words)}`, { status, headers: { ...SAFE, "content-type": "text/html; charset=utf-8" } });
        try {
          return page(`You are signed in to ${await connections.signedIn(url.searchParams)}`, "You can close this page and go back to Wanderful. There, switch on the tools that agents may use.");
        } catch (error) {
          if (!(error instanceof UserError)) console.error("sign-in", error);
          return page("This did not work", error instanceof UserError ? error.message : "Something went wrong.", 400);
        }
      }
      if (!url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
      // The only thing that somebody without the key may ask.
      if (url.pathname === "/api/enter") {
        if (request.method === "GET") return json({ password: door?.open() ?? false });
        if (request.method !== "POST" || !door) return json({ error: "Not found" }, 404);
        if (Number(request.headers.get("content-length") ?? Infinity) > 2000) return json({ error: "This is too long." }, 413);
        try {
          return json({ key: await door.enter(((await request.json().catch(() => null)) as Body | null)?.password) });
        } catch (error) {
          if (!(error instanceof UserError)) console.error(error);
          return json({ error: error instanceof UserError ? error.message : "Something went wrong." }, error instanceof UserError ? 400 : 500);
        }
      }
      if (!same(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return json({ error: "Not signed in" }, 401);

      try {
        const path = url.pathname.slice(5).split("/").map(decodeURIComponent);
        if (path[0] === "projects" && path[2] === "live" && request.method === "GET") {
          const project = await projects.get(path[1]!);
          server.timeout(request, 0);
          return new Response(live((send, end) => project.watch({ send, end }), request.signal), {
            headers: { ...SAFE, "content-type": "application/x-ndjson" },
          });
        }
        if (path[0] === "projects" && path[2] === "picture" && request.method === "GET") {
          const project = await projects.get(path[1]!);
          const bytes = await project.picture(url.searchParams.get("of") ?? "");
          return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { ...SAFE, "content-type": imageType(bytes)! } });
        }
        // Files go as they are, in both directions.
        if (path[0] === "projects" && path[2] === "file") {
          const project = await projects.get(path[1]!);
          if (request.method === "POST" && !path[3]) return json(project.addFile(await request.bytes()));
          const bytes = request.method === "GET" ? await project.file(path[3] ?? "") : undefined;
          return bytes ? new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { ...SAFE, "content-type": "application/octet-stream" } }) : json({ error: "Not found" }, 404);
        }
        // A server may have to be started and load its model for this.
        if (path[0] === "services" && path[1] === "try") server.timeout(request, 0);
        if (path[0] === "plugins" && path[2] === "program") server.timeout(request, 0);
        // The script of a plugin has its own limit, and may have to wait for others.
        if (path[0] === "projects" && path[2] === "export") server.timeout(request, 0);
        if (request.method !== "GET" && request.method !== "POST") return json({ error: "Not found" }, 404);
        // Read first: an answer to a request that was not read leaves the connection stuck.
        const raw = request.method === "POST" ? await request.text() : "";
        if (raw.length > MAX_JSON) return json({ error: "This is too long." }, 413);
        let body: Body | null = {};
        try {
          if (raw) body = JSON.parse(raw);
        } catch {}
        const result = await call(request.method, path, body ?? {}, own);
        return result === NOT_FOUND ? json({ error: "Not found" }, 404) : result instanceof Response ? result : json(result);
      } catch (error) {
        if (error instanceof URIError) return json({ error: "Wrong address" }, 400);
        if (error instanceof Changed) return json({ error: error.message, text: error.text, stamp: error.stamp }, 409);
        if (error instanceof UserError) return json({ error: error.message }, 400);
        console.error(error);
        return json({ error: `Something went wrong: ${error instanceof Error ? error.message : error}` }, 500);
      }
    },
  });
  return server;
}

const NOT_FOUND = Symbol("not found");

/** Live events, one JSON object per line. A page that falls far behind is cut off, and gets everything when it reconnects. */
function live(watch: (send: (event: LiveEvent) => void, end: () => void) => () => void, signal: AbortSignal): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let stop = () => {};
  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        let ended = false;
        const send = (event: LiveEvent) => {
          if (ended) return;
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          // The first event is everything there is. Cutting that off would only repeat it.
          if (event.type !== "snapshot" && (controller.desiredSize ?? 0) < 0) {
            end();
          }
        };
        const end = () => {
          if (ended) return;
          stop();
          controller.close();
        };
        let unwatch = () => {};
        const ping = setInterval(() => send({ type: "ping" }), 15_000);
        stop = () => {
          ended = true;
          clearInterval(ping);
          unwatch();
        };
        unwatch = watch(send, end);
        if (ended) unwatch();
        signal.addEventListener("abort", () => stop());
      },
      cancel: () => stop(),
    },
    { highWaterMark: 64_000_000, size: (chunk) => chunk?.byteLength ?? 0 },
  );
}

/**
 * Opens a folder in Finder. Not with `-a Finder`: without a window open, that can succeed and show nothing.
 * A folder with an extension may be an app, which would start, so that one is only pointed at.
 */
async function showFolder(path: string): Promise<void> {
  if (process.platform !== "darwin") throw new UserError("This works only on a Mac.");
  const child = Bun.spawn(["/usr/bin/open", ...(extname(path) ? ["-R"] : []), path], { stdout: "ignore", stderr: "ignore" });
  if ((await child.exited) !== 0) throw new UserError("Finder could not open this folder. It may have been moved.");
}

/** The system's own folder window. Undefined when the user closes it. */
async function pickFolder(): Promise<string | undefined> {
  if (process.platform !== "darwin") throw new UserError("Type the folder's path instead.");
  const child = Bun.spawn(["osascript", "-e", 'POSIX path of (choose folder with prompt "Open a folder in Wanderful")'], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const path = (await new Response(child.stdout).text()).trim();
  return (await child.exited) === 0 && path ? path : undefined;
}
