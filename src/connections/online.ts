import { UserError } from "../errors.ts";
import { type Data, Forgotten, isData, Refused, refusedBy, type Wire } from "./talk.ts";

/** In bytes, of one answer. */
export const ONLINE_LIMITS = { answer: 20_000_000 };

/** What a server says when it wants a sign-in, or one that may do more. */
export type Challenge = { metadata?: string; scope?: string };
/** The server lets nobody in without a sign-in, or not with this one. */
export class NotSignedIn extends UserError {
  constructor(message: string, readonly challenge: Challenge) {
    super(message);
  }
}

/** `token`: what is sent to this server and nowhere else. `again`: gets a new one after a no. Gives whether there is one. */
export type Auth = { token(): Promise<string | undefined>; again(old: string | undefined): Promise<boolean> };

/** The address of a server, as the user wrote it. Without encryption only on this computer. */
export function addressIn(text: string): URL {
  const url = URL.canParse(text.trim()) ? new URL(text.trim()) : undefined;
  if (!url || !/^https?:$/.test(url.protocol)) throw new UserError("This is not an address. It begins with https://");
  if (url.protocol === "http:" && !/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) throw new UserError("Only a server on this computer can be without encryption. Use an address with https://");
  if (url.username || url.password || url.hash) throw new UserError("Leave names, passwords and # out of the address. Give a token by itself.");
  return url;
}

function challengeIn(response: Response): Challenge {
  const line = response.headers.get("www-authenticate") ?? "";
  const field = (name: string) => new RegExp(`(?:^|[\\s,])${name}=(?:"([^"]{0,2000})"|([^\\s,"]{1,2000}))`, "i").exec(line)?.slice(1).find((one) => one !== undefined);
  return { metadata: field("resource_metadata"), scope: field("scope") };
}

/** All of an answer, up to a size. */
export async function textOf(response: Response, most: number): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > most) throw new UserError("It answered with too much.");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

/** Values of headers are plain letters. Others are sent in the way that the protocol gives for them. */
export const headerValue = (value: string) => (/^(?! )[\x20-\x7e]*(?<! )$/.test(value) && !/^=\?base64\?.*\?=$/.test(value) ? value : `=?base64?${Buffer.from(value).toString("base64")}?=`);

/** A server at an address. Each message is a question of its own, and the answer is JSON or a stream of it. */
export class Online implements Wire {
  version?: string;
  newer = true;
  private session?: string;
  private next = 1;
  /** How often it asked us something. Each answer is a request of its own, so there is an end to it. */
  private asked = 0;
  private closing = new AbortController();

  constructor(private address: URL, private auth: Auth, private changed: () => void) {}

  private async post(message: Data, over: AbortSignal, more: Record<string, string> = {}, again = true): Promise<Response> {
    const token = await this.auth.token();
    const session = this.session;
    let response: Response;
    try {
      response = await fetch(this.address, {
        method: "POST",
        // Another address would get the token and the words of the call.
        redirect: "manual",
        signal: AbortSignal.any([over, this.closing.signal]),
        headers: {
          ...more, "content-type": "application/json", accept: "application/json, text/event-stream",
          ...(this.version && { "mcp-protocol-version": this.version }), ...(session && { "mcp-session-id": session }), ...(token && { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(message),
      });
    } catch (error) {
      if (over.aborted || this.closing.signal.aborted) throw error;
      throw new UserError(`${this.address.host} did not answer.`);
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new UserError(`${this.address.host} leads to another address. Wanderful does not go there by itself. If you trust it, add that one.`);
    }
    const challenge = challengeIn(response);
    if (response.status === 401) {
      await response.body?.cancel();
      if (again && (await this.auth.again(token))) return this.post(message, over, more, false);
      throw new NotSignedIn(token ? "It did not accept the sign-in or token." : "It asks you to sign in.", challenge);
    }
    if (response.status === 403 && /insufficient_scope/.test(response.headers.get("www-authenticate") ?? "")) {
      await response.body?.cancel();
      throw new NotSignedIn("It asks you to sign in again, to allow more.", challenge);
    }
    if (response.status === 404 && session) {
      await response.body?.cancel();
      throw new Forgotten("It has forgotten the connection.");
    }
    return response;
  }

  async ask(method: string, params: Data, over: AbortSignal, headers: Record<string, string> = {}): Promise<Data> {
    const id = this.next++;
    const response = await this.post({ jsonrpc: "2.0", id, method, params }, over, this.newer ? { ...headers, "mcp-method": method, ...(typeof params.name === "string" && { "mcp-name": headerValue(params.name) }) } : {});
    try {
      if (method === "initialize" && response.ok) this.session = /^[\x21-\x7e]{1,1000}$/.exec(response.headers.get("mcp-session-id") ?? "")?.[0];
      if (response.ok && /^text\/event-stream\b/i.test(response.headers.get("content-type") ?? "")) return await this.fromStream(id, response);
      const said = await textOf(response, ONLINE_LIMITS.answer);
      let message: unknown;
      try {
        message = JSON.parse(said);
      } catch {}
      if (isData(message) && isData(message.error)) throw refusedBy(message.error);
      if (!response.ok) throw new Refused(`It answered with ${response.status}.`, response.status);
      if (!isData(message) || message.id !== id || !isData(message.result)) throw new UserError("Its answer is not one of an MCP server.");
      return message.result;
    } catch (error) {
      if (over.aborted && !this.newer) void this.tell("notifications/cancelled", { requestId: id });
      throw error;
    }
  }

  /** Reads events until the answer is there. */
  private async fromStream(id: number, response: Response): Promise<Data> {
    const decoder = new TextDecoder();
    let size = 0;
    let rest = "";
    let data: string[] = [];
    for await (const part of (response.body ?? []) as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > ONLINE_LIMITS.answer) throw new UserError("It answered with too much.");
      const letters = decoder.decode(part, { stream: true });
      rest += letters;
      // Looked through only when a line is complete, or a long one would be read again with each piece of it.
      if (!/[\r\n]/.test(letters)) continue;
      const lines = rest.split(/\r\n|\n|\r(?!$)/);
      rest = lines.pop()!;
      for (const line of lines) {
        if (line.startsWith("data:")) data.push(line.slice(5));
        if (line || !data.length) continue;
        const text = data.join("\n");
        data = [];
        const result = this.take(id, text);
        if (result) return result;
      }
    }
    throw new UserError("It ended before it had answered.");
  }

  private take(id: number, text: string): Data | undefined {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return undefined;
    }
    if (!isData(message)) return undefined;
    if (typeof message.method === "string") {
      if (message.method === "notifications/tools/list_changed") this.changed();
      // An older one may ask something. We do nothing for a server, and say so, or it would wait.
      else if (message.id !== undefined && this.asked++ < 100) void this.send({ jsonrpc: "2.0", id: message.id, ...(message.method === "ping" ? { result: {} } : { error: { code: -32601, message: "Method not found" } }) });
      return undefined;
    }
    if (message.id !== id) return undefined;
    if (isData(message.result)) return message.result;
    throw refusedBy(message.error);
  }

  /** What needs no answer. When it does not arrive, the next question shows that. */
  private async send(message: Data): Promise<void> {
    await this.post(message, AbortSignal.timeout(10_000)).then((response) => response.body?.cancel(), () => {});
  }
  tell = (method: string, params?: Data): Promise<void> => this.send({ jsonrpc: "2.0", method, ...(params && { params }) });

  async close(): Promise<void> {
    if (this.closing.signal.aborted) return;
    this.closing.abort(new UserError("It was stopped."));
    if (!this.session) return;
    const token = await this.auth.token().catch(() => undefined);
    const headers = { "mcp-session-id": this.session, ...(this.version && { "mcp-protocol-version": this.version }), ...(token && { authorization: `Bearer ${token}` }) };
    await fetch(this.address, { method: "DELETE", redirect: "manual", signal: AbortSignal.timeout(2000), headers }).then((response) => response.body?.cancel(), () => {});
  }
}
