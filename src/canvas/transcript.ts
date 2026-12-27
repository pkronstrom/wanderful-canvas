import type { Exchange, ModelRef, Part } from "../shared.ts";

/** The first line below the block at the top of a conversation's file. */
export const FROM_APP = "<!-- Made by Wanderful from a conversation, and written again after each answer. Changes made here do not come back. -->";
const MAX_LINE = 200;
const MAX_HEADING = 100;

export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
export const cut = (text: string, length: number) => (text.length > length ? `${text.slice(0, length + 1).replace(/\s\S*$/, "").slice(0, length)}…` : text);
export const safe = (text: string) => oneLine(text).replace(/[\\[\]<>*_`#|]/g, "\\$&");
export const target = (path: string) => `<${path.replace(/[%<>]/g, (sign) => encodeURIComponent(sign))}>`;
export const said = (exchange: Exchange) => exchange.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");

/** Without the signs of a heading, which mean nothing in the middle of a line. */
export const unheaded = (text: string) => oneLine(text.replace(/^\s*#{1,6}\s+/gm, ""));

const KEYS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[^]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "•••"],
  [/\b(sk|pk|rk|ghp|gho|ghu|ghs|ghr|github_pat|glpat|xox[a-z]|hf|npm|AIza|ya29)[-_.]?[\w.-]{16,}/g, "•••"],
  [/\b(AKIA|ASIA)[A-Z0-9]{12,}/g, "•••"],
  [/\beyJ[\w-]{8,}\.[\w-]+(\.[\w-]*)?/g, "•••"],
  [/\b(bearer|basic|token)(\s+)[\w.~+/=-]{8,}/gi, "$1$2•••"],
  [/(:\/\/[^\s/:@]*:)[^\s/@]+@/g, "$1•••@"],
  // Named like a key: in a variable, an option, a header or an address.
  [/([\w-]*(?:api[-_]?key|access[-_]?key|private[-_]?key|token|secret|passw(?:or)?d|passwd|credentials?)[\w-]*["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"'&;|]+)/gi, "$1•••"],
  [/(--?[\w-]*(?:api-?key|token|secret|passw(?:or)?d)[\w-]*\s+)("[^"]*"|'[^']*'|[^\s"'-][^\s"']*)/gi, "$1•••"],
  [/((?:^|\s)(?:-u|--user)[\s=]+["']?[^\s:"']+:)[^\s"']+/g, "$1•••"],
];
/** Without what looks like a key. It never finds all of them. */
export function withoutKeys(text: string): string {
  const known = KEYS.reduce((now, [pattern, by]) => now.replace(pattern, by), text);
  // Long, with small and large letters and digits: nobody names something like that.
  return known.replace(/[\w-]{32,}/g, (word) => (/[a-z]/.test(word) && /[A-Z]/.test(word) && (word.match(/\d/g)?.length ?? 0) > 2 ? "•••" : word));
}

/** Its headings, all as far down as is needed for the highest of them to be of this level. What is in a block of code stays. */
export function lowered(text: string, level: number): string {
  let fence: string | undefined;
  const lines: { text: string; is?: number }[] = [];
  for (const line of text.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (mark) {
      if (!fence) fence = mark[1]!;
      else if (mark[1]!.startsWith(fence) && !mark[2]!.trim()) fence = undefined;
    } else if (!fence) {
      const head = /^ {0,3}(#{1,6})(?=\s|$)(.*)$/.exec(line);
      const under = /^ {0,3}(=+|-{2,})\s*$/.exec(line);
      const last = lines.at(-1);
      // A line of words with a rule right below it is a heading too.
      if (under && last && last.is === undefined && /^ {0,3}[^\s#>|*+-]/.test(last.text) && !/^\s*\d+[.)]\s/.test(last.text) && !lines.at(-2)?.text.trim()) {
        lines[lines.length - 1] = { text: ` ${last.text.trim()}`, is: under[1]!.startsWith("=") ? 1 : 2 };
        continue;
      }
      if (head) {
        lines.push({ text: head[2]!, is: head[1]!.length });
        continue;
      }
    }
    lines.push({ text: line });
  }
  const down = Math.max(0, level - Math.min(...lines.map((one) => one.is ?? 6)));
  return lines.map((one) => (one.is === undefined ? one.text : `${"#".repeat(Math.min(6, one.is + down))}${one.text}`)).join("\n");
}

type Tool = Extract<Part, { type: "tool" }>;
const DID: Record<string, string> = { bash: "Ran", read: "Read", find: "Looked for files:", grep: "Searched for", web_search: "Searched the web:", ask_user: "Asked the user:", canvas: "Looked at", canvas_open: "Read", skill: "Read the skill", canvas_new: "Made canvases:", canvas_put: "Put on the canvas:", canvas_remove: "Took off the canvas:", canvas_move: "Moved", canvas_mark: "Marked in", write: "Wrote", edit: "Changed" };
const ENDS: Partial<Record<Tool["state"], string>> = { failed: "failed", refused: "refused", interrupted: "cut off", stopped: "stopped" };
const code = (text: string) => {
  const ticks = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((one) => one.length)) + 1);
  return ticks.length > 1 ? `${ticks} ${text} ${ticks}` : `\`${text}\``;
};

/** How boxes and conversations are named. Without this, by the title they had. */
export type Names = {
  /** Its name or a link to it, or nothing when it is hidden. */
  of(id: string, title: string): string | undefined;
  /** Whether a path is that of something hidden. */
  hides(path: string): boolean;
  /** What an answer put on the canvas. */
  made(exchange: string): string[];
};
const PLAIN: Names = { of: (_, title) => safe(title), hides: () => false, made: () => [] };

function step(tool: Tool, names: Names): string {
  const what = tool.box ? (names.of(tool.box.id, tool.box.title) ?? "something hidden") : /^(read|write|edit)$/.test(tool.name) && names.hides(tool.subject) ? "something hidden" : undefined;
  const words = cut(withoutKeys(oneLine(tool.subject)), MAX_LINE);
  const shown = what ?? (words && (/^(web_search|ask_user|canvas)$/.test(tool.name) ? safe(words) : code(words)));
  return `> - ${[DID[tool.name] ?? safe(tool.name), shown].filter(Boolean).join(" ")}${ENDS[tool.state] ? ` · ${ENDS[tool.state]}` : ""}`;
}

const modelIn = ({ modelId, thinking }: ModelRef) => `${modelId}${thinking && thinking !== "off" ? `, ${thinking}` : ""}`;

/** A conversation as a document: who said what, and what was done for it. `now`: the model it has, when that stands above it. */
export function transcriptOf(name: string, exchanges: readonly Exchange[], names: Names = PLAIN, now?: ModelRef): string {
  const closed = exchanges.filter((item) => item.closed);
  const models = new Set([...closed.flatMap((item) => (item.model ? [modelIn(item.model)] : [])), ...(now ? [modelIn(now)] : [])]);
  let last: string | undefined;
  const parts = closed.map((item) => {
    const question = item.question.trim();
    const short = cut(unheaded(question), MAX_HEADING);
    const full = short === question ? "" : lowered(question, 4).split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");
    const given = (item.used ?? []).flatMap((one) => names.of(one.id, one.title) ?? []);
    const model = item.model && modelIn(item.model);
    const by = model && models.size > 1 && model !== last ? ` · ${safe(model)}` : "";
    last = model ?? last;
    const steps = item.parts.flatMap((part) => (part.type === "tool" ? [step(part, names)] : []));
    const made = names.made(item.id);
    return [
      `## User: ${safe(short)}`, full, given.length ? `Given: ${given.join(", ")}` : "",
      `### Agent${by}`, steps.length ? `> [!info]- ${steps.length} ${steps.length === 1 ? "step" : "steps"}\n${steps.join("\n")}` : "",
      lowered(said(item).trim(), 4) || "(No answer)", made.length ? `Made: ${made.join(", ")}` : "",
    ].filter(Boolean).join("\n\n");
  });
  return `# ${safe(unheaded(name))}\n\n${parts.join("\n\n")}\n`;
}

/** Words for the block at the top. Bare only where no program could take them for something else. */
const plainly = (value: string) => (/^[A-Za-z][\w.-]*( [\w.-]+)*$/.test(value) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(value) ? value : JSON.stringify(value));
/** The file of a conversation. What is not known is left out. */
export const fileOf = (top: Record<string, string | undefined>, transcript: string) =>
  ["---", ...Object.entries(top).flatMap(([key, value]) => (value === undefined ? [] : [`${key}: ${/^\d{4}-\d\d-\d\d$/.test(value) ? value : plainly(value)}`])), "---", FROM_APP, "", transcript].join("\n");
