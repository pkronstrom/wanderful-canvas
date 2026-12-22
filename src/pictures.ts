import { UserError } from "./errors.ts";
import { imageType } from "./items.ts";
import { type Find, fromWeb, type Get } from "./web.ts";

/** Gets a picture from the web after the user asked for it. */
export async function webPicture(address: string, get?: Get, names?: Find): Promise<Uint8Array> {
  const { bytes } = await fromWeb(address, { what: "picture", max: 20_000_000, accept: "image/*" }, get, names);
  if (!imageType(bytes)) throw new UserError("There is no picture at this address.");
  return bytes;
}
