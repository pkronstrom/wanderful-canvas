import { Database } from "bun:sqlite";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { Models } from "./engine/models.ts";
import { Project, UserError } from "./runs.ts";
import type { ProjectInfo, ProjectListItem } from "./shared.ts";
import type { AppDb } from "./store/app-db.ts";
import { realPath } from "./tools/rules.ts";

/** Every project the app knows, and the open ones. */
export class Projects {
  private open = new Map<string, Promise<Project>>();
  private ready = new Map<string, Project>();

  constructor(private dir: string, private db: AppDb, private models: Models) {}

  async list(): Promise<ProjectListItem[]> {
    return (await this.db.projects()).map((info) => ({
      ...info,
      missing: !existsSync(info.path),
      status: this.ready.get(info.id)?.status(),
    }));
  }

  /** Adds or finds the project for a folder the user named. */
  add(input: string): Promise<ProjectInfo> {
    const path = input.trim().replace(/^~(?=\/|$)/, homedir());
    if (!isAbsolute(path)) throw new UserError("Give the folder's full path, such as ~/Projects/garden.");
    const real = realPath(resolve(path));
    if (!statSync(real, { throwIfNoEntry: false })?.isDirectory()) throw new UserError(`There is no folder at ${input}`);
    return this.db.projectAt(real);
  }

  get(id: string): Promise<Project> {
    const known = this.open.get(id);
    if (known) return known;
    const opening = this.start(id);
    this.open.set(id, opening);
    opening.then(
      (project) => this.ready.set(id, project),
      () => this.open.delete(id),
    );
    return opening;
  }

  private async start(id: string): Promise<Project> {
    const info = await this.db.project(id);
    if (!info) throw new UserError("This project is not in the list.");
    if (!existsSync(info.path)) throw new UserError(`The folder ${info.path} is gone.`);
    return Project.open(info, this.folder(id), this.models, (message) => console.error(`${info.name}: ${message}`), () => {
      this.ready.delete(id);
      this.open.delete(id);
    });
  }

  /** Opens the projects that were in the middle of something, so their answers go on without the page. */
  async resume(): Promise<void> {
    for (const { id, path, name } of await this.db.projects()) {
      const file = join(this.folder(id), "project.db");
      if (!existsSync(file) || !existsSync(path)) continue;
      try {
        const db = new Database(file, { readonly: true });
        const busy = db.query("SELECT 1 FROM run WHERE ended_at IS NULL LIMIT 1").get();
        db.close();
        if (busy) await this.get(id);
      } catch (error) {
        console.error(`${name}: could not be continued: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  async close(): Promise<void> {
    await Promise.all([...this.ready.values()].map((project) => project.close()));
  }

  private folder = (id: string) => join(this.dir, "projects", id);
}
