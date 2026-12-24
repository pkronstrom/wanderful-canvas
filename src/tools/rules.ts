import { readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { appDir } from "../store/paths.ts";

export type Reading = "allowed" | "secret" | "outside" | "refused";

const SECRET_NAME = [
  /^\.env(rc|[._-].+)?$/,
  /^\.(npmrc|netrc|pgpass|git-credentials|pypirc|htpasswd)$/,
  /^id_(rsa|dsa|ecdsa|ed25519)/,
  /\.(pem|key|p12|pfx|keystore|jks|kdbx|ppk)$/,
  /^([\w-]+[._-]|\.)?(credentials|secrets?)([._-][\w-]+)*\.(properties|json|ya?ml|toml|ini|txt|env)$/,
  /^\.?(credentials|secrets?)$/,
  /^\.dev\.vars$/,
  /\.(tfstate|tfvars)(\.(json|backup))?$/,
  /^(service[-_]?account|client[-_]secret).*\.json$/,
  /^auth\.json$/,
];
const NOT_SECRET = /^(\.env|credentials|secrets?)([._-][\w-]+)*[._-](example|sample|template|dist|schema)(\.\w+)?$|^\.env\.d\.ts$/;
const SECRET_FOLDER = new Set([".ssh", ".aws", ".gnupg", ".gcloud", ".kube", ".docker"]);

/** In the letters that a Mac's disk takes for the same: `ſ` is an `s` there. */
const plainly = (path: string) => path.normalize("NFKC").toLowerCase();

/** Whether `path`, a real path, usually holds secrets. Compared in lower case, as macOS does. */
export function holdsSecrets(path: string): boolean {
  const parts = plainly(path).split(sep);
  const name = parts.pop() ?? "";
  if (NOT_SECRET.test(name)) return false;
  // The address of a remote can have a password in it.
  if (name === "config" && parts.includes(".git")) return true;
  return SECRET_NAME.some((rule) => rule.test(name)) || parts.some((part) => SECRET_FOLDER.has(part));
}

const STEERS = new Set([".git", ".husky", ".vscode", ".idea", ".zed", ".claude", ".codex", ".cursor", ".agents", ".gemini", ".opencode", ".windsurf", ".devcontainer", ".githooks", ".mcp.json", ".envrc", ".cursorrules", ".windsurfrules", ".clinerules", "opencode.json", ".pre-commit-config.yaml", "lefthook.yml", "mise.toml", ".mise.toml", "agents.md", "agents.override.md", "gemini.md", "claude.md", "claude.local.md"]);
/** Whether other programs run what is written here, or agents follow it from then on. `path`: within the project. */
export const steers = (path: string) => {
  const parts = plainly(path).split(sep);
  return parts.some((part) => STEERS.has(part)) || (parts.includes(".github") && /^(workflows|actions|copilot-instructions\.md)$/.test(parts[parts.indexOf(".github") + 1] ?? ""));
};

/** How to look a file up in a list, on a disk where `Plan.md` and `plan.md` are the same one. */
export const sameFile = (path: string) => path.normalize("NFC").toLowerCase();

/** Files that agents may not see. They are also known by what does not change when they are renamed. */
export type Hidden = { paths: string[]; has(path: string): boolean };
export function hiddenFiles(files: readonly { path: string; ino?: number }[]): Hidden {
  const paths = new Set(files.map((file) => sameFile(file.path)));
  const inodes = new Set(files.flatMap((file) => file.ino ?? []));
  const ino = (path: string) => {
    try {
      return statSync(path, { throwIfNoEntry: false })?.ino;
    } catch {
      return undefined;
    }
  };
  return { paths: files.map((file) => file.path), has: (path) => paths.has(sameFile(path)) || (inodes.size > 0 && inodes.has(ino(path) ?? -1)) };
}

export function isInside(folder: string, path: string): boolean {
  const way = relative(folder, path);
  return way === "" || (way !== ".." && !way.startsWith(".." + sep) && !isAbsolute(way));
}

/**
 * The path after following links. For something that does not exist yet, its nearest existing folder is followed. A
 * link to something missing counts as where it leads, because writing to it creates the file there.
 */
export function realPath(path: string, links = 0): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    if (parent === path) return path;
    const place = join(realPath(parent, links), basename(path));
    let target: string;
    try {
      target = readlinkSync(place);
    } catch {
      return place;
    }
    // Links that go round in circles lead nowhere, which is not inside the project.
    return links > 40 ? sep : realPath(resolve(dirname(place), target), links + 1);
  }
}

/** What the reading rules say about `path`, which must be a real path, for a project at the real path `root`. */
export function reading(root: string, path: string): Reading {
  if (isInside(realPath(appDir()), path)) return "refused"; // our own sign-ins and databases
  if (!isInside(root, path)) return "outside";
  return holdsSecrets(relative(root, path)) ? "secret" : "allowed";
}
