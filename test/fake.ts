import { createModels } from "@earendil-works/pi-ai/models";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";

type Check = { userMessages: string[]; refusedBefore: string[]; command: string };
type Call = [name: string, args: Record<string, unknown>];

/**
 * A model that does what the question says. A question of the form `DO [["bash",{"command":"ls"}]]` makes those calls
 * in one answer; `FAIL` fails; pictures it was sent show as <picture of N bytes>; `LONG` answers slowly; anything else is answered with the questions it has seen.
 */
/** `says`: its answer to everything, instead of what it was sent. */
export function fakeModels(speed = 2000, says?: string) {
  const faux = fauxProvider({ tokensPerSecond: speed });
  const checks: Check[] = [];
  /** The newest question as it was sent, with what the app says before it. */
  const sent: string[] = [];
  /** What was sent to be summarised. */
  const summed: { title: string; conversation: { question: string; answer: string }[] }[] = [];
  let calls = 0;
  let failing = false;
  faux.setResponses(
    Array(500).fill((context: { messages: { role: string; content: unknown }[] }) => {
      const whole = (message: { content: unknown }) =>
        typeof message.content === "string"
          ? message.content
          : (message.content as { type?: string; text?: string; data?: string }[]).map((block) => (block.type === "image" ? `<picture of ${Buffer.from(block.data!, "base64").length} bytes>` : (block.text ?? ""))).join("");
      // Not what the app says about an empty canvas, which goes with every first question.
      const text = (message: { content: unknown }) => whole(message).replaceAll(/\(From Wanderful: [^)]*\)\n\n(?:The user's question:\n\n)?/g, "");
      const messages = context.messages.filter((message) => message.role !== "system");
      const last = messages.at(-1)!;
      if (last.role === "user") sent.push(whole(last));
      if (last.role === "user" && text(last).startsWith('{"projectFolder"')) {
        const asked = JSON.parse(text(last)) as Check;
        checks.push(asked);
        if (asked.command.includes("odd")) return fauxAssistantMessage("Sure, go ahead!");
        const allow = asked.command.includes("fine");
        return fauxAssistantMessage(JSON.stringify({ allow, why: allow ? "It fits the question." : "It is not clear why." }));
      }
      if (last.role === "user" && text(last).startsWith('{"title"')) {
        summed.push(JSON.parse(text(last)));
        return failing ? fauxAssistantMessage("", { stopReason: "error", errorMessage: "invalid_api_key" }) : fauxAssistantMessage(`<think>hm</think># **Title ${summed.length}**\n\nSummary ${summed.length}\n of it.`);
      }
      const questions = messages.filter((message) => message.role === "user").map(text);
      // What goes with a question comes before it.
      const wish = last.role === "user" ? text(last).split("The user's question:\n\n").at(-1)! : "";
      if (wish.startsWith("DO ")) {
        const list = JSON.parse(wish.slice(3)) as Call[];
        return fauxAssistantMessage(
          [{ type: "text", text: "Let me do that." }, ...list.map(([name, args]) => fauxToolCall(name, args as never, { id: `call-${Date.now()}-${calls++}` }))],
          { stopReason: "toolUse" },
        );
      }
      if (failing || (last.role === "user" && text(last) === "FAIL")) return fauxAssistantMessage("", { stopReason: "error", errorMessage: "invalid_api_key" });
      if (last.role === "toolResult") return fauxAssistantMessage(`The tool said: ${text(last).slice(0, 300)}`);
      if (wish.startsWith("LONG")) return fauxAssistantMessage("word ".repeat(120) + "END");
      return fauxAssistantMessage(says ?? `Seen: ${questions.join(" | ")}`);
    }),
  );
  const models = createModels();
  models.setProvider(faux.provider);
  return { models, model: { provider: "faux", modelId: "faux-1" }, state: faux.state, checks, sent, summed, fail: (on: boolean) => void (failing = on) };
}
