import type { Provider } from "@earendil-works/pi-ai";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import { groqProvider } from "@earendil-works/pi-ai/providers/groq";
import { kimiCodingProvider } from "@earendil-works/pi-ai/providers/kimi-coding";
import { minimaxProvider } from "@earendil-works/pi-ai/providers/minimax";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { opencodeGoProvider } from "@earendil-works/pi-ai/providers/opencode-go";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { xaiProvider } from "@earendil-works/pi-ai/providers/xai";
import { signInWithGrok } from "./grok.ts";

export type SignInProvider = {
  id: string;
  /** What the user calls it. */
  name: string;
  make(): Provider;
  /** Always shown in Settings. The others are behind "Add a sign-in". */
  usual?: boolean;
  /** Only where the provider lets other apps offer it, and never as another app. Grok is the one exception: see `grok.ts`. Without it: an API key. */
  browser?: { button: string; done: string };
  /** Where the user gets a key. */
  keyPage: string;
  /** What the user should know before pasting a key. */
  note?: string;
  /** A free request that only works with a good key. */
  check: { address: string; headers(key: string): Record<string, string> };
  /** Its sign-in and the keys of its paid API are two accounts. Elsewhere, one key is for all that it does. */
  apart?: true;
  /** It has too many models for a menu. Only those that the user picked are offered, and at first those of `families`. */
  long?: true;
  /** The models worth choosing between. Of each `family`, only the newest `version` goes in the short list. */
  families: RegExp;
  /** What a first conversation gets: the middle one, not the most expensive. */
  first: RegExp;
  /** The small, fast one that helps along. Without it, the conversation's own model does that. */
  small?: RegExp;
};

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/**
 * Says who asks, where a monthly plan is open to other apps on that condition. Never the name of another app. OpenCode also wants to know
 * which conversation a request belongs to. The engine says it for conversations, and for a summary or a check this is one of its own.
 */
function openly(provider: Provider, address?: string): Provider {
  const models = provider.getModels().map((model) => ({ ...model, headers: { ...model.headers, "User-Agent": "wanderful/0" }, ...(address && { baseUrl: address }) }));
  const own = crypto.randomUUID();
  return {
    ...provider,
    getModels: () => models,
    stream: (model, context, options) => provider.stream(model, context, { ...options, sessionId: options?.sessionId ?? own } as typeof options),
    streamSimple: (model, context, options) => provider.streamSimple(model, context, { ...options, sessionId: options?.sessionId ?? own }),
  };
}

function grok(): Provider {
  const provider = openly(xaiProvider());
  return { ...provider, auth: { ...provider.auth, oauth: { ...provider.auth.oauth!, login: signInWithGrok } } };
}

/** Everyone the user can sign in with, apart from local servers. A new one is one entry here. */
export const PROVIDERS: SignInProvider[] = [
  {
    id: "openai", name: "OpenAI", make: openaiProvider, usual: true, apart: true,
    browser: { button: "Sign in with ChatGPT", done: "Signed in with ChatGPT" },
    keyPage: "https://platform.openai.com/api-keys",
    check: { address: "https://api.openai.com/v1/models", headers: bearer },
    families: /^gpt-(?<version>\d+(?:\.\d+)?)-(?<family>luna|sol|astra)$/, first: /-sol$/, small: /-luna$/,
  },
  {
    // Anthropic does not let other apps offer the sign-in of Claude subscriptions.
    id: "anthropic", name: "Claude", make: anthropicProvider, usual: true,
    keyPage: "https://platform.claude.com/settings/keys",
    check: { address: "https://api.anthropic.com/v1/models?limit=1", headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }) },
    families: /^claude-(?<family>haiku|sonnet|opus|fable)-(?<version>\d+(?:-\d{1,2})?)$/, first: /-sonnet-/, small: /-haiku-/,
  },
  {
    // OpenRouter's sign-in is made for any app: it needs no registration, and gives us a key that the user can take back.
    id: "openrouter", name: "OpenRouter", make: openrouterProvider, long: true,
    browser: { button: "Sign in with OpenRouter", done: "Signed in with OpenRouter" },
    keyPage: "https://openrouter.ai/settings/keys",
    note: "One account for the models of many companies.",
    check: { address: "https://openrouter.ai/api/v1/key", headers: bearer },
    // It has hundreds. These names always stand for the newest of their family, so they do not grow old with this app.
    families: /^~(?<family>anthropic\/claude-(?:opus|sonnet|haiku)|openai\/gpt-(?:astra|sol|luna)|google\/gemini-(?:carbon|neon)|x-ai\/grok|deepseek\/deepseek-pro)-latest$/,
    first: /claude-sonnet/, small: /gpt-luna/,
  },
  {
    id: "groq", name: "Groq", make: groqProvider,
    keyPage: "https://console.groq.com/keys",
    check: { address: "https://api.groq.com/openai/v1/models", headers: bearer },
    families: /^(?<family>openai\/gpt-oss-(?:20|120)b|qwen\/qwen(?<version>\d+(?:\.\d+)?)-\w+)$/, first: /-120b$/, small: /-20b$/,
  },
  {
    id: "google", name: "Google Gemini", make: googleProvider,
    keyPage: "https://aistudio.google.com/apikey",
    note: "Google may use what you send with a free key to improve its products. Use a key with billing for private work.",
    check: { address: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", headers: (key) => ({ "x-goog-api-key": key }) },
    families: /^gemini-(?:(?<version>\d+(?:\.\d+)?)-)?(?<family>carbon|neon|helium|flash-lite)$/, first: /-neon$/, small: /-flash-lite$/,
  },
  {
    id: "xai", name: "xAI (Grok)", make: grok,
    browser: { button: "Sign in with Grok or X", done: "Signed in with Grok or X" },
    keyPage: "https://console.x.ai",
    note: "The sign-in uses your SuperGrok or X Premium plan. It is an experiment: xAI has not approved Wanderful, may refuse some plans, and this can use up the plan's weekly limit faster.",
    check: { address: "https://api.x.ai/v1/api-key", headers: bearer },
    families: /^(?<family>grok)-(?<version>\d+(?:\.\d+)?)$/, first: /^grok-/,
  },
  // Monthly plans, with the key that the plan gives for other apps. Read on 2026-12-24: opencode.ai/docs/go, kimi.com/code/docs/en and
  // platform.minimax.io/docs/m-plan. Not here, because their rules forbid it or they only know their own apps: the plans of Claude,
  // Copilot, Google AI Ultra, Meta and Z.ai.
  {
    id: "opencode-go", name: "OpenCode Go", make: () => openly(opencodeGoProvider()),
    keyPage: "https://opencode.ai/console",
    note: "A monthly plan with open models of many companies. It is made for agents that work on code.",
    check: { address: "https://opencode.ai/inference/go/v1/usage", headers: bearer },
    families: /^(?<family>kimi-k3\.1-pro|glm-5\.4|glm-5\.3-flash|qwen4-max|minimax-m4|mimo-v2\.6-pro)$/, first: /^kimi-/, small: /-flash$/,
  },
  {
    id: "kimi-coding", name: "Kimi Code", make: () => openly(kimiCodingProvider(), "https://api.kimi.ai/coding/v1"),
    keyPage: "https://www.kimi.ai/code/console",
    note: "A monthly plan, for your own use while you are there. With a plan from outside China.",
    check: { address: "https://api.kimi.ai/coding/v1/models", headers: bearer },
    families: /^(?<family>k)(?<version>\d+(?:\.\d+)?)(?:-pro)?$/, first: /^k/,
  },
  {
    id: "minimax", name: "MiniMax", make: () => openly(minimaxProvider()),
    keyPage: "https://platform.minimax.io/console/plan",
    note: "With the key of a monthly plan, or one that is paid by use.",
    check: { address: "https://api.minimax.io/v1/models", headers: bearer },
    families: /^(?<family>MiniMax-M\d+|MiniMax-M[\d.]+-Flash)$/, first: /^MiniMax-M4$/, small: /-Flash$/,
  },
];
export const providerOf = (id: string) => PROVIDERS.find((one) => one.id === id);
/** Where its key may go. */
export const hostFor = ({ check }: SignInProvider) => new URL(check.address).host;

/**
 * Asks the provider whether it knows a key. "unknown" when it did not say, for example without a network: that is no reason to
 * refuse the key. A key that may do only some things can be refused the list with 403 and still be good.
 */
export async function checkKey({ check }: SignInProvider, key: string, ask: typeof fetch): Promise<"good" | "wrong" | "unknown"> {
  try {
    // Never follows to another address, because the key would go along.
    const answer = await ask(check.address, { headers: check.headers(key), redirect: "error", signal: AbortSignal.timeout(8000) });
    if (answer.ok) return "good";
    if (answer.status === 401) return "wrong";
    // Google and xAI say it with 400.
    return answer.status === 400 && /api[ _]key/i.test(await answer.text()) ? "wrong" : "unknown";
  } catch {
    return "unknown";
  }
}
