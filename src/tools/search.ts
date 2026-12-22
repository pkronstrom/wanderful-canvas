import { type Dirent, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { holdsSecrets, isInside, realPath, reading, type Hidden } from "./rules.ts";

const SKIP = new Set([".git", "node_modules", ".venv", "__pycache__", ".next", "dist", "build", "target"]);
const MAX_FILES = 50_000;

export type FileList = { files: string[]; secret: number; outside: number; hidden: number; cut: boolean };

/** Runs a program without a shell and gives its output. Stops it at `limit` bytes or when `signal` aborts. */
async function output(argv: string[], cwd: string, signal: AbortSignal | undefined, limit = 20_000_000) {
  const child = Bun.spawn(argv, { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", signal, timeout: 30_000 });
  const errors = new Response(child.stderr).text();
  const decoder = new TextDecoder();
  let text = "";
  let cut = false;
  for await (const chunk of child.stdout) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > limit) {
      cut = true;
      child.kill();
      break;
    }
  }
  const code = await child.exited;
  signal?.throwIfAborted();
  if (child.signalCode && !cut) throw new Error("The search took too long. Try a narrower folder or pattern.");
  return { text, code, cut, error: await errors };
}

/** Every file an agent may read below `folder`, relative to `root`. Counts what the reading rules left out. */
export async function listFiles(root: string, folder: string, signal?: AbortSignal, hidden?: Hidden): Promise<FileList> {
  const given = resolve(root, folder);
  const start = realPath(given);
  if (!isInside(root, start)) throw new Error(`${folder} is outside the project. Search covers only the project.`);
  const info = statSync(start, { throwIfNoEntry: false });
  if (!info) throw new Error(`There is no ${folder} in the project.`);
  if (!info.isDirectory()) {
    const secret = reading(root, start) !== "allowed" || holdsSecrets(given);
    const isHidden = !!hidden?.has(start);
    return { files: secret || isHidden ? [] : [relative(root, start)], secret: secret ? 1 : 0, outside: 0, hidden: isHidden ? 1 : 0, cut: false };
  }

  let found: string[];
  let cut = false;
  // Git knows what is ignored. `core.fsmonitor` could otherwise start a program named in the project's own settings.
  const git = await output(
    ["git", "-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    start,
    signal,
  ).catch((error) => {
    signal?.throwIfAborted();
    if (error?.code === "ENOENT") return undefined;
    throw error;
  });
  if (git?.code === 0) {
    found = git.text.split("\0").filter(Boolean).map((path) => join(start, path));
  } else {
    found = [];
    const walk = (dir: string) => {
      let entries: Dirent[];
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (found.length >= MAX_FILES) return;
        if (entry.isDirectory()) {
          if (!SKIP.has(entry.name)) walk(join(dir, entry.name));
        } else found.push(join(dir, entry.name));
      }
    };
    try {
      readdirSync(start);
    } catch {
      throw new Error(`This computer does not let Wanderful read ${folder === "." ? root : folder}.`);
    }
    walk(start);
  }
  if (found.length >= MAX_FILES) {
    cut = true;
    found.length = MAX_FILES;
  }

  const list: FileList = { files: [], secret: 0, outside: 0, hidden: 0, cut };
  for (const path of new Set(found)) {
    const real = realPath(path);
    if (hidden?.has(real)) {
      list.hidden++;
      continue;
    }
    const verdict = reading(root, real);
    // A link is judged by where it leads and also by its own name.
    if (verdict === "secret" || (verdict === "allowed" && reading(root, path) === "secret")) list.secret++;
    else if (verdict === "allowed") list.files.push(relative(root, path));
    else list.outside++;
  }
  list.files.sort();
  return list;
}

function leftOut({ secret, outside, hidden, cut }: FileList): string {
  const notes: string[] = [];
  if (secret) notes.push(`${secret} file${secret > 1 ? "s" : ""} that may hold secrets`);
  if (hidden) notes.push(`${hidden} file${hidden > 1 ? "s" : ""} the user hid from agents`);
  if (outside) notes.push(`${outside} link${outside > 1 ? "s" : ""} leading outside the project`);
  const text = notes.length ? `\n(Skipped ${notes.join(" and ")}.)` : "";
  return cut ? `${text}\n(Only the first ${MAX_FILES} files were looked at.)` : text;
}

const matching = (files: string[], glob: string | undefined) => {
  if (!glob) return files;
  const pattern = new Bun.Glob(glob.includes("/") ? glob : `**/${glob}`);
  return files.filter((file) => pattern.match(file));
};

/**
 * Where to search. `approved`: a folder or file outside the project that the user let the agent look in. What is found
 * there is given with its full path, and the rules about secrets hold there as well.
 */
function placeOf(root: string, path: string | undefined, approved: string | undefined): { root: string; path: string; before: string } {
  if (approved === undefined) return { root, path: path ?? ".", before: "" };
  const folder = statSync(approved, { throwIfNoEntry: false })?.isDirectory() ? approved : dirname(approved);
  return { root: folder, path: folder === approved ? "." : approved, before: folder.endsWith("/") ? folder : `${folder}/` };
}

export async function findFiles(project: string, args: { glob?: string; path?: string }, signal?: AbortSignal, hidden?: Hidden, approved?: string): Promise<string> {
  const { root, path, before } = placeOf(project, args.path, approved);
  const list = await listFiles(root, path, signal, hidden);
  const files = matching(list.files, args.glob);
  const shown = files.slice(0, 500).map((file) => before + file);
  const more = files.length > shown.length ? `\n(${files.length - shown.length} more. Use a narrower pattern.)` : "";
  return (shown.join("\n") || "No files found.") + more + leftOut(list);
}

export async function grepFiles(
  project: string,
  args: { pattern: string; path?: string; glob?: string; ignoreCase?: boolean },
  signal?: AbortSignal,
  hidden?: Hidden,
  approved?: string,
): Promise<string> {
  const { root, path, before } = placeOf(project, args.path, approved);
  const list = await listFiles(root, path, signal, hidden);
  const files = matching(list.files, args.glob);
  const lines: string[] = [];
  // grep runs outside our process, so a slow pattern cannot hold up everyone else. Files go in batches that fit a command line.
  for (let at = 0; at < files.length && lines.length <= 200; ) {
    const batch: string[] = [];
    for (let size = 0; at < files.length && size < 100_000; at++) {
      batch.push(`./${files[at]}`);
      size += Buffer.byteLength(files[at]!) + 3;
    }
    const flags = args.ignoreCase ? "-nHIEi" : "-nHIE";
    const result = await output(["grep", flags, "-m", "50", "-e", args.pattern, "--", ...batch], root, signal, 2_000_000);
    if (result.code > 1 && !result.text && !result.cut) throw new Error(result.error.trim().split("\n")[0] || "grep failed");
    for (const line of result.text.split("\n")) if (line) lines.push(before + line.slice(2, 402));
  }
  const more = lines.length > 200 ? "\n(More matches were left out. Use a narrower pattern.)" : "";
  return (lines.slice(0, 200).join("\n") || "No matches.") + more + leftOut(list);
}
