import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { inGit } from "./canvas/folder.ts";
import { fileName, freeName } from "./canvas/names.ts";
import type { Connections } from "./connections/connections.ts";
import type { Models } from "./engine/models.ts";
import { Project, UserError } from "./runs.ts";
import type { Choice, ModelRef, Place, ProjectInfo, ProjectListItem, Helpers, SkillsState, SwitchSkill } from "./shared.ts";
import { hearsWith } from "./fetch-text.ts";
import { Plugins } from "./plugins.ts";
import { soundFromFile } from "./services/fetch.ts";
import type { Jobs, Place as Sounds } from "./services/jobs.ts";
import type { Answers } from "./services/model-servers.ts";
import { Skills } from "./skills.ts";
import type { AppDb } from "./store/app-db.ts";
import { appDir, canvasesDir } from "./store/paths.ts";
import { isInside, realPath } from "./tools/rules.ts";

function fullPath(input: string): string {
  const path = input.trim().replace(/^~(?=\/|$)/, homedir());
  if (!isAbsolute(path)) throw new UserError("Give the folder's full path, such as ~/Projects/garden.");
  return realPath(resolve(path));
}

/** An empty folder is there for the canvas. One with files in it belongs to something else. */
function suggest(path: string): { suggested: Place; git: boolean } {
  const git = inGit(path);
  const empty = readdirSync(path).every((name) => name === ".DS_Store" || name === ".localized");
  return { suggested: empty && !git ? "expanded" : "contained", git };
}

/** Every project the app knows, and the open ones. */
export class Projects {
  private open = new Map<string, Promise<Project>>();
  private ready = new Map<string, Project>();

  private skills: Skills;
  private jobs?: Jobs;

  /** `home`: where the user's own skills are looked for, if anywhere. `answers`: hears of every answer that is wanted. */
  constructor(private dir: string, private db: AppDb, private models: Models, home?: string, private answers?: Answers, private connections?: Connections) {
    this.skills = new Skills(home, { read: () => db.setting("skills"), write: (chosen) => db.set("skills", chosen) });
  }

  /** The skills of a project and the user's own, or only those. */
  async skillsIn(project?: string): Promise<SkillsState> {
    await this.skills.load();
    return project === undefined ? this.skills.state() : (await this.get(project)).skillsState();
  }
  async setSkill(skill: SwitchSkill, project?: string): Promise<SkillsState> {
    if (skill.from === "project" && project === undefined) throw new UserError("Open the project first.");
    // Before anything is stored, so a project that is not there leaves nothing behind.
    if (project !== undefined) await this.get(project);
    await this.skills.set(skill, project);
    this.instructionsChanged();
    return this.skillsIn(project);
  }
  /** Skills or plugins were switched on or off, and open conversations may have started with others. */
  instructionsChanged(): void {
    for (const one of this.ready.values()) one.skillsChanged();
  }

  async list(): Promise<ProjectListItem[]> {
    return (await this.db.projects()).map((info) => ({
      ...info,
      missing: !existsSync(info.path),
      status: this.ready.get(info.id)?.status(),
      canvases: this.countCanvases(info.id),
    }));
  }
  /** Nothing when it cannot be read: the list still shows the project. */
  private countCanvases(id: string): number | undefined {
    try {
      return this.canvasesOf(id).length;
    } catch {
      return undefined;
    }
  }
  /** The canvases of a project in their order, from its file, so it is not opened. */
  private canvasesOf(id: string): { id: string; name: string }[] {
    const file = join(this.folder(id), "project.db");
    if (!existsSync(file)) return [];
    const db = new Database(file, { readonly: true });
    try {
      return db.query("SELECT id, name FROM map WHERE removed_at IS NULL ORDER BY position, rowid").all() as { id: string; name: string }[];
    } finally {
      db.close();
    }
  }

  private folderAt(input: string): string {
    const real = fullPath(input);
    if (!statSync(real, { throwIfNoEntry: false })?.isDirectory()) throw new UserError(`There is no folder at ${input}`);
    if (isInside(realPath(appDir()), real) || isInside(realPath(appDir()), realPath(join(real, ".wanderful")))) throw new UserError("Wanderful keeps its own data here. Choose another folder.");
    return real;
  }

  /** The project for a folder the user named, or what to ask before it becomes one. */
  async look(input: string): Promise<ProjectInfo | Choice> {
    const path = this.folderAt(input);
    return (await this.db.known(path)) ? this.db.projectAt(path, "contained") : { choose: true, path, ...suggest(path) };
  }

  /** Adds or finds the project for a folder. `place` counts only when it is new. */
  add(input: string, place?: Place): Promise<ProjectInfo> {
    const path = this.folderAt(input);
    return this.db.projectAt(path, place ?? suggest(path).suggested);
  }

  /** A canvas with a folder of its own, named after what it is about. */
  async newCanvas(about = ""): Promise<ProjectInfo> {
    const place = await this.canvases();
    const line = about.trim().split("\n")[0]!;
    const words = line.length > 60 ? line.slice(0, 60).replace(/\s\S*$/, "") : line;
    const name = words ? fileName(words, "") : `Canvas ${new Date().toLocaleDateString("sv-SE")}`;
    try {
      mkdirSync(place, { recursive: true });
      const path = join(place, freeName(name, (name) => existsSync(join(place, name))));
      mkdirSync(path);
      return await this.db.projectAt(realPath(path), "expanded");
    } catch (error) {
      if (error instanceof UserError) throw error;
      throw new UserError(`No folder could be made in ${place}. Choose another place for new canvases.`);
    }
  }

  /** Where new canvases go. */
  async canvases(): Promise<string> {
    return (await this.db.setting<string>("canvases")) ?? canvasesDir();
  }

  async setCanvases(input: string): Promise<void> {
    const path = fullPath(input);
    if (path === "/" || path === realPath(homedir()) || isInside(realPath(this.dir), path)) throw new UserError("Choose a folder just for canvases, such as ~/Wanderful.");
    const found = statSync(path, { throwIfNoEntry: false });
    if (found && !found.isDirectory()) throw new UserError(`${input} is not a folder.`);
    await this.db.set("canvases", path);
  }

  /** A new canvas in the project of a folder. `id` names it for later, also after a restart. */
  async scratch(path: string, name: string, brief: string, model: ModelRef | undefined): Promise<{ id: string; project: string; tab: string; conversation: string }> {
    if (this.folderAt(path) === realPath(homedir())) throw new UserError("Start this from a project folder.");
    const { id } = await this.add(path);
    const made = await (await this.get(id)).scratch(name, brief, model);
    return { ...made, project: id, id: `${id.slice(0, 8)}-${made.tab.slice(0, 8)}` };
  }
  /** The canvases of the project a folder is in, or of every project, by the ids `scratched` takes. Reads the files, so no project is opened or added. */
  async canvasList(input: string, all: boolean): Promise<string> {
    const folder = fullPath(input);
    const known = (await this.db.projects()).filter((one) => existsSync(one.path));
    // The nearest one, when a project is inside another.
    const own = known.filter((one) => isInside(one.path, folder)).sort((a, b) => b.path.length - a.path.length).slice(0, 1);
    const lists = (all ? known : own).flatMap(({ id, name, path }) => {
      try {
        const rows = this.canvasesOf(id);
        return rows.length ? [`${name} (${path})\n${rows.map((one) => `  ${id.slice(0, 8)}-${one.id.slice(0, 8)}  ${one.name}`).join("\n")}`] : [];
      } catch (error) {
        return [`${name} (${path})\n  Could not be read: ${error instanceof Error ? error.message : error}`];
      }
    });
    return lists.join("\n\n") || (all ? "There are no canvases yet." : "This folder has no canvases. `wanderful list --all` shows those of every project.");
  }
  async scratched(id: string): Promise<{ project: Project; projectId: string; tab: string }> {
    const [, start, tab] = /^([\w]{8})-([\w]{8})$/.exec(id) ?? [];
    const found = start ? (await this.db.projects()).filter((one) => one.id.startsWith(start)) : [];
    if (found.length !== 1) throw new UserError("There is no such canvas.");
    const project = await this.get(found[0]!.id);
    return { project, projectId: found[0]!.id, tab: project.tabLike(tab!) };
  }

  /** Changes whether a canvas is right in its folder or kept apart in it. */
  /** What it is called here. Its folder keeps its own name. */
  async rename(id: string, wanted: string): Promise<void> {
    const name = [...wanted.trim().replace(/\s+/g, " ")].slice(0, 120).join("");
    if (!name) throw new UserError("Give it a name.");
    const project = await this.get(id);
    await this.db.setName(id, name);
    project.setName(name);
  }

  /** Takes a project off the list, with its canvases and chats. The folder and all that is in it stay. The page asked before. */
  async remove(id: string): Promise<void> {
    if (!(await this.db.project(id))) throw new UserError("This project is not in the list.");
    const project = await this.open.get(id)?.catch(() => undefined);
    if (project?.status()) throw new UserError("An agent is still working or waiting here. Stop it first.");
    // Nobody can open it in the middle of this.
    const going = Promise.reject<Project>(new UserError("This project is being deleted."));
    going.catch(() => {});
    this.open.set(id, going);
    try {
      for (const item of this.jobs?.itemsOf(id) ?? []) await this.jobs!.drop(id, item);
      await project?.close();
      const data = this.folder(id);
      if (existsSync(data)) await (Project.hasTrash ? Project.trash(data) : rmSync(data, { recursive: true }));
      await this.db.removeProject(id);
    } finally {
      this.ready.delete(id);
      this.open.delete(id);
    }
  }

  async setPlace(id: string, place: Place): Promise<void> {
    await (await this.get(id)).setPlace(place, () => this.db.setPlace(id, place));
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
    await this.skills.load();
    const project = await Project.open(info, this.folder(id), this.models, (message) => console.error(`${info.name}: ${message}`), () => {
      this.ready.delete(id);
      this.open.delete(id);
    }, () => this.db.setting<Helpers>("summaries"), this.skills, hearsWith(() => this.jobs, id), this.answers, this.connections);
    project.hearing = (item) => this.jobs?.hearing(id, item);
    for (const item of this.jobs?.itemsOf(id) ?? []) project.heard(item);
    return project;
  }

  /** What turns sound into text tells the boxes about it, and goes on with what was in the middle. */
  hearWith(jobs: Jobs): void {
    this.jobs = jobs;
    jobs.resume();
  }
  readonly sounds: Sounds = {
    has: async (id, item) => (await this.get(id)).has(item),
    keep: async (id, item, from, said) => (await this.get(id)).keepSaid(item, from, said),
    // Only a project that is open has a page to tell.
    tell: (id, item) => this.ready.get(id)?.heard(item),
    check: (from) => { if (from.kind === "link") new Plugins().sound(from); },
    fetch: async (id, from, dir, over, tell) => from.kind === "link" ? new Plugins().getSound(from, dir, over, tell) : soundFromFile(await (await this.get(id)).file(from.hash), dir),
  };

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
