import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lazyStream } from "@earendil-works/pi-ai/api/lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { clampThinkingLevel, createModels, createProvider, getSupportedThinkingLevels, type Models, type MutableModels } from "@earendil-works/pi-ai/models";
import type { Credential, CredentialStore, ProviderStreams } from "@earendil-works/pi-ai";
import { UserError } from "../errors.ts";
import { checkKey, hostFor, PROVIDERS, providerOf } from "./providers.ts";
import { SUMMARY_WORDS } from "./summary-words.ts";
import { isServed, providerFor, type Served, smallFor, type Turn } from "../services/model-servers.ts";
import type { Helpers, ModelInfo, ModelRef, ModelsState, Thinking } from "../shared.ts";

export type { Models };

type Settings = { setting<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void> };
type LocalModel = { id: string; context: number };
/** Waits until a model of a plugin may be asked, and starts it for that if it has to. */
type Take = (one: Served, signal?: AbortSignal) => Promise<Turn>;
type Local = { address: string; models: LocalModel[] };

const versionOf = (text: string) => text.split(/[.-]/).reduce((sum, part, at) => sum + Number(part) / 1000 ** at, 0);

/** The ids for the short list. A provider without known families shows everything. */
export function shortList(models: { provider: string; modelId: string }[]): Set<string> {
  const best = new Map<string, { id: string; version: number }>();
  const known = new Set<string>();
  for (const { provider, modelId } of models) {
    const { family, version = "0" } = providerOf(provider)?.families.exec(modelId)?.groups ?? {};
    if (!family) continue;
    known.add(provider);
    const key = `${provider}/${family}`;
    if (versionOf(version) > (best.get(key)?.version ?? -1)) best.set(key, { id: `${provider}/${modelId}`, version: versionOf(version) });
  }
  const others = models.filter((model) => !known.has(model.provider)).map((model) => `${model.provider}/${model.modelId}`);
  return new Set([...[...best.values()].map((item) => item.id), ...others]);
}

/** The small, fast model of a provider, where we know which one that is. */
export function smallOf(models: Pick<Models, "getModels">, provider: string) {
  const small = providerOf(provider)?.small;
  if (!small) return undefined;
  const known = models.getModels(provider);
  const short = shortList(known.map((item) => ({ provider: item.provider, modelId: item.id })));
  return known.find((item) => short.has(`${item.provider}/${item.id}`) && small.test(item.id));
}

const isHere = (provider: string) => provider === "local" || isServed(provider);
/** The name of the group in the lists of models. */
const ON_THIS = process.platform === "darwin" ? "On this Mac" : "On this computer";

/** How long a model thinks when it helps along. By itself only a little, and a local one not at all, because the user waits for it. */
export const helperLevel = (model: NonNullable<ReturnType<Models["getModel"]>>, wanted?: Thinking) => clampThinkingLevel(model, wanted ?? (isHere(model.provider) ? "off" : "low"));
/** The same for a call to the model, where not thinking is to say nothing. */
export function helperReasoning(...given: Parameters<typeof helperLevel>) {
  const level = helperLevel(...given);
  return level === "off" ? undefined : level;
}

/** What to start with when nothing was chosen yet: the middle one, not the most expensive. */
function firstChoice(models: ModelInfo[]): ModelInfo | undefined {
  const main = models.filter((model) => model.main);
  return main.find((model) => providerOf(model.provider)?.first.test(model.modelId)) ?? main[0];
}

/** The name of a key that is only for sound, at one host. */
const forSound = (host: string) => `service:${host}`;
/** 200000 as "200k". */
const inShort = (size: number) => (size >= 1e6 ? `${+(size / 1e6).toFixed(1)}M` : `${Math.round(size / 1000)}k`);
const saysOf = ({ contextWindow, cost }: { contextWindow: number; cost: { input: number; output: number } }) => `${inShort(contextWindow)} tokens · ${cost.input || cost.output ? `$${cost.input} in, $${cost.output} out a million` : "free"}`;

/** Sign-ins in one file only this user can read. Every write waits for the one before it. */
export class Credentials implements CredentialStore {
  private line: Promise<unknown> = Promise.resolve();
  constructor(private file: string) {}

  private load(): Record<string, Credential> {
    const all: Record<string, Credential> = existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : {};
    // A key that was once given for sound is the key of the whole account.
    for (const one of PROVIDERS) if (!one.apart && !all[one.id] && all[forSound(hostFor(one))]) all[one.id] = all[forSound(hostFor(one))]!;
    return all;
  }
  private save(all: Record<string, Credential>) {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(all), { mode: 0o600 });
    chmodSync(`${this.file}.tmp`, 0o600);
    renameSync(`${this.file}.tmp`, this.file);
  }
  private inLine<T>(work: () => Promise<T>): Promise<T> {
    const result = this.line.then(work);
    this.line = result.catch(() => {});
    return result;
  }

  async read(id: string) {
    return this.load()[id];
  }
  async list() {
    return Object.entries(this.load()).map(([providerId, { type }]) => ({ providerId, type }));
  }
  modify(id: string, change: (current: Credential | undefined) => Promise<Credential | undefined>) {
    return this.inLine(async () => {
      const next = await change(this.load()[id]);
      if (next !== undefined) this.save({ ...this.load(), [id]: next });
      return next ?? this.load()[id];
    });
  }
  delete(id: string) {
    return this.inLine(async () => {
      const all = this.load();
      delete all[id];
      // Else the key for sound would bring the account back.
      const known = providerOf(id);
      if (known && !known.apart) delete all[forSound(hostFor(known))];
      this.save(all);
    });
  }
}

/** Only the addresses of this computer and the local network. A mistyped address should not send a project elsewhere. */
export function localAddress(input: string): string {
  let url: URL;
  try {
    url = new URL(input.includes("://") ? input : `http://${input}`);
  } catch {
    throw new Error("This is not an address. Try http://127.0.0.1:8899/v1");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("The address must start with http:// or https://");
  const host = url.hostname;
  const near =
    host === "localhost" || host === "[::1]" || host.endsWith(".local") || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$/.test(host);
  if (!near) throw new Error("Local models must be on this computer or your own network.");
  return url.href.replace(/\/+$/, "");
}

/** Sign-ins and the models they give. */
export class ModelAccess {
  readonly models: MutableModels;
  private credentials: Credentials;
  private local?: Local & { error?: string };
  private pending?: { provider: string; url: string; code?: string; /** Takes the address that the browser ended at. */ paste?: (address: string) => void; cancel: AbortController };
  /** Whose key was saved without an answer on whether it is right. */
  private unchecked = new Set<string>();
  private failed?: string;

  private constructor(dir: string, private settings: Settings, private ask: typeof fetch) {
    this.credentials = new Credentials(join(dir, "auth.json"));
    this.models = createModels({
      credentials: this.credentials,
      // Wanderful uses only its own sign-ins, never keys that happen to be in the environment or in other apps' files.
      authContext: { env: async () => undefined, fileExists: async () => false },
    });
    for (const one of PROVIDERS) this.models.setProvider(one.make());
  }

  /** `ask`: how a key is checked, so that tests need no network. */
  static async open(dir: string, settings: Settings, ask: typeof fetch = fetch): Promise<ModelAccess> {
    registerBunOAuthFlows(); // the sign-in code has to be named here to end up in the single executable
    const access = new ModelAccess(dir, settings, ask);
    const local = await settings.setting<Local>("local");
    if (local) {
      access.useLocal(local);
      void access.connectLocal(local.address).catch((error) => {
        if (access.local) access.local.error = error.message;
      });
    }
    return access;
  }

  async state(): Promise<ModelsState> {
    const has = Object.fromEntries((await this.credentials.list()).map((item) => [item.providerId, item.type]));
    const every = await this.models.getAvailable();
    const isSmall = ({ provider }: { provider: string }) => isServed(provider) && provider.endsWith(smallFor(""));
    const available = every.filter((model) => !isSmall(model));
    const short = shortList(available.map((model) => ({ provider: model.provider, modelId: model.id })));
    const chosen = (await this.settings.setting<Record<string, string[]>>("picked")) ?? {};
    const picked = Object.fromEntries(PROVIDERS.filter(({ id, long }) => long && has[id]).map(({ id }) => [id, chosen[id] ?? available.filter((model) => model.provider === id && short.has(`${id}/${model.id}`)).map((model) => model.id)]));
    const infoOf = (model: (typeof every)[number]): ModelInfo => ({
      provider: model.provider,
      from: providerOf(model.provider)?.name ?? (model.provider === "local" ? "Local" : isServed(model.provider) ? ON_THIS : model.provider),
      modelId: model.id,
      name: model.name,
      levels: getSupportedThinkingLevels(model),
      helps: helperLevel(model),
      main: picked[model.provider]?.includes(model.id) ?? (short.has(`${model.provider}/${model.id}`) || isSmall(model)),
      served: isServed(model.provider) || undefined,
      ...(picked[model.provider] && { says: saysOf(model), ...(!picked[model.provider]!.includes(model.id) && { unpicked: true as const }) }),
    });
    const models = available.map(infoOf);
    // Only while it can be used: after signing out it is as if nothing was chosen.
    const kept = async (key: string) => {
      const one = await this.settings.setting<ModelRef>(key);
      return one && models.some((model) => model.provider === one.provider && model.modelId === one.modelId) ? one : undefined;
    };
    const [start, last] = [await kept("start"), await kept("model")];
    const first = firstChoice(models);
    const helpers = await this.settings.setting<Helpers>("summaries");
    return {
      models,
      helpers: { on: helpers?.on === true, ...this.searching(helpers), words: helpers?.words, all: helpers?.all, judge: helpers?.judge },
      words: SUMMARY_WORDS,
      small: Object.fromEntries([...new Set(models.map((model) => model.provider))].flatMap((provider) => { const small = smallOf(this.models, provider); return small ? [[provider, small.id]] : []; })),
      here: every.filter(isSmall).map(infoOf),
      picked,
      start,
      suggested: start ?? last ?? (first && { provider: first.provider, modelId: first.modelId }),
      signIn: {
        providers: PROVIDERS.map(({ id, name, usual, browser, keyPage, note }) => ({
          id, name, usual, browser, keyPage, note, in: has[id] && (has[id] === "oauth" ? "browser" : "key"), unchecked: this.unchecked.has(id) || undefined,
        })),
        local: this.local && { address: this.local.address, error: this.local.error },
        pending: this.pending && { provider: this.pending.provider, url: this.pending.url, code: this.pending.code, paste: !!this.pending.paste || undefined },
        failed: this.failed,
      },
    };
  }

  /** What new conversations get from now on. Nothing: the model of the one before. */
  setStart = (model?: ModelRef): Promise<unknown> => this.settings.set("start", model);

  /** A model that is gone counts as none: every other one is OpenAI's too. Without one, there is nothing whose thinking could be chosen. */
  private searching = ({ search, levels }: Partial<Helpers> = {}): Pick<Helpers, "search" | "levels"> =>
    search && this.models.getModel("openai", search) ? { search, ...(levels?.search && { levels: { search: levels.search } }) } : {};

  /** Which models help along, and whether collapsed conversations get a summary. Kept where only the summaries were at first. */
  async setHelpers({ on, words, all, judge, ...wanted }: Helpers): Promise<void> {
    const before = await this.settings.setting<Helpers>("summaries");
    // One that is gone stays, so that no other takes its place without a word. A new one has to be there.
    const one = (wanted?: ModelRef, old?: ModelRef): ModelRef | undefined => {
      if (!wanted) return undefined;
      const { provider, modelId, thinking } = wanted;
      if (!this.models.getModel(provider, modelId) && !(old?.provider === provider && old.modelId === modelId)) throw new UserError("This model is not available.");
      return { provider, modelId, ...(thinking && { thinking }) };
    };
    // An older version had a choice for each provider in `models`, and cannot do without it.
    await this.settings.set("summaries", { on, models: {}, ...this.searching(wanted), words: words?.trim() && words.trim() !== SUMMARY_WORDS ? words.trim().slice(0, 6000) : undefined, all: one(all, before?.all), judge: one(judge, before?.judge) });
  }

  /** Which models of a long list are offered. */
  async setPicked(provider: string, ids: string[]): Promise<void> {
    if (!providerOf(provider)?.long) throw new UserError("This provider has no list to pick from.");
    const old = (await this.settings.setting<Record<string, string[]>>("picked")) ?? {};
    const kept = [...new Set(ids)].filter((id) => this.models.getModel(provider, id) || old[provider]?.includes(id));
    await this.settings.set("picked", { ...old, [provider]: kept.slice(0, 200) });
  }

  /** Keeps a key, unless its provider says that it is wrong. */
  async setKey(id: string, input: string): Promise<void> {
    const provider = providerOf(id);
    if (!provider) throw new Error("Unknown sign-in.");
    const key = input.trim();
    if (!key) throw new Error("Paste a key first.");
    if (!/^[\x21-\x7e]+$/.test(key)) throw new Error("This does not look like a key. Copy it again.");
    const answer = await checkKey(provider, key, this.ask);
    if (answer === "wrong") throw new Error(`${provider.name} does not accept this key. Check that you copied all of it.`);
    await this.credentials.modify(id, async () => ({ type: "api_key", key }));
    if (!provider.apart) await this.credentials.delete(forSound(hostFor(provider)));
    if (answer === "good") this.unchecked.delete(id);
    else this.unchecked.add(id);
    this.failed = undefined;
  }

  /** What a server that the user connected needs, such as keys. Each of them gets only its own. */
  async connectionKeys(id: string): Promise<Record<string, string> | undefined> {
    const one = await this.credentials.read(`connection:${id}`);
    return one?.type === "api_key" && one.key ? (JSON.parse(one.key) as Record<string, string>) : undefined;
  }
  async setConnectionKeys(id: string, keys: Record<string, string> | undefined): Promise<void> {
    if (!keys) return this.credentials.delete(`connection:${id}`);
    await this.credentials.modify(`connection:${id}`, async () => ({ type: "api_key", key: JSON.stringify(keys) }));
  }

  /** The key for a service at one host, such as one that turns sound into text. The key of an account counts too, but only at the host that it is for. */
  async serviceKey(host: string): Promise<string | undefined> {
    const known = PROVIDERS.find((one) => hostFor(one) === host);
    // Also one that came by a sign-in in the browser.
    if (known && !known.apart) return (await this.models.getAuth(known.id))?.auth.apiKey;
    const one = (await this.credentials.read(forSound(host))) ?? (known && (await this.credentials.read(known.id)));
    return one?.type === "api_key" ? one.key : undefined;
  }
  /** Without a key, the one that is kept only for sound is forgotten. That of an account stays until the user signs out. */
  async setServiceKey(host: string, input: string | undefined): Promise<void> {
    const key = input?.trim();
    const known = PROVIDERS.find((one) => hostFor(one) === host && !one.apart);
    if (known) return key ? this.setKey(known.id, key) : undefined;
    if (!key) return this.credentials.delete(forSound(host));
    if (!/^[\x21-\x7e]+$/.test(key)) throw new Error("This does not look like a key. Copy it again.");
    await this.credentials.modify(forSound(host), async () => ({ type: "api_key", key }));
  }

  /** The address that the browser ended at, for a sign-in that is waiting for it. */
  pasteSignIn(provider: string, address: string): void {
    if (this.pending?.provider !== provider || !this.pending.paste) throw new Error("This sign-in is not waiting any more. Start it again.");
    this.pending.paste(address.trim());
  }

  async signOut(provider: string): Promise<void> {
    if (provider !== "local") {
      this.unchecked.delete(provider);
      return this.credentials.delete(provider);
    }
    this.local = undefined;
    this.models.deleteProvider("local");
    await this.settings.set("local", undefined);
  }

  /** Starts the provider's own sign-in for locally run apps. Resolves with the page to open; the rest happens there. */
  async signInByBrowser(provider: string): Promise<string> {
    if (!providerOf(provider)?.browser) throw new Error("This sign-in needs an API key.");
    this.pending?.cancel.abort();
    this.failed = undefined;
    let device = await this.settings.setting<string>("device");
    if (!device) await this.settings.set("device", (device = crypto.randomUUID()));
    // The browser comes back to its own computer. When that is another one than ours, it finds nobody there.
    let paste: ((address: string) => void) | undefined;
    const cancel = new AbortController();
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(15 * 60_000)]);
    return new Promise((opened, refused) => {
      this.models
        .login(
          provider,
          "oauth",
          {
            signal,
            notify: (event) => {
              if (event.type !== "auth_url" && event.type !== "device_code") return;
              // Some show a code here that the user compares or types there.
              const { url, code } = event.type === "auth_url" ? { url: event.url } : { url: event.verificationUri, code: event.userCode };
              if (new URL(url).protocol !== "https:") throw new Error("The sign-in page is not safe to open.");
              this.pending = { provider, url, code, paste, cancel };
              opened(url);
            },
            // Sign in through the browser, which comes back to us by itself. Only on a server it cannot, and the user pastes where it ended.
            prompt: (prompt) =>
              prompt.type === "select" ? Promise.resolve(prompt.default ?? prompt.options[0]!.id) : new Promise((done, stop) => {
                  // Until this ends, the library keeps the port that the next sign-in needs.
                  const end = () => stop(new Error("Stopped."));
                  signal.addEventListener("abort", end, { once: true });
                  prompt.signal?.addEventListener("abort", end, { once: true });
                  if (prompt.type !== "manual_code" || !process.env.WANDERFUL_LISTEN) return;
                  paste = done;
                  if (this.pending?.cancel === cancel) this.pending.paste = done;
                }),
          },
          { getDeviceId: () => device, agentName: "Wanderful" },
        )
        .then(() => this.unchecked.delete(provider))
        .catch((error) => {
          if (!cancel.signal.aborted) this.failed = error instanceof Error ? error.message : String(error);
          refused(error);
        })
        .finally(() => {
          if (this.pending?.cancel === cancel) this.pending = undefined;
        });
    });
  }

  /** Connects to an OpenAI-compatible server and remembers its models. */
  async connectLocal(input: string): Promise<void> {
    const address = localAddress(input);
    const response = await fetch(`${address}/models`, { signal: AbortSignal.timeout(5000), redirect: "error" }).catch(() => undefined);
    if (!response?.ok) throw new Error(`No model server answered at ${address}`);
    const body = (await response.json().catch(() => undefined)) as { data?: Record<string, unknown>[] } | undefined;
    const models = (body?.data ?? []).flatMap((model) => {
      if (typeof model.id !== "string") return [];
      const meta = (model.meta ?? {}) as Record<string, unknown>;
      const context = [model.context_length, model.max_model_len, meta.n_ctx, meta.n_ctx_train].find((size) => typeof size === "number");
      return [{ id: model.id, context: (context as number | undefined) ?? 32_768 }];
    });
    if (!models.length) throw new Error(`The server at ${address} lists no models.`);
    this.useLocal({ address, models });
    await this.settings.set("local", { address, models });
  }

  private useLocal(local: Local): void {
    this.local = { ...local };
    // A model that cannot think has nothing about it in its template, and ignores it.
    this.models.setProvider(localProvider("local", "Local", local.models.map((one) => ({ ...one, name: one.id, address: local.address, thinks: true, most: 8192 }))));
  }

  /** The models of plugins, in place of those from before. They are asked like the ones above, once `take` says that they are there. */
  useServed(all: Served[], take: Take): void {
    for (const { id } of this.models.getProviders()) if (isServed(id)) this.models.deleteProvider(id);
    for (const plugin of new Set(all.map(({ plugin }) => plugin))) {
      for (const [provider, small] of [[providerFor(plugin), false], [smallFor(providerFor(plugin)), true]] as const) {
        const mine = all.filter((one) => one.plugin === plugin && !!one.small === small);
        if (mine.length) this.models.setProvider(localProvider(provider, plugin, mine.map((one) => ({ ...one, most: 32_768 })), onceThere(mine, take)));
      }
    }
  }
}

/** `most`: how much one answer can be, thinking included. */
type Here = LocalModel & { name: string; address: string; thinks: boolean; most: number };
const localProvider = (provider: string, name: string, models: Here[], api: ProviderStreams = openAICompletionsApi()) => createProvider({
  id: provider,
  name,
  auth: { apiKey: { name: "Local server", resolve: async () => ({ auth: { apiKey: "local" }, source: "local" }) } },
  api,
  models: models.map(({ id, name, address, context, thinks, most }) => ({
    id,
    name,
    api: "openai-completions",
    provider,
    baseUrl: address,
    // Only on or off, said through the chat template.
    reasoning: thinks,
    thinkingLevelMap: { minimal: null, low: null, high: null },
    compat: { thinkingFormat: "qwen-chat-template" },
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: context,
    maxTokens: Math.min(most, Math.floor(context / 4)),
  })),
});
/** Some servers send an empty piece at once, and only then load the model. */
const saysSomething = (event: unknown) => {
  const { choices } = event as { choices?: { delta?: Record<string, unknown> }[] };
  return !!choices?.some(({ delta }) => Object.entries(delta ?? {}).some(([name, value]) => name !== "role" && (typeof value === "string" || Array.isArray(value)) && value.length > 0));
};
/** Here, because everything that asks a model comes by: answers, their long history that is made shorter, and what helps along. */
function onceThere(all: Served[], take: Take): ProviderStreams {
  const api = openAICompletionsApi();
  const via = (ask: "stream" | "streamSimple"): ProviderStreams["streamSimple"] => (model, context, options) => lazyStream(model, async () => {
    const turn = await take(all.find(({ id }) => id === model.id)!, options?.signal);
    const answer = api[ask](model, context, { ...options, onProviderStreamEvent: (event, of) => {
      if (saysSomething(event)) turn.began();
      return options?.onProviderStreamEvent?.(event, of);
    } });
    void answer.result().finally(turn.ended);
    return answer;
  }, undefined, options?.signal);
  return { stream: via("stream"), streamSimple: via("streamSimple") };
}
