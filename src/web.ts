import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { UserError } from "./errors.ts";

const closed = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const)
  closed.addSubnet(net, bits, "ipv4");
/** Only 2000::/3 is the public internet, and these parts of it can lead to an IPv4 address or nowhere. */
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6");
const closed6 = new BlockList();
closed6.addSubnet("2002::", 16, "ipv6");
closed6.addSubnet("2001::", 23, "ipv6");
closed6.addSubnet("2001:db8::", 32, "ipv6");

/** Whether an IP address is on the public internet, and not this computer or its network. */
export function isPublic(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return !closed.check(address, "ipv4");
  return kind === 6 && open6.check(address, "ipv6") && !closed6.check(address, "ipv6");
}

export type Get = (url: URL, accept: string) => Promise<Response>;
export type Find = (host: string) => Promise<string[]>;
const find: Find = async (host) => (await lookup(host, { all: true })).map(({ address }) => address);
const load: Get = (url, accept) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { accept, "user-agent": "Mozilla/5.0" } });

/**
 * Opens something on the web that the user asked for. Only over https: another machine that a name is quietly
 * pointed to has no certificate for that name, so this cannot be led into the user's own network.
 * `what` is how messages call it, as in "the picture".
 */
export async function openWeb(address: string, { what, accept, steps = 5 }: { what: string; accept: string; /** How often it may lead elsewhere. */ steps?: number }, get = load, names = find): Promise<{ response: Response; url: URL }> {
  let url = new URL(address);
  for (let step = 0; step < steps; step++) {
    if (url.protocol !== "https:" || url.username || url.password) throw new UserError(`Only ${what}s from https addresses can be shown.`);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const places = isIP(host) ? [host] : await names(host).catch(() => []);
    if (!places.length) throw new UserError(`${host} was not found.`);
    if (!places.every(isPublic)) throw new UserError("This address is not on the public web.");
    const response = await get(url, accept).catch(() => { throw new UserError(`${host} did not answer.`); });
    const next = response.status >= 300 && response.status < 400 && response.headers.get("location");
    if (next) {
      await response.body?.cancel();
      if (!URL.canParse(next, url)) break;
      url = new URL(next, url);
      continue;
    }
    if (!response.ok || !response.body) throw new UserError(`${host} did not give the ${what} (${response.status}).`);
    return { response, url };
  }
  throw new UserError("This address leads nowhere.");
}

/** The same, with all of it. */
export async function fromWeb(address: string, { max, ...options }: { what: string; max: number; accept: string }, get = load, names = find): Promise<{ bytes: Uint8Array; type: string; url: URL }> {
  const { response, url } = await openWeb(address, options, get, names);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > max) throw new UserError(`This ${options.what} is too large.`);
    parts.push(part);
  }
  return { bytes: new Uint8Array(Buffer.concat(parts)), type: (response.headers.get("content-type") ?? "").toLowerCase(), url };
}
