import { createHash, randomBytes } from "node:crypto";
import { UserError } from "../errors.ts";
import { openWeb } from "../web.ts";
import { type Challenge, textOf } from "./online.ts";
import { type Data, isData } from "./talk.ts";

/** What a sign-in gave. It is kept with the keys, and each part goes only where it came from. */
export type SignedIn = { access: string; refresh?: string; /** In milliseconds since 1970. */ until?: number; scope?: string; issuer: string; endpoint: string; resource: string; client: Client; redirect: string };
/** How the sign-in server knows us. `secret`: some give one, although we are a program that cannot hide it from its user. */
type Client = { id: string; secret?: string; how: "none" | "client_secret_basic" | "client_secret_post" };
type Pending = Omit<SignedIn, "access" | "refresh" | "until"> & { server: string; verifier: string; /** It promised to say who it is when it sends the user back. */ says: boolean; made: number };

const LASTS = 10 * 60_000;
const MAX = 500_000;
const secret = () => randomBytes(32).toString("base64url");
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length < 20_000;
const texts = (value: unknown) => (Array.isArray(value) ? value.filter(isText) : []);

/** How the addresses are opened that a server names. Tests have no public web. */
export const reach = { web: openWeb, post: (url: string, init: RequestInit) => fetch(url, init) };

/**
 * An address that a server told us, and the user did not see. Only one of the server itself, or on the public web with https: else a server could
 * make us ask something in the user's own network.
 */
async function get(address: string, server: URL): Promise<Data | undefined> {
  const url = allowed(address, server);
  let response: Response;
  if (url.origin === server.origin) {
    response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { accept: "application/json" } }).catch(() => { throw new UserError(`${url.host} did not answer.`); });
    if (!response.ok) return void (await response.body?.cancel());
  } else {
    // It looks at where the name leads, also after each step to another address.
    const found = await reach.web(url.href, { what: "sign-in page", accept: "application/json" }).catch((error) => error as Error);
    if (found instanceof Error) {
      if (/\(4\d\d\)/.test(found.message)) return undefined;
      throw new UserError(`The sign-in of this server cannot be used. ${found.message}`);
    }
    ({ response } = found);
  }
  try {
    const said: unknown = JSON.parse(await textOf(response, MAX));
    return isData(said) ? said : undefined;
  } catch (error) {
    if (error instanceof UserError) throw error;
    return undefined;
  }
}

function allowed(address: unknown, server: URL): URL {
  const url = isText(address) && URL.canParse(address) ? new URL(address) : undefined;
  if (!url || url.username || url.password || url.hash || (url.origin !== server.origin && url.protocol !== "https:")) throw new UserError("The sign-in of this server leads to an address that is not safe to use.");
  return url;
}

/** Sends something to the sign-in server. Never further than that: it can hold a code or a key. */
async function post(address: string, server: URL, body: string, headers: Record<string, string>): Promise<{ ok: boolean; status: number; said: Data }> {
  const url = allowed(address, server);
  if (url.origin !== server.origin) await publicOnly(url);
  const response = await reach.post(url.href, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(30_000), headers: { accept: "application/json", ...headers }, body }).catch(() => { throw new UserError(`${url.host} did not answer.`); });
  const text = await textOf(response, MAX);
  let said: unknown;
  try {
    said = JSON.parse(text);
  } catch {}
  return { ok: response.ok, status: response.status, said: isData(said) ? said : {} };
}
/** Throws unless all that the name leads to is on the public web. */
async function publicOnly(url: URL): Promise<void> {
  await reach.web(url.href, { what: "sign-in page", accept: "*/*", steps: 1 }, async () => new Response("ok"));
}

const withWellKnown = (url: URL, name: string) => {
  const path = url.pathname.replace(/\/$/, "");
  return [...new Set([`${url.origin}/.well-known/${name}${path}`, `${url.origin}/.well-known/${name}`])];
};

/** What the sign-in server says about itself. It has to be about exactly the one that was asked for. */
async function issuerAt(issuer: string, server: URL): Promise<Data | undefined> {
  const url = allowed(issuer, server);
  const path = url.pathname.replace(/\/$/, "");
  const places = [`${url.origin}/.well-known/oauth-authorization-server${path}`, `${url.origin}/.well-known/openid-configuration${path}`, ...(path ? [`${url.origin}${path}/.well-known/openid-configuration`] : [])];
  for (const place of places) {
    const found = await get(place, server);
    if (!found) continue;
    if (found.issuer !== issuer) throw new UserError("The sign-in of this server says that it is another one than the server named. Nothing was sent to it.");
    return found;
  }
  return undefined;
}

const refusal = (said: Data) => [said.error, said.error_description].filter(isText).join(": ").slice(0, 300);
const ours = (client: Client): { headers: Record<string, string>; fields: Record<string, string> } => client.secret && client.how === "client_secret_basic"
  ? { headers: { authorization: `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString("base64")}` }, fields: {} }
  : { headers: {}, fields: { client_id: client.id, ...(client.secret && client.how === "client_secret_post" && { client_secret: client.secret }) } };

async function askToken(from: Pick<SignedIn, "endpoint" | "client">, server: URL, fields: Record<string, string>) {
  const who = ours(from.client);
  return post(from.endpoint, server, new URLSearchParams({ ...fields, ...who.fields }).toString(), { ...who.headers, "content-type": "application/x-www-form-urlencoded" });
}

function tokensIn(said: Data, before: Omit<SignedIn, "access">): SignedIn {
  const { access_token: access, refresh_token: refresh, expires_in: lasts, token_type: type, scope } = said;
  if (!isText(access) || !/^[\x21-\x7e]+$/.test(access) || (type !== undefined && String(type).toLowerCase() !== "bearer")) throw new UserError("The sign-in gave nothing that can be used.");
  const { issuer, endpoint, resource, client, redirect } = before;
  return { access, refresh: isText(refresh) ? refresh : before.refresh, ...(Number(lasts) > 0 && { until: Date.now() + Number(lasts) * 1000 }), scope: isText(scope) ? scope : before.scope, issuer, endpoint, resource, client, redirect };
}

/** Sign-ins that are open in a browser, by the secret that comes back from there. */
export class SignIns {
  private pending = new Map<string, Pending>();

  /**
   * Finds out where the user signs in at a server, and gives the address for their browser. `back`: our own address, where that sends them afterwards.
   * `before`: the last sign-in, whose registration and rights go on.
   */
  async begin(id: string, address: URL, { challenge = {}, back, before }: { challenge?: Challenge; back: string; before?: SignedIn }): Promise<string> {
    const places = challenge.metadata ? [challenge.metadata] : withWellKnown(address, "oauth-protected-resource");
    let about: Data | undefined;
    for (const place of places) if (!about) about = await get(place, address);
    const own = `${address.origin}${address.pathname.replace(/\/$/, "")}`;
    let resource = own;
    if (about) {
      const named = isText(about.resource) && URL.canParse(about.resource) ? new URL(about.resource) : undefined;
      const inside = named && named.origin === address.origin && `${address.pathname}/`.startsWith(`${named.pathname.replace(/\/$/, "")}/`);
      // Else the sign-in would be for something else, and this server could use it there.
      if (!inside) throw new UserError("The sign-in of this server is for another address. Nothing was sent to it.");
      resource = about.resource as string;
    }
    // Older servers do it themselves, and do not say so.
    const issuer = about ? texts(about.authorization_servers)[0] : address.origin;
    const known = issuer ? await issuerAt(issuer, address) : undefined;
    if (!issuer || !known) throw new UserError("It does not say where to sign in. If it gives you a token, paste that.");
    if (!texts(known.code_challenge_methods_supported).includes("S256")) throw new UserError("Its sign-in is not safe enough: it does not protect the way back (PKCE). If it gives you a token, paste that.");
    const [page, endpoint] = [allowed(known.authorization_endpoint, address), allowed(known.token_endpoint, address).href];
    const redirect = `${back}/signed-in`;
    const client = before && before.issuer === issuer && before.redirect === redirect ? before.client : await this.register(known, address, redirect);
    const wanted = new Set([...(before?.scope ?? "").split(" "), ...(challenge.scope?.split(" ") ?? (before ? [] : texts(about?.scopes_supported))), ...(texts(known.scopes_supported).includes("offline_access") ? ["offline_access"] : [])].filter(Boolean));
    const scope = [...wanted].join(" ") || undefined;
    const [state, verifier] = [secret(), secret()];
    for (const [key, { server, made }] of this.pending) if (server === id || Date.now() - made > LASTS) this.pending.delete(key);
    this.pending.set(state, { server: id, verifier, issuer, endpoint, resource, client, redirect, scope, says: known.authorization_response_iss_parameter_supported === true, made: Date.now() });
    const fields = { response_type: "code", client_id: client.id, redirect_uri: redirect, state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource, ...(scope && { scope }) };
    for (const [name, value] of Object.entries(fields)) page.searchParams.set(name, value);
    return page.href;
  }

  private async register(known: Data, address: URL, redirect: string): Promise<Client> {
    if (!isText(known.registration_endpoint)) throw new UserError("Its sign-in only lets programs in that it knows, and it does not know Wanderful. If it gives you a token, paste that.");
    const near = new URL(redirect).protocol === "http:";
    const { ok, status, said } = await post(known.registration_endpoint, address, JSON.stringify({ client_name: "Wanderful", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", application_type: near ? "native" : "web" }), { "content-type": "application/json" });
    if (!ok || !isText(said.client_id)) throw new UserError(`Its sign-in did not accept Wanderful: ${refusal(said) || status}`);
    const own = isText(said.client_secret) ? said.client_secret : undefined;
    // Without a word about it, a secret is sent in the header. That is the rule.
    return { id: said.client_id, secret: own, how: !own ? "none" : said.token_endpoint_auth_method === "client_secret_post" ? "client_secret_post" : said.token_endpoint_auth_method === "none" ? "none" : "client_secret_basic" };
  }

  /** The user is back from the browser. Each state works once, whatever came with it. `addressOf`: of the server, if it is still there. */
  async finish(query: URLSearchParams, addressOf: (id: string) => URL | undefined): Promise<{ id: string; signedIn: SignedIn }> {
    const state = query.get("state") ?? "";
    const pending = this.pending.get(state);
    this.pending.delete(state);
    const address = pending && Date.now() - pending.made <= LASTS ? addressOf(pending.server) : undefined;
    if (!pending || !address) throw new UserError("This sign-in is not open any more. Begin again in Settings, under Connections.");
    const from = query.get("iss");
    // Before anything else of it counts: another sign-in server may have sent the user here, to get the code.
    if (from === null ? pending.says : from !== pending.issuer) throw new UserError("This came from another sign-in than the one you began. Nothing was sent.");
    const code = query.get("code");
    if (!code) throw new UserError(`You were not signed in. ${refusal({ error: query.get("error"), error_description: query.get("error_description") })}`.trim());
    const { ok, status, said } = await askToken(pending, address, { grant_type: "authorization_code", code, redirect_uri: pending.redirect, code_verifier: pending.verifier, resource: pending.resource });
    if (!ok) throw new UserError(`The sign-in did not work: ${refusal(said) || status}`);
    return { id: pending.server, signedIn: tokensIn(said, pending) };
  }

  /** A new token for an old one. Nothing when the user has to sign in again, and an error when it may work later. */
  async refresh(address: URL, old: SignedIn): Promise<SignedIn | undefined> {
    if (!old.refresh) return undefined;
    const { ok, status, said } = await askToken(old, address, { grant_type: "refresh_token", refresh_token: old.refresh, resource: old.resource });
    if (ok) return tokensIn(said, old);
    if (status >= 500 || status === 429) throw new UserError(`The sign-in cannot be renewed now: ${refusal(said) || status}`);
    return undefined;
  }
}
