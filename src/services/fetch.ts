import { closeSync, openSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../errors.ts";
import { type Find, type Get, openWeb } from "../web.ts";
import { CUT } from "./cut.ts";
import type { Place, Source } from "./jobs.ts";

type Tell = Parameters<Place["fetch"]>[4];
/** Always the same name, so that nobody else chooses a word for a program. */
export const NAME = "sound";
/** Milliseconds without anything new. */
export const QUIET = { most: 60_000 };

/** Gets the sound of a box into a folder. `file`: the recordings of the project. */
export async function fetchSound(from: Source, dir: string, over: AbortSignal, tell: Tell, file: (hash: string) => Promise<Uint8Array | undefined>): Promise<string> {
  if (from.kind === "link") throw new UserError("No plugin can give this sound.");
  const bytes = await file(from.hash);
  if (!bytes) throw new UserError("The file is not there any more.");
  writeFileSync(join(dir, NAME), bytes, { mode: 0o600 });
  return NAME;
}

/** What a server may call sound. Some only call it a file. A page or a list is neither. */
const isSoundType = (type: string) => !type || (/^(audio|video)\//.test(type) && !/mpegurl|scpls|xspf/.test(type)) || /^(application|binary)\/(ogg|mp4|octet-stream)$/.test(type);

/** Gets sound from the public web into a file. The same limits as for a page, also after each step that leads elsewhere. */
export async function soundFromWeb(address: string, dir: string, over: AbortSignal, tell: Tell, get?: Get, names?: Find): Promise<string> {
  const still = new AbortController();
  let timer = setTimeout(() => still.abort(), QUIET.most);
  const moved = () => { clearTimeout(timer); timer = setTimeout(() => still.abort(), QUIET.most); };
  const signal = AbortSignal.any([over, still.signal]);
  const load: Get = get ?? ((url, accept) => fetch(url, { redirect: "manual", signal, headers: { accept, "user-agent": "Mozilla/5.0" }, timeout: false } as RequestInit));
  try {
    const to = new URL(address);
    // Many shows still write it this way, and nearly all places have both.
    if (to.protocol === "http:") to.protocol = "https:";
    // What counts listeners stands in between, often more than once.
    const { response, url } = await openWeb(to.href, { what: "sound", accept: "audio/*, video/*;q=0.8, application/octet-stream;q=0.5", steps: 12 }, load, names);
    const type = (response.headers.get("content-type") ?? "").toLowerCase().split(";")[0]!.trim();
    if (!isSoundType(type)) throw new UserError(`${url.hostname} did not give sound, but ${type.slice(0, 60)}.`);
    const whole = Number(response.headers.get("content-length")) || 0;
    const file = openSync(join(dir, NAME), "w", 0o600);
    let size = 0;
    try {
      tell(url.hostname, whole ? 0 : undefined);
      for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
        moved();
        size += part.length;
        if (Math.max(size, whole) > CUT.size) throw new UserError("This sound is larger than 1 GB.");
        writeSync(file, part);
        if (over.aborted) break;
        tell(url.hostname, whole ? size / whole : undefined);
      }
    } finally {
      closeSync(file);
    }
    if (over.aborted) throw new UserError("Stopped.");
    // Half an episode would look like all of it.
    if (whole && size < whole && !response.headers.get("content-encoding")) throw new UserError(`${url.hostname} stopped in the middle.`);
    return NAME;
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(over.aborted ? "Stopped." : "The sound could not be fetched. The other side stopped answering.");
  } finally {
    clearTimeout(timer);
  }
}
