import { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { chmodSync, closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Connections } from "./connections/connections.ts";
import { ModelAccess } from "./engine/models.ts";
import { Door } from "./password.ts";
import { Projects } from "./projects.ts";
import { type Page, serve } from "./server.ts";
import { Plugins } from "./plugins.ts";
import { Jobs } from "./services/jobs.ts";
import { ModelServers } from "./services/model-servers.ts";
import { Services } from "./services/services.ts";
import { AppDb } from "./store/app-db.ts";
import { appDir, personalHome, privateDir } from "./store/paths.ts";
import { realPath } from "./tools/rules.ts";
import { ownPorts } from "./tools/sandbox.ts";

const PORT = 4747;
type Running = { port: number; secret: string; pid?: number };

/** Asks the copy that is running. */
export type Call = <T>(path: string, body?: unknown) => Promise<T>;
export type App = { address(project?: string): string; add(path: string): Promise<string>; close(): Promise<void> };

/** Held for as long as we run. The system lets go of it even when we are killed. */
function lock(dir: string): Database | undefined {
  const db = new Database(join(dir, "lock.db"), { create: true });
  try {
    db.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE");
    return db;
  } catch {
    db.close();
    return undefined;
  }
}

const KEY_LASTS = 30 * 24 * 60 * 60_000;
/**
 * The key that a page needs. It outlives a restart, so pages that are open go on working, and it is made anew after a month. Deleting
 * the file and starting again shuts out every page that knows the old one. `known`: another program may have been told it.
 */
export function keyOf(dir: string, now = Date.now(), known = false): string {
  const file = join(dir, "key.json");
  try {
    const { secret, made } = JSON.parse(readFileSync(file, "utf8"));
    if (typeof secret === "string" && /^[\w-]{43}$/.test(secret) && made <= now && now - made < KEY_LASTS && !known) return secret;
  } catch {}
  const secret = randomBytes(32).toString("base64url");
  rmSync(file, { force: true });
  writeFileSync(file, JSON.stringify({ secret, made: now }), { mode: 0o600 });
  return secret;
}

const address = ({ port, secret }: Running, project?: string) =>
  `http://127.0.0.1:${port}/#key=${secret}${project ? `&project=${project}` : ""}`;

/** Whether some program is at a port of this computer. */
const answers = (port: number): Promise<boolean> =>
  Bun.connect({ hostname: "127.0.0.1", port, socket: { data() {} } }).then((socket) => (socket.end(), true), () => false);

const isThere = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** The copy that is already running, once it answers. */
async function other(dir: string, limit = 50): Promise<App & { call: Call }> {
  const file = join(dir, "server.json");
  for (let tries = 0; tries < limit; tries++, await Bun.sleep(100)) {
    if (!existsSync(file)) continue;
    const running = JSON.parse(readFileSync(file, "utf8")) as Running;
    // One that was killed leaves its file, and another program can be at its port by now.
    if (running.pid && !isThere(running.pid)) continue;
    const call = (path: string, body?: unknown) =>
      fetch(`http://127.0.0.1:${running.port}/api/${path}`, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${running.secret}` },
        body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : body ? JSON.stringify(body) : undefined,
      });
    if (!(await call("projects").catch(() => undefined))?.ok) continue;
    return {
      address: (project) => address(running, project),
      add: async (path) => {
        const answer = (await (await call("projects", { path, place: "suggested" })).json()) as { id?: string; error?: string };
        if (!answer.id) throw new Error(answer.error);
        return answer.id;
      },
      close: async () => {},
      call: async <T>(path: string, body?: unknown) => {
        const reply = await call(path, body);
        const answer = (await reply.json()) as T & { error?: string };
        if (reply.status === 404) throw new Error("The Wanderful that is running is an older version. Restart it.");
        if (!reply.ok) throw new Error(answer.error);
        return answer;
      },
    };
  }
  throw new Error("Wanderful is already running, but does not answer.");
}

/** The running copy. When there is none, one is started that goes on after we end. */
export async function running(self: string[]): Promise<App & { call: Call }> {
  const dir = privateDir(appDir());
  // While nobody holds the lock none is running, whatever the file of one that was killed says.
  const free = lock(dir);
  free?.close();
  const there = free ? undefined : await other(dir, 1).catch(() => undefined);
  if (there) return there;
  // Its address holds the key, so only what goes wrong is kept.
  const log = openSync(join(dir, "server.log"), "a", 0o600);
  spawn(self[0]!, [...self.slice(1), "--no-open"], { detached: true, stdio: ["ignore", "ignore", log], cwd: dir }).unref();
  closeSync(log);
  return other(dir, 150);
}

/** Starts the app, or finds the running one. `prepare` lets tests add a model. */
export async function start(page: Page, prepare?: (access: ModelAccess, db: AppDb) => Promise<void>): Promise<App & { own: boolean }> {
  const dir = privateDir(appDir());
  if (/\/(Mobile Documents|CloudStorage|Dropbox)(\/|$)/.test(realPath(dir)))
    console.warn(`Warning: ${dir} is in a synced folder. That can damage the database.`);
  const held = lock(dir);
  if (!held) return { ...(await other(dir)), own: false };

  const file = join(dir, "server.json");
  rmSync(file, { force: true });
  const db = await AppDb.open(dir);
  const access = await ModelAccess.open(dir, db);
  await prepare?.(access, db);
  const plugins = new Plugins();
  const served: ModelServers = new ModelServers(() => [...plugins.served(), ...services.served()], (all) => access.useServed(all, (one, signal) => served.take(one, signal)));
  const services = new Services({ read: (host) => access.serviceKey(host), write: (host, key) => access.setServiceKey(host, key) }, undefined, served, () => plugins.sounds());
  await services.tidy();
  served.tidy();
  const connections = new Connections({ read: (id) => access.connectionKeys(id), write: (id, keys) => access.setConnectionKeys(id, keys) });
  const projects = new Projects(dir, db, access.models, personalHome(), served.answers, connections);
  const jobs = new Jobs(services, projects.sounds);
  projects.hearWith(jobs);
  const usual = Number(process.env.WANDERFUL_PORT ?? PORT);
  // One that listens on all addresses does not stop us from taking the port, and was told the key just the same.
  const taken = usual > 0 && (await answers(usual));
  let secret = keyOf(dir, undefined, taken);
  const listen = (port: number) => serve({ port, secret, page, projects, access, db, services, jobs, served, connections, also: process.env.WANDERFUL_ALSO, at: process.env.WANDERFUL_LISTEN, door: new Door(dir, secret) });
  let server: ReturnType<typeof serve>;
  try {
    server = listen(taken ? 0 : usual);
  } catch {
    // The usual port is taken. Pages that are still open told their key to whoever is there now.
    secret = keyOf(dir, undefined, true);
    server = listen(0);
  }
  ownPorts.add(server.port!);
  // Also when it was taken: open pages still look for us there.
  if (usual) ownPorts.add(usual);
  // An address without a port means 443, which cannot be closed without closing the web.
  const also = Number(/:(\d+)$/.exec(process.env.WANDERFUL_ALSO ?? "")?.[1]);
  if (also) ownPorts.add(also);
  const running = { port: server.port!, secret, pid: process.pid };
  writeFileSync(file, JSON.stringify(running), { mode: 0o600 });
  chmodSync(file, 0o600);
  void projects.resume();
  return {
    own: true,
    address: (project) => address(running, project),
    add: async (path) => (await projects.add(path)).id,
    close: async () => {
      rmSync(file, { force: true });
      await server.stop(true);
      await jobs.close();
      await projects.close();
      await connections.close();
      await served.close();
      await db.close();
      held.close();
    },
  };
}
