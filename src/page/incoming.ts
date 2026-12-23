import type { NewItem } from "../shared.ts";

/** One thing that was pasted, dropped or picked. `plain`: the user asked for text and nothing cleverer. */
/** `path`: a file that is already in the project. */
export type Piece = { file?: File; text?: string; plain?: boolean; path?: string };
/** What to make of it. Files are sent to the project before the box is made. */
export type Made = Pick<NewItem, "kind" | "text" | "name" | "from" | "pin"> & { file?: Blob; small?: Blob };
/** Returns nothing to leave the piece to the next handler. */
export type Handler = (piece: Piece) => Made | undefined | Promise<Made | undefined>;

const MAX_EDGE = 2000;
const MAX_IMAGE = 3_500_000;
const MAX_FILE = 50_000_000;
const SENDABLE = /^image\/(png|jpeg|gif|webp)$/;

/** Pictures the browser can show. Large ones and other kinds get a copy that agents can be sent. */
const picture: Handler = async ({ file }) => {
  if (!file?.type.startsWith("image/")) return undefined;
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    const known = await image.decode().then(() => true, () => false);
    if (!known) return undefined;
    // A drawing without a size of its own.
    const [w, h] = [image.naturalWidth || 1000, image.naturalHeight || 1000];
    const made = { kind: "image" as const, name: file.name || "Picture", file };
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
    if (SENDABLE.test(file.type) && scale === 1 && file.size <= MAX_IMAGE) return made;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const draw = canvas.getContext("2d")!;
    draw.drawImage(image, 0, 0, canvas.width, canvas.height);
    const copy = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.88));
    let small = await copy("image/png");
    if (!small || small.size > MAX_IMAGE) {
      // JPEG has no see-through parts, and they would turn black.
      draw.globalCompositeOperation = "destination-over";
      draw.fillStyle = "#fff";
      draw.fillRect(0, 0, canvas.width, canvas.height);
      small = await copy("image/jpeg");
    }
    return small ? { ...made, small } : undefined;
  } finally {
    URL.revokeObjectURL(address);
  }
};
const anyFile: Handler = ({ file }) => file && { kind: "file", name: file.name || "File", file };
const link: Handler = ({ text, plain }) => (!plain && text && /^https?:\/\/\S+$/i.test(text.trim()) && URL.canParse(text.trim()) ? { kind: "link", text: text.trim() } : undefined);
const note: Handler = ({ text }) => (text?.trim() ? { kind: "note", text } : undefined);

const general = [picture, anyFile, link, note];
const plugins: Handler[] = [];
/** Puts a handler ahead of the general ones. The one added last is asked first. */
export const register = (handler: Handler) => void plugins.unshift(handler);

/** A list may hold a word or two about each link. What has more is a text that happens to have links. */
const MAX_BESIDE = 160;
/**
 * The web links in a pasted list, each once and in order. Nothing when it is not a list: fewer than two links, or a text in which
 * most lines have none. The names in a Markdown list are left out, because a link's box finds its own.
 */
export function linksIn(text: string): string[] {
  const lines = text.split(/\r\n|[\n\r]/).filter((line) => line.trim());
  const found = lines.map((line) => {
    // "a,b" and "a;b" are two links, but one address may have another inside it.
    const links = (line.match(/https?:\/\/[^\s<>"“”]+/gi) ?? []).flatMap((one) => one.split(/[,;|](?=https?:\/\/)/i)).map(trimmed).filter((one) => URL.canParse(one));
    return { links, beside: links.reduce((rest, one) => rest.replace(one, ""), line).trim().length };
  });
  const all = [...new Set(found.flatMap(({ links }) => links))];
  const listed = found.filter(({ links }) => links.length).length * 2 >= lines.length && found.every(({ beside }) => beside <= MAX_BESIDE);
  return all.length > 1 && listed ? all : [];
}
/** Without what belongs to the sentence or the list around it. A bracket stays when it was opened in the address. */
function trimmed(address: string): string {
  let end = address.replace(/[.,;:!?'*_]+$/, "");
  for (const [open, close] of [["(", ")"], ["[", "]"]] as const)
    while (end.endsWith(close) && end.split(close).length > end.split(open).length) end = end.slice(0, -1).replace(/[.,;:!?'*_]+$/, "");
  return end;
}

export async function makeOf(piece: Piece): Promise<Made | undefined> {
  if (piece.path !== undefined) return { kind: "file", from: piece.path };
  if (piece.file && piece.file.size > MAX_FILE) throw new Error(`“${piece.file.name}” is larger than 50 MB.`);
  // A folder looks like a file until it is read.
  if (piece.file) await piece.file.slice(0, 1).arrayBuffer().catch(() => { throw new Error(`“${piece.file!.name}” cannot be read. Folders cannot be added.`); });
  for (const handler of [...plugins, ...general]) {
    const made = await handler(piece);
    if (made) return made;
  }
  return undefined;
}

/** What a paste or a drop holds. Call it at once: the browser empties the data right after the event. */
export function piecesOf(data: DataTransfer | null, plain = false): Piece[] {
  if (!data) return [];
  const text = data.getData("text/plain") || (data.getData("text/uri-list").split("\n").find((line) => line && !line.startsWith("#")) ?? "");
  // Office apps and browsers add a picture of the text that was copied. The text is what was meant.
  const files = [...data.files];
  if (files.length && !(text.trim() && files.every((file) => file.type.startsWith("image/")) && data.types.includes("text/html") && !/^https?:\/\/\S+$/.test(text.trim()))) return files.map((file) => ({ file }));
  return text.trim() ? [{ text, plain }] : [];
}
