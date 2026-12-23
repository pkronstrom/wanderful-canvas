import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCommands } from "./commands.ts";
import { Icon } from "./parts.tsx";
import type { ConversationInfo, Mode, ModelInfo, ModelRef, ModelsState, Helpers, Thinking } from "../shared.ts";

const PROVIDERS: Record<string, string> = { openai: "OpenAI", anthropic: "Claude", local: "Local" };
const LEVELS: Record<Thinking, string> = { off: "No thinking", minimal: "Thinking: minimal", low: "Thinking: low", medium: "Thinking: medium", high: "Thinking: high", xhigh: "Thinking: extra high", max: "Thinking: max" };
const keyOf = (model: { provider: string; modelId: string }) => `${model.provider}/${model.modelId}`;

/** Which model does each small job. They are chosen by themselves, and shown so that the user knows. */
export function HelperModels({ state, pick, close }: { state: ModelsState; pick(helpers: Helpers): void; close(): void }) {
  const { helpers } = state;
  const { on, models, check = {}, search } = helpers;
  const providers = [...new Set(state.models.map((model) => model.provider))];
  const one = (job: string, provider: string, chosen: string | undefined, set: (id: string | undefined) => void) => {
    const own = state.models.filter((model) => model.provider === provider);
    return (
      <label key={provider}><span>{PROVIDERS[provider] ?? provider}</span>
        <select aria-label={`${job}, ${PROVIDERS[provider] ?? provider}`} value={own.some((model) => model.modelId === chosen) ? chosen : ""} onChange={(event) => set(event.target.value || undefined)}>
          <option value="">{state.small[provider] ? `${state.small[provider]} (usual)` : "The conversation’s own"}</option>
          {own.map((model) => <option key={model.modelId} value={model.modelId}>{model.name}</option>)}
        </select>
      </label>
    );
  };
  const by = (job: string, all: Record<string, string>, set: (all: Record<string, string>) => void) => providers.map((provider) =>
    one(job, provider, all[provider], (id) => { const { [provider]: _, ...others } = all; set(id ? { ...others, [provider]: id } : others); }));
  return (
    <Sheet title="Helper models" close={close}>
      <p>Small, fast models do these jobs. Which one depends on the provider that a conversation uses.</p>
      <section><b>Judging commands in Auto</b>{by("Judging commands", check, (check) => pick({ ...helpers, check }))}</section>
      <section><b>Searching the web</b>{providers.includes("openai") ? one("Searching the web", "openai", search, (search) => pick({ ...helpers, search })) : <small>Needs the sign-in for OpenAI.</small>}</section>
      <section><label><input type="checkbox" name="summaries" checked={on} onChange={() => pick({ ...helpers, on: !on })} /><b>Summing up collapsed conversations</b></label>{on && by("Summing up", models, (models) => pick({ ...helpers, models }))}</section>
    </Sheet>
  );
}

/** A window over the canvas. */
export function Sheet({ title, close, children }: { title: string; close(): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => box.current?.focus(), []);
  return (
    <div className="cover" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="sheet ps" ref={box} tabIndex={-1} role="dialog" aria-label={title} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
        <header><h2>{title}</h2><button className="ib" onClick={close} aria-label="Close" title="Close"><Icon name="close" /></button></header>
        {children}
      </div>
    </div>
  );
}

/** The newest model of each family, the rest on request, and how long it thinks. */
export function ModelPicker({ name, model, models, pick }: { name: string; model?: ModelRef; models: ModelInfo[]; pick(model: ModelRef): void }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLSelectElement>(null);
  const shown = models.filter((item) => all || item.main || (model && keyOf(item) === keyOf(model)));
  const current = model && models.find((item) => keyOf(item) === keyOf(model));
  const more = models.some((item) => !item.main);
  return (
    <>
      <select ref={list} aria-label={`Model for ${name}`} title={`Model for “${name}”`} value={current ? keyOf(current) : ""}
        onChange={(event) => {
          if (event.target.value === "more") {
            setAll(!all);
            // Opens the list again, now with the others. Browsers that refuse leave it to the next click.
            setTimeout(() => { try { list.current?.showPicker(); } catch {} });
            return;
          }
          const next = models.find((item) => keyOf(item) === event.target.value)!;
          // A model that cannot think says nothing about what is wanted from the next one.
          pick({ provider: next.provider, modelId: next.modelId, thinking: current && current.levels.length > 1 ? model?.thinking : undefined });
        }}>
        <option value="" disabled>Pick a model</option>
        {[...new Set(shown.map((item) => item.provider))].map((provider) => (
          <optgroup key={provider} label={PROVIDERS[provider] ?? provider}>
            {shown.filter((item) => item.provider === provider).map((item) => <option key={item.modelId} value={keyOf(item)}>{item.name}</option>)}
          </optgroup>
        ))}
        {more && <option value="more">{all ? "Fewer models" : "More models…"}</option>}
      </select>
      {current && current.levels.length > 1 && (
        <select aria-label={`Thinking level for ${name}`} title="More thinking is slower and uses more of your plan" value={model!.thinking ?? "medium"} onChange={(event) => pick({ ...model!, thinking: event.target.value as Thinking })}>
          {current.levels.map((level) => <option key={level} value={level}>{level !== "off" && current.levels.length === 2 && current.levels[0] === "off" ? "Thinking" : LEVELS[level]}</option>)}
        </select>
      )}
    </>
  );
}

/** The model, thinking and permissions of one conversation, in its box. Closes with a press anywhere else. */
export function NodeSettings({ name, conversation, close }: { name: string; conversation: ConversationInfo; close(): void }) {
  const act = useCommands();
  const { models } = useContext(ModelsContext);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const leave = (event: Event) => { if (!row.current?.closest(".node")?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", leave, true);
    return () => document.removeEventListener("pointerdown", leave, true);
  }, [close]);
  return (
    <div className="fm" ref={row} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      {models.length > 0 && <ModelPicker name={name} model={conversation.model} models={models} pick={(model) => act.setModel(conversation.id, model)} />}
      <ModePicker name={name} mode={conversation.mode} pick={(mode) => act.setMode(conversation.id, mode)} />
    </div>
  );
}

/** The models there are, and which one a new conversation gets by itself. `from`: the answer it branches from. */
export const ModelsContext = createContext<{ models: ModelInfo[]; usual(from?: string): ModelRef | undefined }>({ models: [], usual: () => undefined });
/** The model for a conversation that is not there yet. `picked` is only there when the user chose one. */
export function useFirstModel(from?: string) {
  const { models, usual } = useContext(ModelsContext);
  const [picked, pick] = useState<ModelRef>();
  const row = models.length > 0 && <div className="fm"><ModelPicker name="the new conversation" model={picked ?? usual(from)} models={models} pick={pick} /></div>;
  return { picked, pick, row };
}

const MODES: Record<Mode, string> = { ask: "Ask first", edits: "Allow edits", auto: "Auto" };

/** What a conversation may do without asking. */
export const ModePicker = ({ name, mode, pick }: { name: string; mode: Mode; pick(mode: Mode): void }) => (
  <select aria-label={`Permissions for ${name}`} title="Ask first: every change and command asks. Allow edits: file changes in the project run. Auto: a checker also decides about commands, and asks you when unsure." value={mode} onChange={(event) => pick(event.target.value as Mode)}>
    {Object.entries(MODES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
  </select>
);
