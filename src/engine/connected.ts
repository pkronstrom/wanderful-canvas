import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import { createToolSearchTool } from "@earendil-works/pi-durable/tool-search";
import type { Connections, Offered } from "../connections/connections.ts";
import type { Data } from "../connections/talk.ts";
import { TOOL_LIMITS } from "../connections/tools.ts";
import { type Ask, BY_CHAT, BY_RULE } from "../shared.ts";
import { allowsTool, type Offer } from "../tools/allowed.ts";
import { HIDES, hidesLetters } from "../tools/commands.ts";

/** More than this are not given at once. Agents look for them with `tool_search`, so that they do not fill every question. */
const AT_ONCE = 10;
/** Where a call keeps which tool the yes was for. */
export const ALLOWED_TOOL = "wanderful.tool";

/** The tools of connected servers, as agents get them now. */
export function connectedTools(connections: Connections) {
  const all = connections.offered();
  const many = all.length > AT_ONCE;
  const tools = all.map((one) => defineTool({
    name: one.name,
    description: `From ${one.from}, a server that the user connected. What follows are its own words:\n${one.about || one.as}`,
    parameters: one.parameters as never,
    ...(many && { deferred: true as const }),
    outputLimits: { maxBytes: TOOL_LIMITS.result * 4, maxLines: TOOL_LIMITS.result },
    execute: async (args, api, context) => {
      // Of the question, and not of now: it may have changed since.
      const hash = (await api.memo<string>(ALLOWED_TOOL, context))!;
      return { output: [{ type: "text", text: await connections.call({ ...one, hash }, args as Data, context.abortSignal) }] };
    },
  }));
  return defineExtension({ name: "connections", tools: [...tools, ...(many ? [createToolSearchTool()] : [])] as never });
}

/** Every argument on a line of its own. Quoted, so that none can look like another one. */
export const saysArguments = (args: Data) => Object.entries(args).map(([name, value]) => `${name}: ${JSON.stringify(value)}`).join("\n");

const CLAIMS = { reads: "that it only reads", destroys: "that it can delete or overwrite things" };

/** Whether a call may go ahead, by the user's own rules. `here`: what counts in one conversation, until Wanderful closes. */
export function askConnected(one: Offered, args: Data, { root, conversationId, here }: { root: string; conversationId: number; here: Set<string> }): { go: string } | { ask: Pick<Ask, "reason" | "about" | "why" | "canAllowAll" | "always">; offers: Offer[] } {
  const mine = `${conversationId} ${one.hash}`;
  if (here.has(mine)) return { go: BY_CHAT };
  let why: string | undefined;
  try {
    if (allowsTool(root, one.hash)) return { go: BY_RULE };
  } catch (error) {
    why = error instanceof Error ? error.message : String(error);
  }
  const offers: Offer[] = [
    { id: "here", says: "In this conversation, until Wanderful closes", covers: [], rules: [], take: () => void here.add(mine) },
    // Where the list cannot be read, nothing can be added to it either.
    ...(why ? [] : [{ id: "tool" as const, says: "In every conversation of this project", covers: [], rules: [{ project: root, command: [one.slug, one.tool], tool: one.hash, added: new Date().toISOString().slice(0, 10) }] }]),
  ];
  const about = one.about.trim().replace(/\s+/g, " ");
  return {
    ask: {
      reason: `Use “${one.tool}” of ${one.from}`,
      about: [about && `${one.from} says about it: “${about.length > 300 ? `${about.slice(0, 300)}…` : about}”`, one.claims && `It also says ${CLAIMS[one.claims]}. Wanderful does not check that.`].filter(Boolean).join(" ") || undefined,
      why: hidesLetters(saysArguments(args)) ? HIDES : why,
      canAllowAll: false,
      always: offers.map(({ rules, take, ...offer }) => offer),
    },
    offers,
  };
}
