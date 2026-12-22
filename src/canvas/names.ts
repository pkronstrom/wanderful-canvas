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
/** File systems of Macs and Windows see no difference between these. */
export const sameName = (path: string) => path.normalize("NFC").toLowerCase();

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

/** `name`, or the first numbered one that is not taken. */
export function freeName(name: string, taken: (name: string) => boolean): string {
  if (!taken(name)) return name;
  const [stem, extension] = split(name);
  for (let number = 2; ; number++) if (!taken(`${stem} ${number}${extension}`)) return `${stem} ${number}${extension}`;
}
