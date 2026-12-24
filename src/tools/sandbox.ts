import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { appDir } from "../store/paths.ts";
import { isInside, realPath } from "./rules.ts";

/** Where Wanderful itself listens. A command that got hold of the key must not answer questions for the user. */
export const ownPorts = new Set<number>();
const TOOL = "/usr/bin/sandbox-exec";
const shell = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const under = (paths: string[]) => paths.map((path) => `(subpath ${JSON.stringify(path)})`).join(" ");

/** Caches that build tools share between projects. */
const CACHES = ["Library/Caches", ".cache", ".npm", ".bun/install/cache", ".cargo/registry", ".cargo/git"];
const PRIVATE = [
  ".ssh", ".aws", ".gnupg", ".kube", ".docker", ".azure", ".config/gcloud", ".config/gh", ".secretstore", "Library/Keychains",
  // What browsers and other apps keep. The page has the key to Wanderful there, and the history can have it in an address.
  "Library/Safari", "Library/WebKit", "Library/Cookies", "Library/HTTPStorages", "Library/Containers", "Library/Group Containers", "Library/Biome", "Library/Suggestions", "Library/Metadata/CoreSpotlight",
  "Library/Application Support/Google/Chrome", "Library/Application Support/Knowledge", "Library/Caches/Google/Chrome", ".mozilla", ".cache/chrome-devtools-mcp",
  // Sign-ins of other programs, and what was typed in a terminal. Not `.npmrc`: without it npm would ask the public registry for private packages.
  ".netrc", ".git-credentials", ".config/git/credentials", ".pypirc", ".pgpass", ".my.cnf", ".composer/auth.json", ".config/rclone", ".vault-token", ".config/op", ".cargo/credentials", ".cargo/credentials.toml", ".gem/credentials", ".terraform.d/credentials.tfrc.json",
  ".codex/auth.json", ".claude/.credentials.json", ".claude.json", ".zsh_history", ".zsh_sessions", ".bash_history", ".python_history", ".node_repl_history", ".psql_history", ".local/share/fish/fish_history",
];
/** Browsers have a folder for each edition, so these are beginnings of names. */
const BROWSERS = ["Google/Chrome", "Chrom", "Arc", "BraveSoftware", "Microsoft Edge", "Vivaldi", "com.operasoftware.", "Firefox", "Mozilla", "zen", "Zen", "Orion", "Dia", "Comet", "DuckDuckGo", "DuckAi", "LibreWolf", "librewolf", "Waterfox", "TorBrowser", "Thorium", "Helium",
  "com.apple.Safari", "com.apple.WebKit", "com.google.Chrome", "org.chromium.", "org.mozilla.", "com.brave.", "com.microsoft.edgemac", "com.vivaldi.", "company.thebrowser.", "com.duckduckgo.", "com.kagi.", "app.zen-browser", "net.imput.helium", "ai.perplexity."];

/** For a pattern of the limits. Quotes cannot stand in one, so any letter counts there. */
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/["\n]/g, ".");
const matching = (pattern: string) => `(regex #"${pattern}")`;
/** A name in all the letters that a Mac's disk takes for the same. A file that is made is checked by the letters it was asked for. */
const anyLetters = (name: string) => [...name].map((one) => (/[a-z]/.test(one) ? `(${[one, one.toUpperCase(), ...(one === "k" ? ["\u212a"] : one === "s" ? ["\u017f"] : [])].join("|")})` : escaped(one))).join("");
const names = (...all: string[]) => `(${all.map(anyLetters).join("|")})`;

/**
 * Git runs programs that are named in its folder, later and without any limits. So nobody may write what names them, or
 * put another folder in its place. `commondir` says where Git finds the rest. Also in repositories inside the project.
 */
function git(root: string): string[] {
  const at = `^${escaped(root === "/" ? "" : root)}/(.*/)?${names(".git")}`;
  const inside = `(${names("modules")}/.+/|${names("worktrees")}/[^/]+/)?`;
  return [
    `(deny file-write* ${matching(`${at}$`)} ${matching(`${at}/${inside}${names("hooks", "config", "config.worktree", "commondir")}(/|$)`)})`,
    `(deny file-write-unlink (require-all (vnode-type DIRECTORY) ${matching(`${at}/${names("modules", "worktrees")}(/|$)`)}))`,
  ];
}

/** Later rules win. Reading and the network stay open, apart from the places that usually hold keys and Wanderful itself. */
function profile(root: string, temporary: string[], hidden: string[], kept: string[], home: string): string {
  const inHome = (names: string[]) => names.map((name) => realPath(join(home, name)));
  const closed = [realPath(appDir()), ...inHome(PRIVATE)];
  // Without these, renaming a folder would give a hidden file another path.
  const above = new Set<string>();
  // Elsewhere the rules for Git's folder would not match, so the project itself cannot be moved away and back.
  for (let at = root; at !== dirname(at); at = dirname(at)) above.add(at);
  for (const path of [...hidden, ...kept]) for (let at = dirname(path); isInside(root, at); at = dirname(at)) above.add(at);
  // The same for what is closed, which can be inside any folder that may be written to.
  for (const path of closed) for (let at = dirname(path); at !== dirname(at); at = dirname(at)) above.add(at);
  const literal = (paths: Iterable<string>) => [...paths].map((path) => `(literal ${JSON.stringify(path)})`).join(" ");
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* ${under([root, ...temporary, "/dev", ...inHome(CACHES)])})`,
    ...git(root),
    `(deny file-read* file-write* ${under(closed)} ${matching(`^${escaped(home)}/Library/(Application Support|Caches)/(${BROWSERS.map(escaped).join("|")})`)})`,
    ...(hidden.length ? [`(deny file-read* file-write* ${literal(hidden)})`] : []),
    `(deny file-write* ${literal(above)}${kept.length ? ` ${under(kept)}` : ""})`,
    // Signing a commit works when the system's key agent has the key. The private one is never readable here.
    `(allow file-read* ${matching(`^${escaped(home)}/\\.ssh/[^/]+\\.pub$`)})`,
    // What these start has no limits: the system opening a file, another app told to do something, a terminal or container that runs already.
    "(deny lsopen)",
    "(deny appleevent-send)",
    `(deny network-outbound ${matching("^(/private)?/tmp/tmux-")} ${matching("/docker[^/]*\\.sock$")})`,
    // Nor may it take Wanderful's place there after a crash: open pages would tell it the key.
    ...[...ownPorts].map((port) => `(deny network-outbound (remote ip "*:${port}")) (deny network-bind (local ip "*:${port}"))`),
  ].join("\n");
}

/** Variables that hold a key or a password by their name. This stops what gets out by accident. Code that looks for them finds them in our own process. */
const keysIn = (env: Record<string, string | undefined>) => Object.keys(env).filter((name) => /^\w+$/.test(name) && /(KEY|TOKEN|SECRET|PASSW(OR)?D|CREDENTIAL|_PAT|_PWD)S?(_?\d+)?$/i.test(name));

/** `command` limited to writing in the project, without the files that are `kept`, and to reading what is not `hidden`, or undefined where this system cannot do that. */
export function confined(root: string, command: string, hidden: Iterable<string> = [], temporary = [realPath(tmpdir()), "/private/tmp"], kept: string[] = [], home = realPath(homedir())): string | undefined {
  if (process.platform !== "darwin" || !existsSync(TOOL)) return undefined;
  return `${keysIn(process.env).map((name) => `unset ${name}; `).join("")}exec ${TOOL} -p ${shell(profile(root, temporary, [...hidden], kept, home))} /bin/bash -c ${shell(command)}`;
}

/** Whether a command that failed was probably stopped by these limits. */
export const wasLimited = (output: string): boolean => /operation not permitted|EPERM|No private key found|sandbox/i.test(output);
