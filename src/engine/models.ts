import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { createModels, createProvider, type Models, type MutableModels } from "@earendil-works/pi-ai/models";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import type { Credential, CredentialStore } from "@earendil-works/pi-ai";
import type { ModelInfo, ModelsState } from "../shared.ts";

export type { Models };

type Settings = { setting<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void> };
type LocalModel = { id: string; context: number };
type Local = { address: string; models: LocalModel[] };

/** Sign-ins in one file only this user can read. Every write waits for the one before it. */
export class Credentials implements CredentialStore {
  private line: Promise<unknown> = Promise.resolve();
  constructor(private file: string) {}

  private load(): Record<string, Credential> {
    return existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : {};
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
  private pending?: { url: string; cancel: AbortController };
  private failed?: string;

  private constructor(dir: string, private settings: Settings) {
    this.credentials = new Credentials(join(dir, "auth.json"));
    this.models = createModels({
      credentials: this.credentials,
      // Wanderful uses only its own sign-ins, never keys that happen to be in the environment or in other apps' files.
      authContext: { env: async () => undefined, fileExists: async () => false },
    });
    this.models.setProvider(openaiProvider());
    this.models.setProvider(anthropicProvider());
  }

  static async open(dir: string, settings: Settings): Promise<ModelAccess> {
    registerBunOAuthFlows(); // the sign-in code has to be named here to end up in the single executable
    const access = new ModelAccess(dir, settings);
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
    const models: ModelInfo[] = (await this.models.getAvailable()).map((model) => ({
      provider: model.provider,
      modelId: model.id,
      name: model.name,
    }));
    return {
      models,
      signIn: {
        openai: has.openai ? (has.openai === "oauth" ? "plan" : "key") : undefined,
        anthropic: has.anthropic ? "key" : undefined,
        local: this.local && { address: this.local.address, error: this.local.error },
        pending: this.pending && { url: this.pending.url },
        failed: this.failed,
      },
    };
  }

  async setKey(provider: "openai" | "anthropic", key: string): Promise<void> {
    if (!key.trim()) throw new Error("Paste a key first.");
    await this.credentials.modify(provider, async () => ({ type: "api_key", key: key.trim() }));
  }

  async signOut(provider: "openai" | "anthropic" | "local"): Promise<void> {
    if (provider !== "local") return this.credentials.delete(provider);
    this.local = undefined;
    this.models.deleteProvider("local");
    await this.settings.set("local", undefined);
  }

  /** Starts OpenAI's own sign-in for locally run apps. Resolves with the page to open; the rest happens there. */
  async signInWithChatGPT(): Promise<string> {
    this.pending?.cancel.abort();
    this.failed = undefined;
    let device = await this.settings.setting<string>("device");
    if (!device) await this.settings.set("device", (device = crypto.randomUUID()));
    const cancel = new AbortController();
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(15 * 60_000)]);
    return new Promise((opened, refused) => {
      this.models
        .login(
          "openai",
          "oauth",
          {
            signal,
            notify: (event) => {
              if (event.type !== "auth_url") return;
              this.pending = { url: event.url, cancel };
              opened(event.url);
            },
            // Sign in through the browser. A code to paste is never asked for: the browser comes back to us by itself.
            prompt: (prompt) =>
              prompt.type === "select" ? Promise.resolve(prompt.default ?? prompt.options[0]!.id) : new Promise(() => {}),
          },
          { getDeviceId: () => device, agentName: "Wanderful" },
        )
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
    this.models.setProvider(
      createProvider({
        id: "local",
        name: "Local",
        baseUrl: local.address,
        auth: { apiKey: { name: "Local server", resolve: async () => ({ auth: { apiKey: "local" }, source: "local" }) } },
        api: openAICompletionsApi(),
        models: local.models.map((model) => ({
          id: model.id,
          name: model.id,
          api: "openai-completions",
          provider: "local",
          baseUrl: local.address,
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: model.context,
          maxTokens: Math.min(8192, Math.floor(model.context / 4)),
        })),
      }),
    );
  }
}
