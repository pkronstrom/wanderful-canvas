// A pretend server that turns sound into text, in the form of OpenAI. As a program: bun test/fake-hearing.ts <port> <model> <folder for notes>
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const CLIP = "The green frog sits by the pond, and seven ducks are looking for bread.";
/** `lists`: the models that it names. `heard`: called for each file, and gives the answer. */
export function hearing(port: number, options: { lists: () => string[]; heard?: (form: FormData, at: number, request: Request) => Response | Promise<Response> }) {
  let at = 0;
  return Bun.serve({
    port, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/v1/models") return Response.json({ object: "list", data: options.lists().map((id) => ({ id })) });
      if (pathname !== "/v1/audio/transcriptions") return new Response("", { status: 404 });
      const form = await request.formData();
      return options.heard?.(form, at++, request) ?? Response.json({ text: CLIP });
    },
  });
}

if (import.meta.main) {
  const [port, model, notes] = process.argv.slice(2);
  // Some write beside where they are started.
  writeFileSync("mine.txt", "x");
  let used = false;
  hearing(Number(port), { lists: () => (used ? [model!] : []), heard: () => { used = true; return Response.json({ text: CLIP }); } });
  appendFileSync(join(notes!, "ran.txt"), "started\n");
  process.on("SIGTERM", () => { appendFileSync(join(notes!, "ran.txt"), "ended\n"); process.exit(0); });
}
