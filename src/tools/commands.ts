import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { reading, realPath } from "./rules.ts";
import { programs } from "./shell.ts";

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
  [/(?:^|[\s;&|(\/])(?:(?:ba|z|da|fi|k)?sh|python\d?|node|perl|ruby)\s+(?:-\S+\s+)*["']?(?:<\(|\$|`)|\bxargs\b.*\b(?:(?:ba|z|da|fi|k)?sh|python\d?|node|perl|ruby)\b/, "It runs text as a command."],
  [/(?:^|[;&|({\n])\s*cd\s*(?:$|[;&|)}\n]|-)/, "It leaves the project."],
  [word("printenv|security|pbpaste|pbcopy|secret|op|pass"), "It can show secrets or the clipboard."],
  [/(?:^|[;&|({\n`])\s*(?:\S*\/)?(?:env(?:\s+-\S+)*|export(?:\s+-p)?|declare(?:\s+-\w+)?|typeset(?:\s+-\w+)?|set)\s*(?:$|[;&|<>)}\n`]|\d>)/, "It shows the environment, which can hold secrets."],
  [word("kill|killall|pkill|shutdown|reboot|halt"), "It can end other programs."],
];
/** All that a script may load. None of these starts programs or opens files by itself. */
const HARMLESS = new Set(["sys", "json", "re", "csv", "html", "math", "collections"]);
/**
 * Whether every program after a pipe is Python with its own short script, so what comes in is only read. The script is in
 * single quotes, where the shell puts nothing in, loads only harmless modules, and has no word that runs text or opens files.
 */
const onlyReads = (line: string) =>
  !/\|\s*(?:\S*\/)?(?:env\s+)?(?:ba|z|da|fi|k)?sh\b|\|\s*(?:\S*\/)?(?:bun|node|perl|ruby|osascript)\b/.test(line) &&
  [...line.matchAll(/\|\s*(?:\S*\/)?python\d?\b/g)].every(({ index }) => {
    const script = /^\|\s*python\d?\s+-c\s+'([^']*)'(?=$|[\s;|&)])/.exec(line.slice(index))?.[1];
    if (script === undefined || /\.\s*_|\b__(?:import|loader|spec|builtins)|open|breakpoint|system|popen|spawn|compile|eval|exec|importlib|import_module|getattr|attrgetter|methodcaller|builtins|globals|locals|vars|modules|codecs|copyreg|fileio|functiontype|codetype|\b(?:io|os|pty|vm|help|input)\b/i.test(script)) return false;
    const loads = script.split(/[\n;:]/).map((one) => one.trim()).filter((one) => /\bimport\b/.test(one));
    return loads.every((one) => {
      const names = /^from\s+(\w+)\s+import\s+[\w\s,()*]+$/.exec(one)?.[1] ?? /^import\s+(\w+(?:\s+as\s+\w+)?(?:\s*,\s*\w+(?:\s+as\s+\w+)?)*)$/.exec(one)?.[1];
      return !!names?.split(",").every((name) => HARMLESS.has(name.trim().split(/\s/)[0]!));
    });
  });
/** Programs of the system, which are only run from there. */
const SYSTEM = /^(?:\/dev\/(?:null|stdout|stderr)|(?:\/usr)?\/bin\/[\w+-][\w.+-]*)$/;

/** Each place where `text` stands in a command, with what is before and after it. */
const around = (line: string, text: string) => line.split(text).slice(0, -1).map((_, i, all) => [all.slice(0, i + 1).join(text), line.slice(all.slice(0, i + 1).join(text).length + text.length)] as const);
/** Where the single-quoted patterns of grep, rg and sed stand in a command, and scripts that only read. The shell changes nothing in them. */
function patterns(line: string): [number, number][] {
  // What is found can be put together to a path by the rest of the line. A for loop gets nothing of it without $( or `.
  if (/<<|#|\\'|\b(?:xargs|while|until|printf|parallel)\b|\bread\s|\$\(|`/.test(line.replace(/\|\s*python\d?\s+-c\s+'[^']*'/g, "")) || !onlyReads(line)) return [];
  const found: [number, number][] = [];
  let double = false;
  for (let at = 0; at < line.length; at++) {
    if (line[at] === "\\") at++;
    else if (line[at] === '"') double = !double;
    else if (line[at] === "'" && !double) {
      const end = line.indexOf("'", at + 1);
      if (end < 0) return [];
      if (/(?:^|[\s;&|(])(?:[ef]?grep|rg|sed)(?:\s+-[A-Za-eg-z]+)*\s+$|\|\s*python\d?\s+-c\s+$/.test(line.slice(0, at)) && /^(?:$|[\s;&|)])/.test(line.slice(end + 1))) found.push([at, end]);
      at = end;
    }
  }
  return double ? [] : found;
}
/** Part of a pattern to look for, such as /v1/search: nothing in the computer's top folder has that name. */
const noSuchPlace = (line: string, piece: string) => {
  const top = /^\/([\w-][\w.-]*)(?:\/|$)/.exec(piece)?.[1];
  if (top === undefined || existsSync(`/${top}`) || /(?:^|\/)\.\.?(?:\/|$)|(?:^|\/)\.git(?:\/|$)/.test(piece) || reading("/", piece) === "secret") return false;
  const quoted = patterns(line);
  // Where a longer word only begins with it, that word is looked at by itself.
  return quoted.length > 0 && around(line, piece).filter(([, after]) => !/^[\w-]/.test(after)).every(([before]) => quoted.some(([from, to]) => before.length > from && before.length < to));
};
/** The "anything" of a pattern, as in "<b>(.*?)</b>", which is not a list of hidden files. */
const isPattern = (line: string, piece: string) => /^\.[*+]\??$/.test(piece) && around(line, piece).every(([before]) => /[^=\s$]\($/.test(before));

/** Letters that a Mac's disk takes for ordinary ones, so that \u017fudo there is sudo. */
const looksPlain = (line: string) => [...line].some((one) => one > "\x7f" && [one.toLowerCase(), one.toUpperCase().toLowerCase()].some((other) => /^[a-z]+$/.test(other)));

/** What can stand glued to one letter options: for -uf.env that is f.env and .env. */
export const glued = (word: string): string[] => {
  const letters = /^-([A-Za-z]+)/.exec(word)?.[1]?.length ?? 0;
  return Array.from({ length: letters }, (_, at) => word.slice(at + 2)).filter(Boolean);
};

export const ADDRESS = /^[a-z][a-z+.-]*:\/\//i;
/** An address is also the path of a file, once there is a folder named "https:". */
export const isPathToo = (root: string, word: string) => ADDRESS.test(word) && (word.split("/").includes("..") || existsSync(resolve(root, word.slice(0, word.indexOf(":") + 1))));

export const HIDES = "It holds hidden characters.";
/** What is shown can differ from what runs then. */
export const hidesLetters = (line: string) => /[^\t\n\x20-\x7e\u00a1-\u{10ffff}]|(?!\ufe0f)[\p{Default_Ignorable_Code_Point}\p{Cf}\u2028\u2029\u2800]/u.test(line);

/** Applies the fixed rules. This reads the text of a command, so it is a floor under the checker and not a wall. */
export function commandRule(root: string, command: string): Rule {
  const line = command.trim();
  if (LOOKS.some((rule) => rule.test(line))) return { say: "run", why: "It only looks." };
  if (line.length > 4000) return { say: "ask", why: "It is too long to check." };
  if (hidesLetters(line)) return { say: "ask", why: HIDES };
  // Where the reader understands the line, it has seen that the names of programs are plain. Elsewhere, what is in quotes counts too.
  if (looksPlain(line) || (/(?:^|[;&|({\n`])\s*[^\s;&|]*[^\x00-\x7f]/.test(line) && !programs(line))) return { say: "ask", why: "It holds letters that can stand for others in the name of a program." };
  for (const [rule, why] of ASKS) if (rule.test(line) && !(why === PIPED && onlyReads(line))) return { say: "ask", why };
  // Every word that could be a path, also inside --option=path and "HEAD:path".
  // Two quotes with nothing between them only hide a name.
  for (const word of [line, line.replace(/""|''/g, "")].flatMap((one) => one.split(/[\s'"`;&|<>(){}=,]+/))) {
    for (const [at, rest] of glued(word).entries()) {
      const place = reading(root, realPath(resolve(root, rest)));
      // Further on, a / is only the middle of a name, as in -Isrc/a.
      if (place === "secret") return { say: "ask", why: `${word} may hold secrets.` };
      if (at === 0 && place !== "allowed" && !rest.startsWith("/")) return { say: "ask", why: `${word} is outside the project.` };
      if (at === 0 && rest.split("/").includes(".git")) return { say: "ask", why: "It uses Git's own folder, and Git runs programs named there." };
    }
    // -f/etc/x and -d@/etc/x hold a path, and \/etc is /etc.
    const raw = word.replace(/^-[A-Za-z]@?(?=[~/])/, "").replace(/^\\+(?=[~/.])/, (slashes) => (existsSync(`/${/^\\+\/([\w.-]+)/.exec(word)?.[1] ?? "nowhere-at-all"}`) || !word.startsWith("\\/") ? "" : slashes));
    if (/^file:/i.test(raw)) return { say: "ask", why: "It opens a file by its address." };
    if (isPathToo(root, raw)) return { say: "ask", why: `${raw} can also be a path to somewhere else.` };
    if (ADDRESS.test(raw)) continue;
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
