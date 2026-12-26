import type { NotesChange, PdfNotes } from "../pdf-notes.ts";
import type { LiveEvent } from "../shared.ts";

/** The address carries the secret once, after `#`, which browsers never send anywhere. It is then kept for this address only. */
const given = new URLSearchParams(location.hash.slice(1));
if (given.has("key") || given.has("tab")) {
  if (given.has("key")) localStorage.setItem("key", given.get("key")!);
  const [project, tab, conversation, ask] = ["project", "tab", "in", "ask"].map((name) => given.get(name));
  if (project && tab) localStorage.setItem(`tab:${project}`, tab);
  // A first question that somebody suggests. It waits in the field, and what is being written there already stays.
  if (conversation && ask && !localStorage.getItem(`draft:${conversation}`)) localStorage.setItem(`draft:${conversation}`, ask);
  history.replaceState(null, "", project ? `/#project=${project}` : "/");
}
const headers = () => ({ authorization: `Bearer ${localStorage.getItem("key") ?? ""}` });

export class SignedOut extends Error {}
/** The note says something else by now. */
export class Conflict extends Error {
  constructor(message: string, readonly theirs: { text: string; stamp: string }) {
    super(message);
  }
}
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function check(response: Response): Promise<Response> {
  if (response.status === 401) throw new SignedOut("This page has an old key.");
  if (!response.ok) {
    const { error = "Something went wrong", ...rest } = (await response.json().catch(() => ({}))) as { error?: string; text?: string; stamp?: string };
    throw response.status === 409 ? new Conflict(error, rest as Conflict["theirs"]) : new Error(error);
  }
  return response;
}

class Unreachable extends Error {}
const reach = (path: string, options: RequestInit) =>
  fetch(`/api/${path}`, options).catch((error) => {
    if (options.signal?.aborted) throw error;
    throw new Unreachable("Wanderful is not running.");
  });

/** How long each try may take. Several connections can be dead, so the first ones are short. The last one gets time for a slow network. */
const TRIES = [1200, 1500, 2500, 5000, 20_000];
/**
 * For calls that may be sent twice. A phone that slept can send them into a connection that is dead without knowing it,
 * and would wait there for half a minute.
 */
async function again<T>(path: string, options: RequestInit): Promise<T> {
  for (const [at, time] of TRIES.entries()) {
    const signal = AbortSignal.timeout(time);
    try {
      return await (await check(await reach(path, { ...options, signal }))).json();
    } catch (error) {
      if (!signal.aborted && !(error instanceof Unreachable)) throw error;
      if (at === TRIES.length - 1) throw signal.aborted ? new Error("Wanderful does not answer. Check the connection.") : error;
    }
  }
  throw new Error("unreachable");
}

/** Whether a password opens this page, for somebody without the key. */
export const hasPassword = async (): Promise<boolean> => ((await (await check(await reach("enter", {}))).json()) as { password: boolean }).password;
/** Gets the key, and starts the page again with it. */
export async function enter(password: string): Promise<void> {
  const { key } = (await (await check(await reach("enter", { method: "POST", body: JSON.stringify({ password }) }))).json()) as { key: string };
  localStorage.setItem("key", key);
  location.reload();
}

export const get = <T>(path: string): Promise<T> => again(path, { headers: headers() });
/** Like `post`, for what does no harm when it arrives twice. */
export const postAgain = <T>(path: string, body: unknown = {}): Promise<T> => again(path, { method: "POST", headers: headers(), body: JSON.stringify(body) });
/** For an answer that may be something else than JSON. */
export const postFor = async (path: string, body: unknown = {}): Promise<Response> => check(await reach(path, { method: "POST", headers: headers(), body: JSON.stringify(body) }));
export const post = async <T>(path: string, body: unknown = {}): Promise<T> => (await postFor(path, body)).json();

/** Sends a file's content as it is. */
export const upload = async (project: string, file: Blob): Promise<string> =>
  ((await (await check(await reach(`projects/${project}/file`, { method: "POST", headers: headers(), body: file }))).json()) as { hash: string }).hash;
/** A stored file of the project that is open. */
export const bytesOf = async (hash: string): Promise<ArrayBuffer> =>
  (await check(await reach(`projects/${new URLSearchParams(location.hash.slice(1)).get("project")}/file/${hash}`, { headers: headers() }))).arrayBuffer();

const notesOf = (id: string) => `projects/${new URLSearchParams(location.hash.slice(1)).get("project")}/item/${id}/notes`;
/** The notes on a PDF of the project that is open, and the hash of their file. */
export const pdfNotes = (id: string): Promise<PdfNotes & { hash?: string }> => get(notesOf(id));
export const savePdfNotes = (id: string, change: NotesChange): Promise<{ hash: string }> => postAgain(notesOf(id), change);

/** A picture that an answer or a note names, from the project or the web. */
export const pictureAt = async (address: string): Promise<Blob> =>
  (await check(await reach(`projects/${new URLSearchParams(location.hash.slice(1)).get("project")}/picture?of=${encodeURIComponent(address)}`, { headers: headers() }))).blob();

/** Follows a conversation until `signal` aborts. Connects again after a drop, which starts with everything. */
export async function follow(path: string, onEvent: (event: LiveEvent) => void, onLink: (state: "ok" | "lost" | "signed-out") => void, signal: AbortSignal) {
  // How long it may take to answer. It does at once when the connection is alive, and longer on a slow network.
  let first = 2500;
  while (!signal.aborted) {
    // A phone that slept can keep a dead connection open. The server says something every 15 seconds.
    const quiet = new AbortController();
    let heard = Date.now();
    let patience = first;
    first = Math.min(first * 2, 35_000);
    const look = () => void (Date.now() - heard > patience && quiet.abort());
    const timer = setInterval(look, 500);
    document.addEventListener("visibilitychange", look);
    try {
      // Not by way of the cache: there Firefox lets a second tab wait until the first one's answer ends, which this never does.
      const response = await check(await reach(path, { headers: headers(), cache: "no-store", signal: AbortSignal.any([signal, quiet.signal]) }));
      [heard, patience, first] = [Date.now(), 35_000, 2500];
      onLink("ok");
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      for (let rest = ""; ; ) {
        const { value, done } = await reader.read();
        if (done) break;
        heard = Date.now();
        const lines = (rest + value).split("\n");
        rest = lines.pop()!;
        for (const line of lines) onEvent(JSON.parse(line));
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SignedOut) return onLink("signed-out");
    } finally {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    }
    if (signal.aborted) return;
    onLink("lost");
    await new Promise((done) => setTimeout(done, 1000));
  }
}
