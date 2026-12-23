import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { appDir } from "../store/paths.ts";
import { isInside, realPath } from "./rules.ts";

const TOOL = "/usr/bin/sandbox-exec";
const shell = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const under = (paths: string[]) => paths.map((path) => `(subpath ${JSON.stringify(path)})`).join(" ");

/** Caches that build tools share between projects. */
const CACHES = ["Library/Caches", ".cache", ".npm", ".bun/install/cache", ".cargo/registry", ".cargo/git"];
const PRIVATE = [".ssh", ".aws", ".gnupg", ".kube", ".docker", ".azure", ".config/gcloud", ".config/gh", ".secretstore", "Library/Keychains"];

/** Later rules win. Reading and the network stay open, apart from the places that usually hold keys. */
function profile(root: string, temporary: string[], hidden: string[], kept: string[]): string {
  const home = realPath(homedir());
  // Without these, renaming a folder would give a hidden file another path.
  const above = new Set<string>();
  for (const path of [...hidden, ...kept]) for (let at = dirname(path); isInside(root, at); at = dirname(at)) above.add(at);
  // The same for Wanderful's own folder, which can be inside any folder that may be written to.
  for (let at = dirname(realPath(appDir())); at !== dirname(at); at = dirname(at)) above.add(at);
  const literal = (paths: Iterable<string>) => [...paths].map((path) => `(literal ${JSON.stringify(path)})`).join(" ");
  const inHome = (names: string[]) => names.map((name) => realPath(join(home, name)));
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* ${under([root, ...temporary, "/dev", ...inHome(CACHES)])})`,
    // Git runs programs that are named here, later and without any limits.
    `(deny file-write* ${under([join(root, ".git/hooks"), join(root, ".git/config")])})`,
    `(deny file-read* file-write* ${under([realPath(appDir()), ...inHome(PRIVATE)])})`,
    ...(hidden.length ? [`(deny file-read* file-write* ${literal(hidden)})`] : []),
    ...(above.size ? [`(deny file-write* ${literal(above)}${kept.length ? ` ${under(kept)}` : ""})`] : []),
    // Signing a commit works when the system's key agent has the key. The private one is never readable here.
    `(allow file-read* (regex #"^${home.replace(/[^\w/]/g, "\\$&")}/\\.ssh/[^/]+\\.pub$"))`,
  ].join("\n");
}

/** `command` limited to writing in the project, without the files that are `kept`, and to reading what is not `hidden`, or undefined where this system cannot do that. */
export function confined(root: string, command: string, hidden: Iterable<string> = [], temporary = [realPath(tmpdir()), "/private/tmp"], kept: string[] = []): string | undefined {
  if (process.platform !== "darwin" || !existsSync(TOOL)) return undefined;
  return `exec ${TOOL} -p ${shell(profile(root, temporary, [...hidden], kept))} /bin/bash -c ${shell(command)}`;
}

/** Whether a command that failed was probably stopped by these limits. */
export const wasLimited = (output: string): boolean => /operation not permitted|EPERM|No private key found|sandbox/i.test(output);
