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

/** The id of a YouTube video, and where in it to start. */
export function videoOf(address: string): { id: string; start: number } | undefined {
  const url = URL.parse(address);
  const host = url?.hostname.replace(/^(www|m|music)\./, "");
  const id = host === "youtu.be" ? url!.pathname.slice(1) : host === "youtube.com" ? (url!.searchParams.get("v") ?? url!.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1]) : undefined;
  if (!id || !/^[\w-]{11}$/.test(id)) return undefined;
  const [, h = 0, m = 0, s = 0] = (url!.searchParams.get("t") ?? url!.searchParams.get("start") ?? "").match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/) ?? [];
  return { id, start: Number(h) * 3600 + Number(m) * 60 + Number(s) };
}
