import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useCommands } from "./commands.ts";
import type { ConversationInfo, Mode, ModelInfo, ModelRef, ModelsState, Summaries, Thinking } from "../shared.ts";

const PROVIDERS: Record<string, string> = { openai: "OpenAI", anthropic: "Claude", local: "Local" };
const LEVELS: Record<Thinking, string> = { off: "No thinking", minimal: "Thinking: minimal", low: "Thinking: low", medium: "Thinking: medium", high: "Thinking: high", xhigh: "Thinking: extra high", max: "Thinking: max" };
const keyOf = (model: { provider: string; modelId: string }) => `${model.provider}/${model.modelId}`;

/** Whether collapsed conversations get a summary, and which model of each provider writes them. */
export function SummaryChoice({ state, pick }: { state: ModelsState; pick(summaries: Summaries): void }) {
  const { on, models } = state.summaries;
  return (
    <>
      <label title="A small model of the same provider writes one or two sentences when you collapse a conversation"><input type="checkbox" name="summaries" checked={on} onChange={() => pick({ on: !on, models })} />Summarise when collapsed</label>
      {on && [...new Set(state.models.map((model) => model.provider))].map((provider) => {
        const own = state.models.filter((model) => model.provider === provider);
        return (
          <label className="by" key={provider}>{PROVIDERS[provider] ?? provider}
            <select aria-label={`Model for summaries, ${PROVIDERS[provider] ?? provider}`} value={own.some((model) => model.modelId === models[provider]) ? models[provider] : ""}
              onChange={(event) => { const { [provider]: _, ...others } = models; pick({ on, models: event.target.value ? { ...others, [provider]: event.target.value } : others }); }}>
              <option value="">{state.small[provider] ? `${state.small[provider]} (usual)` : "The conversation’s own"}</option>
              {own.map((model) => <option key={model.modelId} value={model.modelId}>{model.name}</option>)}
            </select>
          </label>
        );
      })}
    </>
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
