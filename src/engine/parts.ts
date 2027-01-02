import type { AssistantMessage } from "@earendil-works/pi-ai";
import { AssistantEntry, type EntryRecord, type LiveState, ToolResultEntry } from "@earendil-works/pi-durable";
import { createEditTool } from "@earendil-works/pi-durable/tools";
import type { ModelRef, Part, Question, Tokens, ToolState } from "../shared.ts";
import type { Waiting } from "./tools.ts";
import { saysArguments } from "./connected.ts";
import { isConnected } from "../connections/tools.ts";

/** Where a result says which box it read. */
export const BOX = "wanderful.box";
/** Where a result says what the user was asked and answered. */
export const ANSWER = "wanderful.answer";
/** Marks a result whose call Auto mode let through. */
export const AUTO = "wanderful.auto";
const MAX_OUTPUT = 20_000;
const text = (value: unknown) => (typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value));

const { prepareArguments } = createEditTool();

export function subject(name: string, args: Record<string, unknown>): string {
  if (isConnected(name)) return saysArguments(args);
  if (name === "bash") return text(args.command);
  if (name === "find") return text(args.glob) || text(args.path) || "all files";
  if (name === "web_search" || name === "ask_user") return text(args.question);
  if (name === "tool_search") return text(args.query);
  if (name === "canvas") return args.search ? `“${text(args.search)}”` : "the whole canvas";
  if (name === "canvas_put") return text(args.path) || text(args.link) || text(((args.page ?? args.file) as { name?: unknown } | undefined)?.name) || text(args.text).trim().split("\n")[0]!.replace(/^#+\s*/, "").slice(0, 120) || (args.pictures ? "Pictures" : "");
  if (name === "canvas_new") return Array.isArray(args.names) ? args.names.map(text).join(", ") : "";
  if (name === "canvas_remove" || name === "canvas_move") return Array.isArray(args.ids) ? args.ids.map(text).join(", ") : "";
  if (name === "canvas_group") return Array.isArray(args.groups) ? args.groups.map((one) => text((one as { title?: unknown } | null)?.title)).join(", ").slice(0, 120) : "";
  if (name === "canvas_place") return Array.isArray(args.moves) ? args.moves.map((one) => text((one as { what?: unknown } | null)?.what)).join(", ").slice(0, 120) : "";
  if (name === "canvas_colour") return Array.isArray(args.colours) ? args.colours.map((one) => text((one as { colour?: unknown } | null)?.colour)).join(", ").slice(0, 120) : "";
  if (name === "canvas_badge") return Array.isArray(args.badges) ? args.badges.map((one) => text((one as { badge?: unknown } | null)?.badge)).join(", ").slice(0, 120) : "";
  if (name === "canvas_show") return text(args.text) || text(args.what);
  if (name === "canvas_line") {
    const [lines, gone] = [args.lines, args.remove].map((one) => (Array.isArray(one) ? one : []));
    return [lines!.length && (lines!.map((one) => text((one as { label?: unknown } | null)?.label)).filter(Boolean).join(", ") || `${lines!.length} on the canvas`), gone!.length && `${gone!.length} to remove`].filter(Boolean).join(" · ").slice(0, 120);
  }
  if (name === "canvas_mark") return text(args.id);
  if (name === "skill") return [text(args.name), text(args.file)].filter(Boolean).join(": ");
  if (name === "canvas_open") return [text(args.id), args.section != null && `section ${text(args.section)}`, args.find && `“${text(args.find)}”`].filter(Boolean).join(" · ");
  if (name === "grep") return [text(args.pattern), args.path && `in ${text(args.path)}`, args.glob && `(${text(args.glob)})`].filter(Boolean).join(" ");
  return text(args.path);
}

/** What a call wants to write. The edit tool also understands other shapes than its own, and those must show here too. */
export function change(name: string, args: Record<string, unknown>): { before?: string; after: string }[] | undefined {
  if (name === "write") return [{ after: text(args.content) }];
  const edits = name === "edit" ? (prepareArguments!(args) as { edits?: unknown }).edits : undefined;
  if (Array.isArray(edits))
    return edits.map((edit) => ({ before: text(edit?.oldText), after: text(edit?.newText) }));
  return undefined;
}

const isAttempt = (message: AssistantMessage) => message.stopReason === "error" || message.stopReason === "aborted";

/** The engine's history of one exchange, in our own plain format. `live` adds what is happening right now. */
export function toParts(entries: readonly EntryRecord[], live?: LiveState, waiting?: ReadonlyMap<number, Waiting>, autos?: ReadonlyMap<number, string>): Part[] {
  const parts: Part[] = [];
  const answers = entries.filter((entry) => AssistantEntry.is(entry)).map((entry) => entry.model?.[0] as AssistantMessage);
  const results = new Map(
    entries.flatMap((entry) => {
      const message = entry.model?.[0];
      return ToolResultEntry.is(entry) && message?.role === "toolResult" ? [[message.toolCallId, { message, entry }] as const] : [];
    }),
  );
  const partial = live?.generation?.message as AssistantMessage | undefined;
  const shown = partial ? [...answers, partial] : answers;

  shown.forEach((message, index) => {
    // A cut-off attempt that was made again would show the same words twice.
    if (isAttempt(message) && index < shown.length - 1) return;
    for (const block of message.content) {
      if (block.type === "text" && block.text) parts.push({ type: "text", text: block.text });
      else if (block.type === "thinking" && block.thinking) parts.push({ type: "thinking", text: block.thinking });
      else if (block.type === "toolCall") {
        const args = (block.arguments ?? {}) as Record<string, unknown>;
        const part = { type: "tool" as const, id: block.id, name: block.name, subject: subject(block.name, args), change: change(block.name, args) };
        const result = results.get(block.id);
        if (result) {
          const output = result.message.content.map((item) => (item.type === "text" ? item.text : "[image]")).join("\n");
          const codes = new Set(result.entry.data.diagnostics.map((item) => item.code));
          const state: ToolState = codes.has("blocked")
            ? "refused"
            : codes.has("interrupted") || codes.has("restart_limit")
              ? "interrupted"
              : codes.has("aborted") || codes.has("abandoned")
                ? "stopped"
                : result.message.isError
                  ? "failed"
                  : "done";
          const auto = (result.message.details as Record<string, string> | undefined)?.[AUTO];
          const box = (result.message.details as Record<string, { id: string; title: string }> | undefined)?.[BOX];
          const question = (result.message.details as Record<string, Question & { answer: string }> | undefined)?.[ANSWER];
          parts.push({ ...part, state, output: output.slice(-MAX_OUTPUT), auto, box, question });
          continue;
        }
        const slot = live?.tools?.find((item) => item.callId === block.id);
        const wait = slot?.taskId === undefined ? undefined : waiting?.get(slot.taskId);
        const action = slot?.status === "running" ? String(slot.taskId) : undefined;
        const state = !live ? "stopped" : wait || slot?.status === "sleeping" ? "waiting" : "running";
        // While it waits, show what the gate looked at. That is exactly what will run.
        if (wait) Object.assign(part, wait.shows);
        parts.push({ ...part, state, action, output: (slot?.output ?? "").slice(-MAX_OUTPUT), ask: wait?.ask, question: wait?.question, note: wait?.note, hears: wait?.going?.sound ? wait.going.box : undefined, auto: slot?.taskId === undefined ? undefined : autos?.get(slot.taskId) });
      }
    }
  });
  return parts;
}

/** Which model gave the last answer of an exchange, and how long it thought. */
export function toModel(entries: readonly EntryRecord[]): ModelRef | undefined {
  const last = entries.findLast((entry) => AssistantEntry.is(entry))?.model?.[0] as AssistantMessage | undefined;
  return last && { provider: last.provider, modelId: last.model, ...(last.thinkingLevel ? { thinking: last.thinkingLevel } : {}) };
}

/** What an exchange cost. Attempts that failed count too. */
export function toTokens(entries: readonly EntryRecord[]): Tokens | undefined {
  const total: Tokens = { fresh: 0, reused: 0, output: 0 };
  for (const entry of entries) {
    if (!AssistantEntry.is(entry)) continue;
    const { usage } = entry.model![0] as AssistantMessage;
    total.fresh += usage.input + usage.cacheWrite;
    total.reused += usage.cacheRead;
    total.output += usage.output;
  }
  return total.fresh + total.reused + total.output > 0 ? total : undefined;
}
