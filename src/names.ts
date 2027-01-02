/** Signs that turn the text around or cannot be seen could make it say something else than it holds. */
export const UNSEEN = /[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/**
 * The name of a box as agents get it. The title of a page can be anything, and it stands inside quotes and brackets that are
 * Wanderful's own. So it cannot have those that end them, or it could go on as if Wanderful or the user said the rest.
 */
export const nameFor = (title: string): string => title.replace(UNSEEN, "").replace(/[\s\p{Cc}]+/gu, " ").replace(/"/g, "”").replace(/\[/g, "(").replace(/\]/g, ")").trim();

/** Whether a path can stand in those words as it is, because an agent has to use it exactly. `[id].tsx` is an ordinary name. */
export const isPlainPath = (path: string): boolean => !/["\p{Cc}]|\]\s/u.test(path) && path.replace(UNSEEN, "") === path;

/** For a link of which only the address is known. An agent should neither guess what is there nor think that it was read. */
export const NOT_READ = "Only the address: nothing behind it was read, so do not say what is there. If the question needs it, canvas_open with fetch asks the user.";
/** The same for an agent in another program, which cannot ask. */
export const NOT_READ_THERE = "Only the address: nothing behind it was read, so do not say what is there. The user can fetch it with “Get the text” in the menu of this box.";
/** For a box that a plugin could read which is not on. An agent can say so, and do nothing about it. */
export const couldRead = (plugin: string) => ` The plugin ${plugin} could read it and is not on. Only the user can turn it on: in this box, or in Settings under Plugins. Say so if the question needs it.`;
/** For a recording. */
export const NOT_HEARD = "Only the name: what is said in it was not written down, so do not say what it is.";
export const ASK_TO_HEAR = " If the question needs it, canvas_open with fetch asks the user.";
