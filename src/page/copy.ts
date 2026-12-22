import { transcriptOf } from "../canvas/index-file.ts";
import type { Exchange, Item } from "../shared.ts";
import { bytesOf } from "./api.ts";

/** What an answer says, without the steps in between. */
export const answerOf = (exchange: Exchange | undefined) => exchange?.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n").trim() ?? "";
/** A conversation as Markdown. */
export const wholeOf = (name: string, exchanges: Exchange[]) => transcriptOf(name, exchanges);

export type Copy = { label: string; said: string; type: "text/plain" | "image/png"; from: () => string | Promise<string | Blob> };

const words = async (hash: string) => new TextDecoder().decode(await bytesOf(hash));

/** Browsers take only PNG pictures. */
async function png(item: Item): Promise<Blob> {
  // Not every browser can draw an SVG here, so its copy is used.
  const from = item.file!.mime === "image/svg+xml" && item.small ? item.small : item.file!;
  const picture = await createImageBitmap(new Blob([await bytesOf(from.hash)], { type: from.mime }));
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext("2d")!.drawImage(picture, 0, 0);
  return new Promise((done, failed) => canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error("This picture could not be copied."))), "image/png"));
}

/** What can be copied from a box. Nothing for a file that has no text. */
export function copiesOf(item: Item): Copy[] {
  const text = (label: string, said: string, from: Copy["from"]): Copy => ({ label, said, type: "text/plain", from });
  const pdf = item.kind === "file" && (/pdf$/i.test(item.file?.mime ?? "") || /\.pdf$/i.test(item.title));
  if (item.kind === "note") return item.text.trim() ? [text("Copy the text", "Copied the text", () => item.text)] : [];
  if (item.kind === "link") return [text("Copy the address", "Copied the address", () => item.text), ...(item.file ? [text("Copy the text of the page", "Copied the text", () => words(item.file!.hash))] : [])];
  if (item.kind === "image") return item.file ? [{ label: "Copy the picture", said: "Copied the picture", type: "image/png", from: () => png(item) }] : [];
  const readable = pdf ? item.small : item.gives !== "name" ? item.file : undefined;
  return readable ? [text("Copy the text", "Copied the text", () => words(readable.hash))] : [];
}

/** To be called right from the click: Safari allows it only then, so what is still on its way is handed over as a promise. */
export async function copy({ type, from }: Pick<Copy, "type" | "from">): Promise<void> {
  if (!navigator.clipboard?.write) throw new Error("The browser does not allow copying here.");
  const content = Promise.resolve(from()).then((found) => (typeof found === "string" ? new Blob([found], { type }) : found));
  try {
    await navigator.clipboard.write([new ClipboardItem({ [type]: content })]);
  } catch (error) {
    await content; // what went wrong with loading it says more
    throw error instanceof DOMException ? new Error("The browser did not allow copying.") : error;
  }
}
