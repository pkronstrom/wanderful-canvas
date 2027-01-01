/** Names that would turn a box into instructions for agents, or hide the index. */
const RESERVED = /^(agents|claude|canvas)$/i;
const UNSAFE = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;

/** Cuts at whole characters. File systems count bytes, and allow 255. */
function short(text: string, characters: number, bytes: number): string {
  let out = "";
  let count = 0;
  for (const { segment } of new Intl.Segmenter().segment(text)) {
    if (++count > characters || Buffer.byteLength(out + segment) > bytes) break;
    out += segment;
  }
  return out;
}
const split = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] as const : [name, ""] as const;
};
/** A readable file name for a title. */
export function fileName(title: string, extension: string): string {
  const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/^[. ]+|[. …]+$/g, "");
  const stem = tidy(short(tidy(title.normalize("NFC").replace(UNSAFE, " ")), 80, 200)) || "Note";
  return `${RESERVED.test(stem) ? `${stem} note` : stem}${extension}`;
}

/** The name of a file that was dropped, kept as it is where that is safe. `.env` stays `.env`, so it is still seen as secret. */
export function keptName(name: string): string {
  const clean = name.normalize("NFC").replace(/[/\\\u0000-\u001f\u007f]/g, " ").trim();
  if (!clean || /^\.+$/.test(clean)) return "File";
  const [stem, extension] = split(clean);
  const end = short(extension, 20, 40);
  return `${short(stem, 150, 200)}${/^\.md$/i.test(end) && RESERVED.test(stem) ? " file" : ""}${end}`;
}

/** Has a meaning of its own on the canvas, or is not searched for files that were moved. */
const NOT_A_TAB = /^(files|conversations|node_modules|dist|build|target|__pycache__)$/i;
/** Whether the user can keep the canvas's files in a folder with this name. */
export const isFolderName = (name: string) => name === keptName(name) && !/[\\:*?"<>|]|[. ]$/.test(name) && !/^\.git/i.test(name) && !NOT_A_TAB.test(name);
/** A folder for a tab. A dot in its name is not an extension. */
export function folderName(title: string, taken: (name: string) => boolean): string {
  const name = fileName(title, "");
  for (let number = 1; ; number++) {
    const wanted = number === 1 ? name : `${name} ${number}`;
    if (!NOT_A_TAB.test(wanted) && !taken(wanted)) return wanted;
  }
}

/** `name`, or the first numbered one that is not taken. */
export function freeName(name: string, taken: (name: string) => boolean): string {
  if (!taken(name)) return name;
  const [stem, extension] = split(name);
  for (let number = 2; ; number++) if (!taken(`${stem} ${number}${extension}`)) return `${stem} ${number}${extension}`;
}
