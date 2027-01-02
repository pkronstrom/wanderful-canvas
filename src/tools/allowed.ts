import { createHash } from "node:crypto";
import { chmodSync, closeSync, constants, existsSync, fstatSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { UserError } from "../errors.ts";
import { type AllowedCommand, type AllowedCommands, type AlwaysOffer, BY_RULE } from "../shared.ts";
import { appDir, privateDir } from "../store/paths.ts";
import { ADDRESS, commandRule, glued, isPathToo } from "./commands.ts";
import { reading, realPath } from "./rules.ts";
import { programs } from "./shell.ts";

/**
 * One program that the user always allows in one project. Exactly these words, or with `more` also with others after them, where `LONGER` has it.
 * With `site` it is curl, reading from there.
 */
export type AllowRule = { project: string; command: string[]; more?: true; site?: string; /** It is no command: a server that the user connected, and its tool. This is the hash of what the tool said then. */ tool?: string; added: string };
/** What the user can choose under "Always allow", and the rules it would add. The rules never go to the page. */
export type Offer = AlwaysOffer & { rules: AllowRule[]; /** Instead of a rule, for what counts only until Wanderful closes. */ take?(): void };
export type Judged = { run: string } | { offers: Offer[]; /** Why no rule counts at the moment. */ trouble?: string };

// ---- What the words of a command say ----

/**
 * After these, other words may follow. Each has the options that are known to be harmless there. Everything else can be
 * allowed exactly: what an unknown program or option does is not guessed, because too many can run other code.
 */
const LONGER: Record<string, RegExp> = {
  "bun test": /^(?:-t|--timeout|--bail|--only|--todo|--coverage)$/,
  "cargo test": /^(?:--release|--all|--workspace|--lib|--all-targets|--locked|--offline|-q)$/,
  "cargo check": /^(?:--release|--all|--workspace|--lib|--all-targets|--locked|--offline|-q)$/,
  "go test": /^(?:-v|-race|-short)$/,
  "go vet": /^(?:-v)$/,
  pytest: /^(?:-q|-v|-x|-s|-k)$/,
  "git status": /^(?:-s|-b|-sb|--short|--branch)$/,
  "git log": /^(?:-\d{1,4}|-n|-p|--|--oneline|--stat|--graph|--all|--decorate|--name-only|--name-status)$/,
  "git diff": /^(?:--|--stat|--cached|--staged|--name-only|--name-status)$/,
  "git show": /^(?:--|--stat|--oneline|--name-only|--name-status)$/,
  "git blame": /^(?:--)$/,
  "git add": /^(?:--)$/,
  "git commit": /^(?:-m|-a|-am|-q)$/,
  ls: /^(?:-[1ahlrStR]+)$/,
  cat: /^(?:-n)$/,
  head: /^(?:-n|-\d{1,6})$/,
  tail: /^(?:-n|-\d{1,6})$/,
  wc: /^(?:-[lcwm]+)$/,
};

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

/** Whether a command is one of those, with nothing after it that is not known. */
function canGrow(root: string, words: string[]): boolean {
  const pair = words.slice(0, 2).join(" ");
  const name = Object.hasOwn(LONGER, pair) ? pair : words[0]!;
  if (!Object.hasOwn(LONGER, name)) return false;
  const after = words.slice(name.split(" ").length);
  // A folder or a pattern would also add files that hold secrets. To Git, the name of a file called "*" is a pattern too.
  if (name === "git add" && !after.every((word) => word === "--" || (!/[*?[\\]|^:/.test(word) && isFile(resolve(root, word))))) return false;
  return after.every((word) => (word.startsWith("-") ? LONGER[name]!.test(word) : !word.startsWith("@")));
}

/** bash's own commands that change what the ones after them mean, or run something. echo, true, false and pwd do not. */
const OWN = new Set(". : [ alias bg bind break builtin caller cd command compgen complete compopt continue declare dirs disown enable eval exec exit export fc fg getopts hash help history jobs kill let local logout mapfile popd printf pushd read readarray readonly return set shift shopt source suspend test times trap type typeset ulimit umask unalias unset wait".split(" "));

const SITE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
/** The sites that a curl reads from, or nothing when it could do more than read. No -L, which can lead to another site, and no headers, which can hold keys. */
function sitesOf([program, ...words]: string[]): string[] | undefined {
  if (program !== "curl") return undefined;
  const sites = new Set<string>();
  for (let at = 0; at < words.length; at++) {
    const word = words[at]!;
    if (/^-[sSfI]+$/.test(word)) continue;
    if (word === "--max-time" && /^\d{1,4}$/.test(words[at + 1] ?? "")) {
      at++;
      continue;
    }
    // Only letters that every reader of addresses understands alike: no @, \, #, port, or {a,b}, which curl takes apart.
    const site = /^https:\/\/([a-z0-9.-]+)(?:\/[\w.~%/+,;:!$'()*&=?-]*)?$/i.exec(word)?.[1]?.toLowerCase();
    if (!site || !SITE.test(site)) return undefined;
    sites.add(site);
  }
  return sites.size ? [...sites] : undefined;
}

/** Only read what they are given, whatever that is. */
const READS = new Set("cat cut echo expr false head id ls nl paste pwd rev seq stat tr true uname wc which whoami".split(" "));
/**
 * Whether a program only reads. The list is from OpenAI's Codex (Apache-2.0, `is_safe_command.rs` at 9ca99b5), made
 * narrower: not what searches whole folders, where files with secrets are, and nothing that can write.
 */
function onlyReads([program, ...words]: string[]): boolean {
  if (READS.has(program!)) return true;
  if (program === "tail") return !words.some((word) => /^-\w*f|^--f/i.test(word)); // would never end
  if (program === "uniq") return words.every((word) => /^-[cdiu]+$/.test(word)); // a second file would be written
  if (program === "grep") return words.every((word) => !word.startsWith("-") || /^-[EFHLchilnoqsvwxABCm\d]+$/.test(word)); // no -r
  if (program === "find") return !words.some((word) => /^-(?:exec|ok|delete|fls|fprint)/.test(word));
  if (program === "sed") return words.length <= 3 && words[0] === "-n" && /^(?:\d+,)?\d+p$/.test(words[1] ?? "") && !words[2]?.startsWith("-");
  return false;
}

/** Whether a word can name something that agents may not simply read: outside the project, secrets, or Git's own folder. */
function leadsAway(root: string, word: string): boolean {
  if (ADDRESS.test(word)) return !/^https?:/i.test(word) || isPathToo(root, word);
  const inOption = word.startsWith("-") ? word.slice(Math.max(0, word.search(/[/~]|\.\./))) : word;
  if (glued(word).some((rest) => reading(root, realPath(resolve(root, rest))) === "secret")) return true;
  return [word, inOption, ...glued(word).slice(0, 1), ...word.split(/[=:,]/)].some((piece) => {
    const path = piece.replace(/^@/, "");
    return path.startsWith("~") || path.toLowerCase().split("/").includes(".git") || reading(root, realPath(resolve(root, path))) !== "allowed";
  });
}

// ---- The file ----

/** The user's own rules. Agents can neither read nor write here: it is in Wanderful's own folder. */
export const allowedFile = () => join(appDir(), "allowed.toml");
/** For the user, who knows it as ~/.wanderful/allowed.toml. */
const fileName = () => allowedFile().replace(homedir(), "~");
const trouble = (why: string) => new UserError(`${fileName()} ${why}, so nothing in it counts. Correct it, or delete it to start again.`);

function ruleFrom(value: unknown): AllowRule {
  const { project, command, more, site, tool, added, ...others } = (value ?? {}) as Record<string, unknown>;
  const words = Array.isArray(command) && command.length && command.every((word) => typeof word === "string") ? (command as string[]) : undefined;
  if (Object.keys(others).length) throw trouble(`has “${Object.keys(others)[0]}”, which Wanderful does not know`);
  if (typeof project !== "string" || !project.startsWith("/") || !words || (added !== undefined && typeof added !== "string")) throw trouble("has a rule that is not complete");
  if (more !== undefined && typeof more !== "boolean") throw trouble("has a “more” that is neither true nor false");
  if (site !== undefined && (typeof site !== "string" || !SITE.test(site) || more || words.join() !== "curl")) throw trouble("has a site that is not right");
  if (tool !== undefined && (typeof tool !== "string" || !/^[0-9a-f]{64}$/.test(tool) || more || site || words.length !== 2)) throw trouble("has a tool that is not right");
  return { project, command: words, ...(more ? { more } : {}), ...(site === undefined ? {} : { site }), ...(tool === undefined ? {} : { tool }), added: added ?? "" } as AllowRule;
}

function rulesIn(text: string): AllowRule[] {
  let read: Record<string, unknown>;
  try {
    read = Bun.TOML.parse(text) as Record<string, unknown>;
  } catch {
    throw trouble("cannot be understood");
  }
  const { allow = [], ...others } = read;
  if (!Array.isArray(allow) || Object.keys(others).length) throw trouble("has something other than rules in it");
  return allow.map(ruleFrom);
}

/** All rules, or an error that says what is wrong. It is read again each time, so a rule that was taken away is gone at once. */
function readRules(): AllowRule[] {
  let file: number;
  try {
    // Not through a link: that could lead to a place where an agent can write.
    file = openSync(allowedFile(), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw trouble("cannot be opened, or is a link");
  }
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.nlink > 1 || info.mode & 0o022) throw trouble("is not a file that only you can write to");
    return rulesIn(readFileSync(file, "utf8"));
  } finally {
    closeSync(file);
  }
}

/** JSON's way to write text is also TOML's. A tab stays as it is, because Bun 1.3.8 reads \t as another letter. */
const quoted = (text: string) => `"${text.split("\t").map((part) => JSON.stringify(part).slice(1, -1)).join("\t")}"`;

/** Whether these rules come back from the file exactly as they are. */
function comesBack(text: string, rules: AllowRule[]): boolean {
  try {
    return Bun.deepEquals(rulesIn(text), rules);
  } catch {
    return false;
  }
}

function writeRules(rules: AllowRule[]): void {
  const lines = rules.map(({ project, command, more, site, tool, added }) =>
    ["[[allow]]", `project = ${quoted(project)}`, `command = [${command.map(quoted).join(", ")}]`, ...(more ? ["more = true"] : []), ...(site ? [`site = ${quoted(site)}`] : []), ...(tool ? [`tool = ${quoted(tool)}`] : []), `added = ${quoted(added)}`, ""].join("\n"));
  const text = ["# Commands that Wanderful runs without asking. Each rule is for one program in one project.", "# tool: not a command, but a tool of a server under Connections.", "# more = true: other words may follow, for a few commands where Wanderful knows which are harmless. Comments that you add are lost when Wanderful changes this file.", "", ...lines].join("\n");
  // Where a word cannot be written down exactly, there must be no rule instead of another one.
  if (!comesBack(text, rules)) throw new UserError("This command cannot be written down as a rule.");
  const fresh = join(privateDir(appDir()), "allowed.toml.new");
  writeFileSync(fresh, text, { mode: 0o600 });
  chmodSync(fresh, 0o600);
  renameSync(fresh, allowedFile());
}

const same = (a: AllowRule, b: AllowRule) => idOf(a) === idOf(b);
const idOf = ({ project, command, more, site, tool }: AllowRule) => createHash("sha256").update(JSON.stringify([project, command, !!more, site ?? null, ...(tool ? [tool] : [])])).digest("hex");

export function addAllowed(rules: AllowRule[]): void {
  const all = readRules();
  for (const rule of rules) if (!all.some((one) => same(one, rule))) all.push(rule);
  writeRules(all);
}

/** `id`: as `listAllowed` gives it. It is made from the rule, so a file that was changed meanwhile does not lose another one. */
export function removeAllowed(id: string): void {
  const all = readRules();
  const left = all.filter((one) => idOf(one) !== id);
  if (left.length === all.length) throw new UserError("This rule is not there any more.");
  writeRules(left);
}

export function listAllowed(): AllowedCommands {
  try {
    return { file: fileName(), rules: readRules().map((one): AllowedCommand => ({ id: idOf(one), project: one.project, says: inWords(one), added: one.added, ...(one.more && !canGrow(one.project, one.command) ? { idle: true as const } : {}) })) };
  } catch (error) {
    if (error instanceof UserError) return { file: fileName(), rules: [], trouble: error.message };
    throw error;
  }
}

// ---- Tools of servers that the user connected ----

/** Whether the user always allows this tool here, as it is now. */
export const allowsTool = (root: string, tool: string): boolean => readRules().some((rule) => rule.project === root && rule.tool === tool);
/** The server is gone, and with it what was allowed. `server`: its name in the rules. */
export function dropTools(server: string): void {
  const all = readRules();
  const left = all.filter((rule) => !rule.tool || rule.command[0] !== server);
  if (left.length < all.length) writeRules(left);
}

// ---- The decision ----

/** With quotes where the borders between words would not be clear. */
export const quotedWords = (words: readonly string[]) => words.map((word) => (/^[\w@%+=:,./^~-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)).join(" ");
/** A rule in words. */
const inWords = ({ command, more, site, tool }: AllowRule) =>
  site ? `curl https://${site}/…` : tool ? `${command[0]}: ${command[1]}` : quotedWords(command) + (more ? " …" : "");

function covers(root: string, rule: AllowRule, words: string[]): boolean {
  // Its words are names that a server chose, and not those of a command.
  if (rule.tool) return false;
  if (rule.site) return sitesOf(words)?.every((site) => site === rule.site) ?? false;
  if (!rule.command.every((word, at) => word === words[at])) return false;
  return rule.more ? canGrow(root, words) : rule.command.length === words.length;
}

/** Whether a program, as the reader understood it, may be looked up at all. The fixed rules see its words here without the quotes that could hide them. */
function isPlain(root: string, words: string[]): boolean {
  const [program, ...rest] = words;
  if (!program || OWN.has(program) || words.some((word) => leadsAway(root, word))) return false;
  return [program, program.toLowerCase()].every((name) => commandRule(root, [name, ...rest].join(" ")).say !== "ask");
}

function offersFor(root: string, missing: string[][]): Offer[] {
  const added = new Date().toISOString().slice(0, 10);
  const offer = (id: Offer["id"], says: string, rules: AllowRule[]): Offer => ({ id, says, covers: rules.map(inWords), rules });
  // A curl that sends something, or holds a key, is asked about each time.
  if (missing.some((words) => words[0]!.toLowerCase() === "curl" && !sitesOf(words))) return [];
  const exact = missing.map((command): AllowRule => ({ project: root, command, added }));
  const wider = exact.flatMap((rule): AllowRule[] => {
    const sites = sitesOf(rule.command);
    if (sites) return sites.length === 1 ? [{ project: root, command: ["curl"], site: sites[0]!, added }] : [];
    return canGrow(root, rule.command) ? [{ ...rule, more: true }] : [];
  });
  const site = wider.length === 1 && wider[0]!.site;
  const more = site ? `Read any page of ${site}` : exact.length === 1 ? "This, also with more after it" : "Each of these, also with more after it";
  return [offer("exact", "Exactly this", exact), ...(wider.length === exact.length ? [offer("wider", more, wider)] : [])];
}

/**
 * Whether a command runs because of the user's rules, or what could be allowed always. What always asks comes first, so no
 * rule beats it, and then nothing is offered. Every program in the command has to pass by itself.
 * `readingIsEnough`: in Auto, what only reads runs without any rule.
 */
export function judge(root: string, command: string, readingIsEnough: boolean): Judged {
  // A project that was moved, or has a link in its place, is not the folder that the rules are for.
  if (!existsSync(root) || realPath(root) !== root || commandRule(root, command).say === "ask") return { offers: [] };
  const all = programs(command);
  if (!all?.every((words) => isPlain(root, words))) return { offers: [] };
  if (readingIsEnough && all.every(onlyReads)) return { run: "It only reads." };
  let rules: AllowRule[];
  try {
    rules = readRules().filter((rule) => rule.project === root);
  } catch (error) {
    return { offers: [], trouble: error instanceof Error ? error.message : String(error) };
  }
  const without = all.filter((words) => !rules.some((rule) => covers(root, rule, words)));
  // Only reading is fine beside a rule, but it is not a yes of the user.
  const missing = without.filter((words) => !onlyReads(words));
  if (!missing.length && without.length < all.length) return { run: BY_RULE };
  return { offers: offersFor(root, missing.length ? missing : without) };
}

/** What can be allowed for a command that the user writes in Settings: the same as when an agent asks to run it, so nothing gets in here that always asks. */
export function offersByHand(root: string, command: string): Offer[] {
  const judged = judge(root, command, false);
  if ("run" in judged) throw new UserError("This runs without a question already.");
  if (judged.trouble) throw new UserError(judged.trouble);
  if (!judged.offers.length) throw new UserError("This cannot be allowed always. Commands that delete, send or reach outside the project ask each time, and so does what cannot be read with certainty, such as $NAME or *.");
  return judged.offers;
}
export function allowByHand(root: string, command: string, choice: string): void {
  const offer = offersByHand(root, command).find(({ id }) => id === choice);
  if (!offer) throw new UserError("This cannot be allowed always.");
  addAllowed(offer.rules);
}
