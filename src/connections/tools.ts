import { createHash } from "node:crypto";
import { compile } from "@earendil-works/pi-schema";
import { formats } from "@earendil-works/pi-schema/formats";
import type { ConnectedTool } from "../shared.ts";
import { type Data, isData } from "./talk.ts";

/** `tools`: of one server. `definition`: the letters of one tool, with all that it says. `parts`: of what it takes. `result`: what an agent gets of an answer. */
export const TOOL_LIMITS = { tools: 200, definition: 20_000, parts: 5000, result: 50_000 };

/** A tool as its server writes it, without what we do not use. This is what is kept and what the user says yes to. */
export type Written = { name: string; title?: string; description?: string; inputSchema: Data; annotations?: Data };

/** The same for the same content, in whatever order its fields come. */
const inOrder = (value: unknown): unknown => Array.isArray(value) ? value.map(inOrder) : isData(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, inOrder(value[key])])) : value;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(inOrder(value))).digest("hex");
/** What a yes is for: this tool of this server, with every word it says. `from`: the server, with what runs or its address. */
export const hashOf = (from: unknown, tool: Written): string => hash([from, tool.name, tool.title ?? null, tool.description ?? null, tool.inputSchema, tool.annotations ?? null]);

const text = (value: unknown) => (typeof value === "string" ? value : undefined);
/** Without letters that nobody sees: the user has to read the same as the agent. */
export const seen = (words: string) => words.replace(/(?![\n\t\u200d\ufe0f])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu, "");

const MARK = "x-mcp-header";
/** What a tool wants to have beside the message too, by the name of the header. Nothing when it asks for that in a way that is not allowed. */
export function besides({ inputSchema }: Pick<Written, "inputSchema">): { name: string; path: string[] }[] | undefined {
  const found: { name: string; path: string[] }[] = [];
  const look = (schema: Data, path: string[]): void => {
    if (MARK in schema) found.push({ name: String(schema[MARK]), path });
    for (const [name, one] of Object.entries(isData(schema.properties) ? schema.properties : {})) if (isData(one)) look(one, [...path, name]);
  };
  const count = (value: unknown): number => (Array.isArray(value) ? value : isData(value) ? Object.values(value) : []).reduce<number>((sum, one) => sum + count(one), isData(value) && MARK in value ? 1 : 0);
  const typeAt = (path: string[]) => (path.reduce<Data>((schema, name) => (schema.properties as Data)[name] as Data, inputSchema)).type;
  try {
    look(inputSchema, []);
    const fine = found.length === count(inputSchema) && new Set(found.map(({ name }) => name.toLowerCase())).size === found.length
      && found.every(({ name, path }) => path.length && /^[\w!#$%&'*+.^`|~-]{1,100}$/.test(name) && ["string", "integer", "boolean"].includes(typeAt(path) as string));
    return fine ? found : undefined;
  } catch {
    return undefined; // Too deep.
  }
}

/** The tools of a server that can be used at all, and how many others there are. */
export function toolsFrom(all: readonly unknown[], online = false): { tools: Written[]; left: number } {
  const tools = new Map<string, Written>();
  for (const one of all.slice(0, TOOL_LIMITS.tools)) {
    if (!isData(one) || typeof one.name !== "string" || !/^[\x21-\x7e]{1,128}$/.test(one.name) || tools.has(one.name) || !isData(one.inputSchema)) continue;
    const tool: Written = { name: one.name, title: text(one.title), description: text(one.description), inputSchema: one.inputSchema, annotations: isData(one.annotations) ? one.annotations : undefined };
    if (JSON.stringify(tool).length > TOOL_LIMITS.definition || !parametersOf(tool) || (online && !besides(tool))) continue;
    tools.set(tool.name, JSON.parse(JSON.stringify(tool)) as Written);
  }
  return { tools: [...tools.values()], left: all.length - tools.size };
}

/** These hold schemas by a name of their own. A tool can well take something that is called "pattern". */
const NAMED = new Set(["properties", "dependentSchemas"]);
/** These hold values, not schemas. */
const VALUES = new Set(["enum", "const", "default", "examples", "required", "type", "dependentRequired"]);
/** References are written out below. A pattern of a server could keep us busy for ever, and it checks by itself anyway. */
const DROPPED = new Set(["$ref", "$defs", "definitions", "$id", "$schema", "$anchor", "$dynamicRef", "$dynamicAnchor", "$recursiveRef", "$recursiveAnchor", "$comment", "pattern", "patternProperties"]);
/** The providers of models refuse a whole question when a tool has one of these at the top. */
const NOT_ON_TOP = ["anyOf", "oneOf", "allOf", "not", "if", "then", "else", "enum", "const"];

/** What a tool takes, in a form that is safe to check and that every provider understands. Nothing when there is none. */
export function parametersOf({ inputSchema }: Pick<Written, "inputSchema">): Data | undefined {
  if (!known.has(inputSchema)) known.set(inputSchema, read(inputSchema));
  return known.get(inputSchema);
}
const known = new WeakMap<Data, Data | undefined>();

function read(root: Data): Data | undefined {
  let parts = 0;
  const at = (ref: unknown): unknown => {
    if (ref === "#") return root;
    if (typeof ref !== "string" || !ref.startsWith("#/")) return undefined;
    return ref.slice(2).split("/").reduce<unknown>((from, key) => {
      const name = key.replaceAll("~1", "/").replaceAll("~0", "~");
      return isData(from) && Object.hasOwn(from, name) ? from[name] : undefined;
    }, root);
  };
  /** `open`: the references that it is in. One that leads back to itself can be anything from there on. */
  const clean = (schema: unknown, open: readonly unknown[]): unknown => {
    if (++parts > TOOL_LIMITS.parts) throw new Error("It is too large.");
    if (Array.isArray(schema)) return schema.map((one) => clean(one, open));
    if (!isData(schema)) return schema;
    const { $ref: ref } = schema;
    const target = ref === undefined || open.includes(ref) ? undefined : clean(at(ref) ?? {}, [...open, ref]);
    const own = Object.entries(schema).flatMap(([key, value]): [string, unknown][] => {
      if (DROPPED.has(key) || (key === "additionalProperties" && "patternProperties" in schema)) return [];
      if (NAMED.has(key) && isData(value)) return [[key, Object.fromEntries(Object.entries(value).map(([name, one]) => [name, clean(one, open)]))]];
      if (VALUES.has(key)) {
        parts += Array.isArray(value) ? value.length : 1;
        return [[key, value]];
      }
      return [[key, (key === "description" || key === "title") && typeof value === "string" ? seen(value) : clean(value, open)]];
    });
    return { ...(isData(target) ? target : {}), ...Object.fromEntries(own) };
  };
  try {
    const schema = clean(root, []) as Data;
    for (const key of NOT_ON_TOP) delete schema[key];
    const found = { ...schema, type: "object", properties: isData(schema.properties) ? schema.properties : {} };
    if (Object.keys(found.properties).some((name) => !/^[\w.-]{1,64}$/.test(name))) return undefined;
    compile(found as never, { formats, coerce: true, unresolvedRefs: "reject" });
    return found;
  } catch {
    return undefined;
  }
}

/** How agents call it. With the beginning that no tool of ours has, and short enough for every provider. */
export function nameFor(server: string, tool: string): string {
  const name = `mcp__${server}__${tool.replace(/[^\w-]/g, "_")}`;
  // Two names can become the same one.
  return name.length <= 64 && name.endsWith(`__${tool}`) ? name : `${name.slice(0, 55)}_${hash(tool).slice(0, 8)}`;
}
export const isConnected = (name: string) => name.startsWith("mcp__");

/** What a server says about its own tool. It is shown, and decides nothing. */
const claimsOf = ({ annotations = {} }: Written): ConnectedTool["claims"] => annotations.readOnlyHint === true ? "reads" : annotations.destructiveHint === true ? "destroys" : undefined;

/** A tool for the page. */
export function toolFor(tool: Written, is: string, on: string | undefined): ConnectedTool {
  const { properties, required } = parametersOf(tool) as { properties: Data; required?: unknown };
  const title = seen(tool.title ?? text(tool.annotations?.title) ?? "").trim();
  return {
    name: tool.name, hash: is, on: on === is, ...(on !== undefined && on !== is && { changed: true as const }), claims: claimsOf(tool),
    ...(title && title !== tool.name && { title }), about: seen(tool.description ?? ""),
    takes: Object.entries(properties).map(([name, one]) => ({ name, needed: Array.isArray(required) && required.includes(name), ...(isData(one) && typeof one.description === "string" && { about: one.description }) })),
  };
}

/** The words of an answer. Pictures and sound are only named. */
export function wordsOf({ content, structuredContent }: Data): string {
  const parts = (Array.isArray(content) ? content : []).filter(isData).flatMap((one) => {
    const inner = isData(one.resource) ? one.resource : {};
    if (one.type === "text") return [text(one.text) ?? ""];
    if (one.type === "image" || one.type === "audio") return [`[${one.type === "image" ? "A picture" : "Sound"} that Wanderful does not show]`];
    if (one.type === "resource_link") return [`[${text(one.name) ?? "A link"}: ${text(one.uri) ?? ""}]`];
    if (one.type === "resource") return [text(inner.text) ?? `[A file that Wanderful does not show: ${text(inner.uri) ?? ""}]`];
    return [];
  });
  const words = parts.join("\n\n").trim() || (structuredContent === undefined ? "" : JSON.stringify(structuredContent, null, 1));
  return words.length > TOOL_LIMITS.result ? `${words.slice(0, TOOL_LIMITS.result)}\n[Cut here. It was ${words.length} characters long.]` : words || "(nothing)";
}
