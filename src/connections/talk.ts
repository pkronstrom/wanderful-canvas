import { UserError } from "../errors.ts";
import info from "../../package.json" with { type: "json" };

/**
 * The part of the Model Context Protocol that we use: which tools a server has, and calling one. Our own, because the official package
 * brings checks and sign-ins along that we would have to limit anyway. Servers of before 2026-07-28 begin with a handshake, newer ones do not.
 */
const NOW = "2026-07-28";
const BEFORE = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
/** What a newer server says when it did not like the request. Any other error is from an older one, which does not know it. */
const NEWER = [-32020, -32021, -32022];
const META = "io.modelcontextprotocol/";
/** Nothing about the user. */
const WHO = { name: "wanderful", version: info.version };

export type Data = Record<string, unknown>;
export const isData = (value: unknown): value is Data => typeof value === "object" && value !== null && !Array.isArray(value);

/** The server said no to a request. `code`: the one of the protocol, or the status of a page. */
export class Refused extends Error {
  constructor(message: string, readonly code: number, readonly data?: unknown) {
    super(message);
  }
}
/** The server does not know us any more, and did nothing. */
export class Forgotten extends Error {}

/** The way to one server. */
export type Wire = {
  /** What it speaks, once that is known. */
  version?: string;
  newer: boolean;
  /** Seconds until an older server is tried beside. Only where one may stay silent. */
  patience?: number;
  /** Resolves with the result. Rejects with the reason of `over`, and then the server is told. */
  ask(method: string, params: Data, over: AbortSignal, headers?: Record<string, string>): Promise<Data>;
  tell(method: string, params?: Data): Promise<void>;
  close(): Promise<void>;
};

const MOST_PAGES = 20;
const PROBLEM = 500;
/** An answer with an error in it, as an error. */
export function refusedBy(error: unknown): Refused {
  const { message, code, data } = isData(error) ? error : ({} as Data);
  return new Refused(typeof message === "string" && message ? message.slice(0, PROBLEM) : "It gave an error without words.", typeof code === "number" ? code : 0, data);
}

/** What both know after the beginning. */
export class Talk {
  constructor(private wire: Wire) {}

  async begin(over: AbortSignal): Promise<void> {
    const { wire } = this;
    wire.newer = true;
    wire.version = NOW;
    const newer = this.ask("server/discover", {}, over).then((found) => ({ found }), (error) => ({ error }));
    const quick = wire.patience === undefined ? await newer : await Promise.race([newer, Bun.sleep(wire.patience * 1000)]);
    if (quick) return this.decide(quick, over);
    // It may still be starting, or never answer what it does not know. So both are asked, and one answers.
    const older = this.shake(over);
    const first = await Promise.race([newer, older.then(() => undefined, () => newer)]);
    if (!first || "error" in first) return older;
    await this.decide(first, over);
  }

  private async decide(first: { found: Data } | { error: unknown }, over: AbortSignal): Promise<void> {
    let versions: unknown;
    if ("found" in first) versions = first.found.supportedVersions;
    else {
      const { error } = first;
      if (!(error instanceof Refused)) throw error;
      if (!NEWER.includes(error.code)) return this.shake(over);
      versions = isData(error.data) ? error.data.supported : undefined;
    }
    if (!Array.isArray(versions)) throw new UserError("It did not say which versions of the protocol it speaks.");
    if (versions.includes(NOW)) {
      this.settled = true;
      this.wire.newer = true;
      this.wire.version = NOW;
    } else if (versions.some((one) => BEFORE.includes(one))) return this.shake(over);
    else throw new UserError("It speaks a version of the protocol that Wanderful does not know.");
  }

  /** It speaks the newer version, whatever it still says to the older beginning. */
  private settled = false;
  private older?: Promise<void>;
  /** The beginning with an older server. */
  private shake = (over: AbortSignal): Promise<void> => (this.older ??= (async () => {
    const { wire } = this;
    wire.newer = false;
    wire.version = undefined;
    const { protocolVersion } = await wire.ask("initialize", { protocolVersion: BEFORE[0], capabilities: {}, clientInfo: WHO }, over);
    if (this.settled) return;
    if (!BEFORE.includes(protocolVersion as string)) throw new UserError("It speaks a version of the protocol that Wanderful does not know.");
    wire.version = protocolVersion as string;
    await wire.tell("notifications/initialized");
  })());

  private async ask(method: string, params: Data, over: AbortSignal, headers?: Record<string, string>): Promise<Data> {
    // We can do nothing for a server, such as asking a model or the user, and say so.
    const _meta = this.wire.newer ? { [`${META}protocolVersion`]: NOW, [`${META}clientInfo`]: WHO, [`${META}clientCapabilities`]: {} } : undefined;
    const result = await this.wire.ask(method, { ...params, ...(_meta && { _meta }) }, over, headers);
    const { resultType = "complete" } = result;
    if (resultType === "input_required") throw new UserError("It asks for more than Wanderful can give it, such as a form. Nothing came back.");
    if (resultType !== "complete") throw new UserError("It answered in a way that Wanderful does not know.");
    return result;
  }

  /** The tools as the server writes them, in all their pages. */
  async tools(most: number, over: AbortSignal): Promise<unknown[]> {
    const all: unknown[] = [];
    let cursor: unknown;
    for (let page = 0; page < MOST_PAGES && all.length <= most; page++) {
      const { tools, nextCursor } = await this.ask("tools/list", cursor === undefined ? {} : { cursor }, over);
      if (!Array.isArray(tools)) throw new UserError("It gave no list of tools.");
      all.push(...tools.slice(0, most + 1));
      if (typeof nextCursor !== "string") break;
      cursor = nextCursor;
    }
    return all;
  }

  call = (name: string, args: Data, over: AbortSignal, headers?: Record<string, string>): Promise<Data> => this.ask("tools/call", { name, arguments: args }, over, headers);
  close = (): Promise<void> => this.wire.close();
}
