import { UserError } from "./errors.ts";
import { imageType } from "./items.ts";
import { type Find, fromWeb, type Get } from "./web.ts";

/** The still of a YouTube video. */
export const stillOf = (id: string) => webPicture(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);

/** Gets a picture from the web after the user asked for it. */
export async function webPicture(address: string, get?: Get, names?: Find, max = 20_000_000): Promise<Uint8Array> {
  const { bytes } = await fromWeb(address, { what: "picture", max, accept: "image/*" }, get, names);
  if (!imageType(bytes)) throw new UserError("There is no picture at this address.");
  return bytes;
}
