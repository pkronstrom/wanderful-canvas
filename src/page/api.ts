import type { LiveEvent } from "../shared.ts";

/** The address carries the secret once, after `#`, which browsers never send anywhere. It is then kept for this address only. */
const given = new URLSearchParams(location.hash.slice(1));
if (given.has("key")) {
  localStorage.setItem("key", given.get("key")!);
  const project = given.get("project");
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
  if (response.status === 401) throw new SignedOut("Wanderful was restarted.");
  if (!response.ok) {
    const { error = "Something went wrong", ...rest } = (await response.json().catch(() => ({}))) as { error?: string; text?: string; stamp?: string };
    throw response.status === 409 ? new Conflict(error, rest as Conflict["theirs"]) : new Error(error);
  }
  return response;
}

const reach = (path: string, options: RequestInit) =>
  fetch(`/api/${path}`, options).catch((error) => {
    if (options.signal?.aborted) throw error;
    throw new Error("Wanderful is not running.");
  });

export const get = async <T>(path: string): Promise<T> => (await check(await reach(path, { headers: headers() }))).json();
export const post = async <T>(path: string, body: unknown = {}): Promise<T> =>
  (await check(await reach(path, { method: "POST", headers: headers(), body: JSON.stringify(body) }))).json();

/** Sends a file's content as it is. */
export const upload = async (project: string, file: Blob): Promise<string> =>
  ((await (await check(await reach(`projects/${project}/file`, { method: "POST", headers: headers(), body: file }))).json()) as { hash: string }).hash;
/** A stored file of the project that is open. */
export const bytesOf = async (hash: string): Promise<ArrayBuffer> =>
  (await check(await reach(`projects/${new URLSearchParams(location.hash.slice(1)).get("project")}/file/${hash}`, { headers: headers() }))).arrayBuffer();

/** A picture that an answer or a note names, from the project or the web. */
export const pictureAt = async (address: string): Promise<Blob> =>
  (await check(await reach(`projects/${new URLSearchParams(location.hash.slice(1)).get("project")}/picture?of=${encodeURIComponent(address)}`, { headers: headers() }))).blob();

/** Follows a conversation until `signal` aborts. Connects again after a drop, which starts with everything. */
export async function follow(path: string, onEvent: (event: LiveEvent) => void, onLink: (state: "ok" | "lost" | "signed-out") => void, signal: AbortSignal) {
  while (!signal.aborted) {
    // A phone that slept can keep a dead connection open. The server says something every 15 seconds.
    const quiet = new AbortController();
    let heard = Date.now();
    const look = () => void (Date.now() - heard > 35_000 && quiet.abort());
    const timer = setInterval(look, 5000);
    document.addEventListener("visibilitychange", look);
    try {
      const response = await check(await reach(path, { headers: headers(), signal: AbortSignal.any([signal, quiet.signal]) }));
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
