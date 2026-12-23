import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { reading, realPath } from "./rules.ts";

/** What the fixed rules of Auto mode say about a command. `check`: the checker decides. */
export type Rule = { say: "run"; why: string } | { say: "ask"; why: string } | { say: "check" };

/** These only look, whatever they are given. Kept short on purpose: everything else goes to the checker. */
const LOOKS = [
  /^pwd$/,
  /^git status( (-s|-b|-sb|--short|--branch))*$/,
  /^git log --oneline( (-n )?-?\d{1,4})?$/,
  /^git diff( (--cached|--staged))? (--stat|--name-only)$/,
  /^git branch( (-a|-v|-vv|--show-current))?$/,
];

const start = String.raw`(?:^|[\s;&|(){}'"\`/])`;
const word = (words: string) => new RegExp(`${start}(?:${words})(?=$|[\\s;&|(){}'"\`])`);
const PIPED = "It runs what another command prints.";
/** Always the user's decision, whatever the checker would say. Matching too much only means one more question. */
const ASKS: [RegExp, string][] = [
  [word("sudo|su|doas|osascript|launchctl|crontab"), "It uses more rights than an ordinary command, or changes the system."],
  [word("rm|rmdir|unlink|shred|srm|truncate|dd|mkfs\\S*"), "It deletes things."],
  [/\s-delete\b|\bgit\s(?:.*\s)?(?:clean|reset|restore|checkout|switch|rebase|stash|filter-branch|gc|prune)\b/, "It can throw away work."],
  [/\bgit\s(?:.*\s)?(?:push|remote|config|send-email|submodule|credential)\b/, "It sends work elsewhere or changes how Git works."],
  [word("gh|glab|ssh|scp|sftp|rsync|nc|ncat|telnet|ftp|aws|gcloud|az|kubectl|terraform|docker|podman|vercel|netlify|fly|flyctl|heroku|wrangler"), "It can reach other computers or services."],
  [/\b(?:npm|pnpm|yarn|bun|cargo|gem|twine|poetry|uv)\s(?:.*\s)?(?:publish|unpublish|login|logout|adduser|token|owner|upload|deprecate)\b/, "It can publish something."],
  [/\|\s*(?:\S*\/)?(?:env\s+)?(?:ba|z|da|fi|k)?sh\b|\|\s*(?:\S*\/)?(?:python\d?|node|bun|perl|ruby|osascript)\b/, PIPED],
  [word("eval|source|exec"), "It runs text as a command."],
  [word("printenv|security|pbpaste|pbcopy|secret|op|pass"), "It can show secrets or the clipboard."],
  [/(?:^|[;&|({\n`])\s*(?:\S*\/)?(?:env(?:\s+-\S+)*|export(?:\s+-p)?|declare(?:\s+-\w+)?|typeset(?:\s+-\w+)?|set)\s*(?:$|[;&|<>)}\n`]|\d>)/, "It shows the environment, which can hold secrets."],
  [word("kill|killall|pkill|shutdown|reboot|halt"), "It can end other programs."],
];
/**
 * Whether every program after a pipe is Python or Node with its own short script, so what comes in is only read. The
 * script is in single quotes, where the shell puts nothing in, and names nothing that starts programs or runs text.
 */
const onlyReads = (line: string) =>
  !/\|\s*(?:\S*\/)?(?:env\s+)?(?:ba|z|da|fi|k)?sh\b|\|\s*(?:\S*\/)?(?:bun|perl|ruby|osascript)\b/.test(line) &&
  [...line.matchAll(/\|\s*(?:\S*\/)?(?:python\d?|node)\b/g)].every(({ index }) => {
    const script = /^\|\s*(?:python\d?|node)\s+-[ce]\s+'([^']*)'(?=$|[\s;|&)])/.exec(line.slice(index))?.[1];
    return script !== undefined && !/system|popen|spawn|subprocess|child_process|function\s*\(|compile|import\s*\(|importlib|constructor|getattr|builtins|globals|runpy|pickle|marshal|ctypes|__(?:class|base|mro|subclasses|dict|code|call|init|loader|getattribute|import|builtins|globals)|\b(?:eval|exec\w*|pty|vm|os|fork|worker\w*|binding)\b/i.test(script);
  });
/** Programs of the system, which are only run from there. */
const SYSTEM = /^(?:\/dev\/(?:null|stdout|stderr)|(?:\/usr)?\/bin\/[\w.+-]+)$/;

/** Each place where `text` stands in a command, with what is before and after it. */
const around = (line: string, text: string) => line.split(text).slice(0, -1).map((_, i, all) => [all.slice(0, i + 1).join(text), line.slice(all.slice(0, i + 1).join(text).length + text.length)] as const);
/**
 * Part of a web address or a pattern, such as /v1/search: nothing in the computer's top folder has that name. Only when it
 * stands alone: in "$PWD"/x, $(pwd)/x and /e"tc" the shell makes another path of it.
 */
const noSuchPlace = (line: string, piece: string) => {
  const top = /^\/([\w-][\w.-]*)(?:\/|$)/.exec(piece)?.[1];
  if (top === undefined || existsSync(`/${top}`) || /(?:^|\/)\.\.?(?:\/|$)|(?:^|\/)\.git(?:\/|$)/.test(piece) || reading("/", piece) === "secret") return false;
  return around(line, piece).every(([before, after]) => /(?:^|[\s(|<])["']?$/.test(before) && !/^["'`{(\\$*?[]+[^\s;|&)]/.test(after) && !/^[*?[]/.test(after));
};
/** The "anything" of a pattern, as in "<b>(.*?)</b>", which is not a list of hidden files. */
const isPattern = (line: string, piece: string) => /^\.[*+]\??$/.test(piece) && around(line, piece).every(([before]) => /[^=\s$]\($/.test(before));

/** Applies the fixed rules. This reads the text of a command, so it is a floor under the checker and not a wall. */
export function commandRule(root: string, command: string): Rule {
  const line = command.trim();
  if (LOOKS.some((rule) => rule.test(line))) return { say: "run", why: "It only looks." };
  if (line.length > 4000) return { say: "ask", why: "It is too long to check." };
  if (/[^\t\n\x20-\x7e\u00a0-\u{10ffff}]|[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(line)) return { say: "ask", why: "It holds hidden characters." };
  for (const [rule, why] of ASKS) if (rule.test(line) && !(why === PIPED && onlyReads(line))) return { say: "ask", why };
  // Every word that could be a path, also inside --option=path and "HEAD:path".
  for (const raw of line.split(/[\s'"`;&|<>(){}=,]+/)) {
    if (/^file:/i.test(raw)) return { say: "ask", why: "It opens a file by its address." };
    if (/^[a-z][a-z+.-]*:\/\//i.test(raw)) continue;
    for (const piece of raw.includes(":") ? [raw, ...raw.split(":")] : [raw]) {
      if (!piece || SYSTEM.test(piece) || noSuchPlace(line, piece) || isPattern(line, piece)) continue;
      if (/^~|^\$\{?HOME\b/.test(piece)) return { say: "ask", why: `It uses ${piece}, which is outside the project.` };
      if (/^\$.*(?:^|\/)\.\.(?:\/|$)/.test(piece)) return { say: "ask", why: `${piece} may be outside the project.` };
      if (piece.split("/").includes(".git")) return { say: "ask", why: "It uses Git's own folder, and Git runs programs named there." };
      if (/(?:^|\/)\.[^/]*[*?[]/.test(piece)) return { say: "ask", why: `${piece} can match files that hold secrets.` };
      const place = reading(root, realPath(resolve(root, piece.replace(/^@/, ""))));
      if (place === "secret") return { say: "ask", why: `${piece} may hold secrets.` };
      if (place !== "allowed") return { say: "ask", why: `${piece} is outside the project.` };
    }
  }
  return { say: "check" };
}
