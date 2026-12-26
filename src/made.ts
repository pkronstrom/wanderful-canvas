import { fileName } from "./canvas/names.ts";
import { UserError } from "./errors.ts";
import { imageType } from "./items.ts";
import type { Board, Format } from "./plugin-api.ts";
import { zipOf } from "./zip.ts";

/** The file of a box. `small`: of a picture, the smaller copy where there is one. */
export type ContentOf = (box: string, small?: boolean) => Promise<Uint8Array | undefined>;
export type TextFile = { name: string; text: string };
const MAX_MADE = 20;
const MAX_ZIPPED = 5000;
/** Bytes of all contents together, in text and in a zip. */
const [MAX_WITHIN, MAX_IN_ZIP] = [60_000_000, 300_000_000];
const TOO_MUCH = "The files of these boxes are too much for one export. Choose fewer boxes.";

type Raw = { name?: unknown; text?: unknown; box?: unknown } | null;
const filesIn = (raw: unknown, most: number): Raw[] => {
  const files = (raw as { files?: unknown } | null | undefined)?.files;
  if (!Array.isArray(files) || !files.length) throw new UserError("It gave no files.");
  if (files.length > most) throw new UserError("It gave too many files.");
  return files;
};
const unique = <T extends { name: string }>(files: T[]): T[] => {
  if (new Set(files.map(({ name }) => name.normalize("NFC").toLowerCase())).size < files.length) throw new UserError("It gave two files with the same name.");
  return files;
};
const boxIn = (board: Board, box: unknown): string => {
  if (typeof box !== "string" || !board.boxes.some(({ id }) => id === box)) throw new UserError("It named a box that it was not given.");
  return box;
};

/** Puts the pictures of boxes in their places in a text. A plugin only says where they go, and never sees them. */
async function filled(text: unknown, board: Board, contentOf: ContentOf, room: { left: number }): Promise<string> {
  if (typeof text === "string") return text;
  if (!Array.isArray(text)) throw new UserError("It gave a file without text.");
  const parts: string[] = [];
  for (const part of text as unknown[]) {
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }
    const bytes = await contentOf(boxIn(board, (part as { box?: unknown } | null)?.box), true);
    const mime = bytes && imageType(bytes);
    if (bytes && mime && (room.left -= bytes.length) < 0) throw new UserError(TOO_MUCH);
    parts.push(mime ? `data:${mime};base64,${Buffer.from(bytes!).toString("base64")}` : "data:,");
  }
  return parts.join("");
}

/** The files that an export gave, each with a name that is safe and ends as its format says. */
export async function madeBy(raw: unknown, { end, print, png, updates }: Format, board: Board, contentOf: ContentOf): Promise<TextFile[]> {
  const room = { left: MAX_WITHIN };
  const made: TextFile[] = [];
  for (const one of filesIn(raw, print || png || updates ? 1 : MAX_MADE)) {
    if (typeof one?.name !== "string" || one.text === undefined || !one.name.toLowerCase().endsWith(end)) throw new UserError(`It gave a file that is not ${end}.`);
    made.push({ name: fileName(one.name.slice(0, -end.length), end), text: await filled(one.text, board, contentOf, room) });
  }
  return unique(made);
}

/** A name in an archive. It may have folders, but leads nowhere else. */
const isInside = (name: string) => name.length <= 500 && !/[\\\u0000-\u001f\u007f]/.test(name) && name.split("/").every((step) => step.trim() && !/^\.+$/.test(step));

/** The same for a format that is one archive: files with text, and files of boxes as they are. One that is gone is left out. */
export async function zippedBy(raw: unknown, board: Board, contentOf: ContentOf): Promise<Uint8Array> {
  const files: { name: string; bytes: Uint8Array }[] = [];
  const [within, whole] = [{ left: MAX_WITHIN }, { left: MAX_IN_ZIP }];
  for (const one of filesIn(raw, MAX_ZIPPED)) {
    if (typeof one?.name !== "string" || !isInside(one.name) || (one.text === undefined) === (one.box === undefined)) throw new UserError("It gave a file that cannot be in an archive.");
    const bytes = one.box === undefined ? new TextEncoder().encode(await filled(one.text, board, contentOf, within)) : await contentOf(boxIn(board, one.box));
    if (!bytes) continue;
    if ((whole.left -= bytes.length) < 0) throw new UserError(TOO_MUCH);
    files.push({ name: one.name, bytes });
  }
  return zipOf(unique(files));
}
