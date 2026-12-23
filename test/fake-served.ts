// A pretend server with chat models, in the form of OpenAI. As a program: bun test/fake-served.ts <model> <port> <folder for notes>
// It answers "I am <model>". With `slow` in the question it goes on until it is told to stop, or until there is a file `go` in that folder.
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export function serving(port: number, models: string[], notes: string) {
  return Bun.serve({
    port, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/v1/models") return Response.json({ object: "list", data: models.map((id) => ({ id })) });
      if (pathname !== "/v1/chat/completions") return new Response("", { status: 404 });
      const { model, messages, chat_template_kwargs } = (await request.json()) as { model: string; messages: unknown[]; chat_template_kwargs?: object };
      appendFileSync(join(notes, "asked.txt"), `${model} ${JSON.stringify(chat_template_kwargs ?? {})}\n`);
      const slow = JSON.stringify(messages.at(-1)).includes("slow");
      const line = (delta: object, finish: string | null = null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      return new Response(new ReadableStream({
        async start(out) {
          // As those do that load the model only now.
          out.enqueue(line({ role: "assistant", content: "" }));
          while (existsSync(join(notes, "load"))) await Bun.sleep(20);
          out.enqueue(line({ content: `I am ${model}` }));
          while (slow && !request.signal.aborted && !existsSync(join(notes, "go"))) await Bun.sleep(20);
          if (request.signal.aborted) return;
          out.enqueue(line({}, "stop"));
          out.enqueue("data: [DONE]\n\n");
          out.close();
        },
      }), { headers: { "content-type": "text/event-stream" } });
    },
  });
}

if (import.meta.main) {
  const [model, port, notes] = process.argv.slice(2) as [string, string, string];
  appendFileSync(join(notes, "ran.txt"), `+${model}\n`);
  process.on("SIGTERM", () => { appendFileSync(join(notes, "ran.txt"), `-${model}\n`); process.exit(0); });
  // Loading.
  while (existsSync(join(notes, "hold"))) await Bun.sleep(20);
  serving(Number(port), [model === "badly" ? "other" : model], notes);
}
