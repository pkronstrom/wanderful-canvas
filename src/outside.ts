import { Changed, UserError } from "./errors.ts";
import { shortId } from "./items.ts";
import { nameFor } from "./names.ts";
import type { Project } from "./runs.ts";
import type { ItemKind } from "./shared.ts";

/** What comes with a change. Everything was sent as text. */
export type Wanted = Partial<Record<"kind" | "text" | "name" | "file" | "box" | "to" | "stamp", string>>;
type Change = (project: Project, tab: string, wanted: Wanted) => Promise<string>;

const need = (wanted: Wanted, key: keyof Wanted): string => {
  const value = wanted[key];
  if (value === undefined) throw new UserError(`This needs ${key}.`);
  return value;
};
const said = ({ id, title }: { id: string; title: string }) => `${shortId(id)} "${nameFor(title)}"`;
const KINDS: readonly ItemKind[] = ["link", "note", "image", "file"];

const connect = (on: boolean): Change => async (project, tab, wanted) => {
  const [item, to] = [project.outsideItem(tab, need(wanted, "box")), project.outsideConversation(tab, need(wanted, "to"))];
  await project.attach(item.id, to.id, on);
  return on ? `Connected ${said(item)} to ${said(to)}. It goes with the next question there.` : `${said(item)} is not connected to ${said(to)} any more.`;
};

/**
 * What agents in other programs can change on a canvas: each of these is something the page does too, through the same method, so the rules are
 * the same. Left out are the choices that are the user's own: questions, answers to agents that ask, pins, what is hidden, modes and models,
 * and emptying the bin.
 */
export const CHANGES: Record<string, Change> = {
  add: async (project, tab, wanted) => {
    const kind = need(wanted, "kind") as ItemKind;
    if (!KINDS.includes(kind)) throw new UserError("Unknown kind.");
    if (kind === "note" && !wanted.text?.trim()) throw new UserError("This note is empty.");
    const attach = wanted.to === undefined ? undefined : project.outsideConversation(tab, wanted.to).id;
    const id = crypto.randomUUID();
    await project.fromOutside(id, "added", () => project.addItem({ id, tab, kind, text: wanted.text, name: wanted.name, attach, file: wanted.file === undefined ? undefined : { hash: wanted.file, mime: "" } }));
    return `Added ${kind} ${said(project.outsideItem(tab, id))}.`;
  },
  update: async (project, tab, wanted) => {
    const again = "This note was changed since you read it. Nothing was saved. Read it again and work with what it says now.";
    const text = need(wanted, "text");
    if (!text.trim()) throw new UserError("This would leave the note empty. Remove it instead.");
    const item = await project.outsideNote(tab, need(wanted, "box"));
    if (stampOf(item.stamp) !== need(wanted, "stamp")) throw new UserError(again);
    try {
      await project.fromOutside(item.id, "changed", () => project.editItem(item.id, text, item.stamp, true));
    } catch (error) {
      throw error instanceof Changed ? new UserError(again) : error;
    }
    const now = await project.outsideNote(tab, item.id);
    return `Updated note ${said(now)}.\nStamp: ${stampOf(now.stamp)}`;
  },
  remove: async (project, tab, wanted) => {
    const one = project.outsideBox(tab, need(wanted, "box"));
    const more = one.item ? 0 : (await project.remove(one.id, true)).length - 1;
    if (one.item) await project.removeItem(one.id, true);
    return `Moved ${said(one)}${more ? ` and ${more} that branched from it` : ""} to the bin. \`restore\` brings it back.`;
  },
  restore: async (project, tab, wanted) => {
    const one = project.outsideBox(tab, need(wanted, "box"), true);
    await (one.item ? project.removeItem(one.id, false) : project.restore([one.id], true));
    return `Restored ${said(one)}.`;
  },
  connect: connect(true),
  disconnect: connect(false),
  rename: async (project, tab, wanted) => {
    const name = need(wanted, "name");
    if (!name.trim()) throw new UserError("Give it a name.");
    if (wanted.box === undefined) await project.renameTab(tab, name);
    else await project.rename(project.outsideConversation(tab, wanted.box).id, name);
    return "Renamed.";
  },
};

/** Says which words of a note were read. Short enough to pass on, long enough to tell them apart. */
export const stampOf = (stamp: string | undefined) => stamp?.slice(0, 16) ?? "none";
