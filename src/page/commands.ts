import type { Target } from "../ref-link.ts";
import type { Copy } from "./copy.ts";
import { createContext, useContext } from "react";
import type { Made } from "./incoming.ts";
import type { UserAnswer, Frame, Item, Mark, Mode, ModelRef, NodeLayout, Relation, AlwaysOffer, Tint } from "../shared.ts";

export type Branch = { id: string; from?: string; quote?: string; question: string; questionId: string; items?: string[]; /** Of these, the agent gets only the name. */ named?: string[]; /** Another one than it would get by itself. */ model?: ModelRef; /** The canvas it goes on. The open one, when it is not given. */ tab?: string; /** A branch goes on that canvas too, and not beside its parent. */ here?: boolean };

/** Everything the map can ask for. The map knows only this, not where it is running or who answers. */
export type Commands = {
  /** These resolve to whether it worked. A failure is shown to the user. */
  ask(conversation: string, question: string, id: string, items: string[], named?: string[]): Promise<boolean>;
  /** Asks an earlier question again with other words, in its place. */
  rewind(exchange: string, question: string, questionId: string, items: string[], named?: string[]): Promise<boolean>;
  /** `stay`: the user goes on reading, and is told where the answer is. */
  branch(branch: Branch, at?: { x: number; y: number; z?: number }, stay?: boolean): Promise<boolean>;
  again(conversation: string): void;
  decide(conversation: string, action: string, key: string, allow: boolean, forConversation: boolean, always?: AlwaysOffer["id"]): void;
  /** Answers what the agent asked. True once it was taken. */
  answer(conversation: string, action: string, key: string, answer: UserAnswer): Promise<boolean>;
  goOn(conversation: string, go: boolean): void;
  stop(conversation: string): void;
  setMode(conversation: string, mode: Mode): void;
  useNewInstructions(conversation: string): void;
  setModel(conversation: string, model: ModelRef): void;
  rename(conversation: string, name: string): void;
  remove(conversation: string): void;
  restore(conversations: string[]): void;
  /** Can be undone, unless `silent`. A locked box stays where it is. `said`: tells the user, with a button to undo it. `back`: what else happens when it is undone. */
  arrange(nodes: NodeLayout[], options?: { silent?: boolean; said?: string; back?: () => void }): void;
  /** Adds a frame at a place, or changes its title, its colour or whether it is there. Can be undone. */
  /** Tells the server how big boxes are here, for agents that arrange them. */
  measured(nodes: NodeLayout[]): void;
  setFrame(frame: Frame, place?: NodeLayout): void;
  /** Changes several of them, and where boxes are, in one step to undo. */
  setFrames(frames: Frame[], places?: NodeLayout[]): void;
  /** Adds lines between boxes, changes them, or takes them away. One step to undo. */
  setRelations(relations: Relation[], /** It belongs to a step that is there already. */ quiet?: boolean): void;
  /** Gives notes a colour, or takes it off. One step to undo. */
  setColour(ids: string[], colour: Tint | undefined): void;
  /** Adds marks, changes them, or takes them away. One step to undo, also together with those before it of the same `swipe`. When they are not taken, all is as before. */
  setMarks(marks: Mark[], swipe?: string): Promise<boolean>;
  /** Puts something on the map, or throws. The place comes from the map. */
  addItem(made: Made, layout: NodeLayout, attach: string | undefined, tab: string): Promise<void>;
  /** `based`: which content of its file was changed. Gives the new one, what somebody else wrote in between, or nothing when it failed. */
  editItem(id: string, text: string, based?: string): Promise<{ stamp?: string; theirs?: { text: string; stamp: string } } | undefined>;
  /** Gives the new content's hash, or nothing when it was not saved. */
  saveSketch(id: string, files: { file: Blob; small: Blob }, based: string): Promise<string | undefined>;
  /** New words for a text file or a note, from a plugin. `based`: the content that was changed. `before`: its words, when this is a step that can be undone. */
  saveData(id: string, text: string, based: string, plugin: string, before?: string): Promise<{ hash: string } | "conflict" | undefined>;
  /** Puts what could not be saved over somebody else's change in a box beside it. Without a name it is a note. */
  keepCopy(id: string, name: string | undefined, text: string): Promise<boolean>;
  /** Writes the last saved version of a file that is gone. */
  recoverItem(id: string): void;
  /** Gets the text of a link or a PDF, again when it is there already. */
  readItem(id: string): void;
  /** Turns the sound of a box into text, with the service that the button names. Gives what the user has to say yes to first, if anything. */
  hear(id: string, service: string, own?: boolean): Promise<string | undefined>;
  /** Stops that. `forget`: also what was written so far. */
  stopHearing(id: string, forget?: boolean): void;
  /** Makes a note of a conversation. */
  saveAsNote(conversation: string, layout: NodeLayout): void;
  removeItem(id: string): void;
  /** Takes it off the map for good, with its file in the computer's Trash. */
  trashItem(id: string): void;
  /** Takes several boxes off the map, as one step to undo. */
  removeAll(conversations: string[], items: string[]): void;
  /** Puts boxes and frames on another canvas, as one step to undo. `nodes`: where they go there. `fresh`: that canvas is made for them. `box`: where a box of that new canvas stays in their place. Gives whether they went. */
  moveTo(to: { id: string; name: string; fresh?: boolean }, items: string[], frames: string[], nodes: NodeLayout[], box?: NodeLayout): Promise<boolean>;
  /** Makes an empty canvas and a box of it on this one, as one step to undo. Gives whether it was made. */
  addCanvas(to: { id: string; name: string }, box: NodeLayout): Promise<boolean>;
  /** Makes copies on this canvas. `nodes`: where they go, by the ids of the copies. Gives whether they were made. */
  duplicate(items: [from: string, id: string][], frames: [from: string, id: string][], nodes: NodeLayout[]): Promise<boolean>;
  /** Whether agents see it when they look over the canvas. */
  setPrivate(id: string, on: boolean): void;
  /** Tells every conversation that this is on the canvas, or stops telling. */
  setPinned(id: string, on: boolean): void;
  /** Whether items go with a conversation's next question. One step to undo. `said`: tells the user, with a button to undo it. */
  attach(ids: string[], conversation: string, on: boolean, said?: string): void;
  /** Adds files from a field, beside its conversation. */
  addFiles(files: File[], conversation: string): void;
  saveFile(item: Item): void;
  /** Makes files of the canvas that is open, or only of these boxes, and gives them to the user. `hidden`: also of those that are hidden. */
  exportTo(to: { plugin: string; format: string; print?: true; png?: true }, ids?: string[], hidden?: boolean): void;
  /** Puts it on the clipboard and says so. */
  copy(what: Copy): void;
  /** Makes a conversation or an item the current one. */
  select(id: string): void;
  /** Goes to a box, an answer or a canvas anywhere in the project, or says that it is gone. */
  goTo(to: Target): void;
  /** Goes to a box, a frame or a line, near enough to read it. */
  showAt(id: string): void;
  /** Takes the mark of an agent off. Can be undone. */
  unmark(id: string): void;
  /** Goes to where a link in a note leads. When there is no such box yet, it offers to make that note, unless `only`. */
  followLink(name: string, note: Item, only?: boolean): void;
  /** Full screen: a conversation, or a note. */
  openReader(conversation: string, exchange?: string): void;
};

export const CommandsContext = createContext<Commands | undefined>(undefined);
export const useCommands = () => useContext(CommandsContext)!;

/** View mode: the canvas can be read and moved around in, and nothing on it can be changed by hand. */
export const ViewingContext = createContext(false);
export const useViewing = () => useContext(ViewingContext);
/** What view mode leaves: reading, answering an agent that waits or stopping it, and saving words that were written before it was turned on. */
const STAYS = new Set<keyof Commands>(["select", "goTo", "showAt", "followLink", "openReader", "copy", "saveFile", "exportTo", "decide", "answer", "goOn", "stop", "editItem", "setMarks", "saveSketch", "saveData", "keepCopy"]);
/** The controls are not shown in view mode. This refuses what comes another way, such as with a key. */
export function onlyViewing(act: Commands): Commands {
  /** Yes or no, but not what is allowed from now on. */
  const decide: Commands["decide"] = (conversation, action, key, allow) => act.decide(conversation, action, key, allow, false);
  const refuse = Object.fromEntries(Object.entries(act).map(([name, run]) => [name, STAYS.has(name as keyof Commands) ? run : async () => false])) as unknown as Commands;
  return {
    ...refuse,
    decide,
    followLink: (name, note) => act.followLink(name, note, true),
    // A place that was worked out for a new box is kept, so that it stays there.
    arrange: (nodes, options) => { if (options?.silent) act.arrange(nodes, options); },
    addItem: async () => { throw new Error("This is view mode. Switch to edit mode to add something."); },
  };
}
