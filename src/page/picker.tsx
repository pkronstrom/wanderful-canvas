import { createContext, type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { messageOf, post } from "./api.ts";
import { useCommands } from "./commands.ts";
import { Icon } from "./parts.tsx";
import type { ConversationInfo, Mode, ModelInfo, ModelRef, ModelsState, Thinking } from "../shared.ts";

const LEVELS: Record<Thinking, string> = { off: "No thinking", minimal: "Thinking: minimal", low: "Thinking: low", medium: "Thinking: medium", high: "Thinking: high", xhigh: "Thinking: extra high", max: "Thinking: max" };
export const keyOf = (model: { provider: string; modelId: string }) => `${model.provider}/${model.modelId}`;

/** Opens a list again after it changed. Browsers that refuse leave it to the next click. */
export function openWith(list: RefObject<HTMLSelectElement | null>, change: () => void) {
  change();
  setTimeout(() => { try { list.current?.showPicker(); } catch {} });
}
export const Level = ({ label, model: { levels }, value, pick }: { label: string; model: ModelInfo; value: Thinking; pick(level: Thinking): void }) => (
  <select aria-label={label} title="More thinking is slower and uses more of your plan" value={value} onChange={(event) => pick(event.target.value as Thinking)}>
    {levels.map((level) => <option key={level} value={level}>{level !== "off" && levels.length === 2 && levels[0] === "off" ? "Thinking" : LEVELS[level]}</option>)}
  </select>
);

/** The model of all new conversations. */
export function StartModel({ state, set }: { state: ModelsState; set(state: ModelsState): void }) {
  const [error, setError] = useState<string>();
  const { last } = useContext(ModelsContext);
  // Not known outside a project, because each has its own.
  const name = last && state.models.find((one) => keyOf(one) === keyOf(last))?.name;
  const pick = (model?: ModelRef) => void post<ModelsState>("start", model ?? {}).then((state) => { set(state); setError(undefined); }, (error) => setError(messageOf(error)));
  return (
    <>
      <ModelPicker name="new conversations" none={name ? `${name} (last used)` : "The model I used last"} model={state.start} models={state.models} pick={pick} />
      {error && <span className="err" role="alert">{error}</span>}
    </>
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

/** The newest model of each family, the rest on request, and how long it thinks. `none`: the words for having no choice, where that is one too. `helps`: it does a small job, for which it thinks little by itself. */
export function ModelPicker({ name, model, models: known, pick, none, helps = false }: { helps?: boolean } & ({ name: string; model?: ModelRef; models: ModelInfo[]; none?: undefined; pick(model: ModelRef): void } | { name: string; model?: ModelRef; models: ModelInfo[]; none: string; pick(model?: ModelRef): void })) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLSelectElement>(null);
  const models = known.filter((item) => !item.unpicked || (model && keyOf(item) === keyOf(model)));
  const shown = models.filter((item) => all || item.main || (model && keyOf(item) === keyOf(model)));
  const current = model && models.find((item) => keyOf(item) === keyOf(model));
  const more = models.some((item) => !item.main);
  return (
    <>
      <select ref={list} aria-label={`Model for ${name}`} title={`Model for “${name}”`} value={current ? keyOf(current) : model && none ? "gone" : ""}
        onChange={(event) => {
          if (event.target.value === "more") {
            openWith(list, () => setAll(!all));
            return;
          }
          if (!event.target.value && none) return pick();
          if (event.target.value === "gone") return;
          const next = models.find((item) => keyOf(item) === event.target.value)!;
          // A model that cannot think says nothing about what is wanted from the next one.
          pick({ provider: next.provider, modelId: next.modelId, thinking: current && current.levels.length > 1 ? model?.thinking : undefined });
        }}>
        <option value="" disabled={!none}>{none ?? (model ? `${model.modelId} is not there` : "Pick a model")}</option>
        {none && model && !current && <option value="gone">{model.modelId} is not there</option>}
        {[...new Set(shown.map((item) => item.provider))].map((provider) => (
          <optgroup key={provider} label={shown.find((item) => item.provider === provider)!.from}>
            {shown.filter((item) => item.provider === provider).map((item) => <option key={item.modelId} value={keyOf(item)}>{item.name}</option>)}
          </optgroup>
        ))}
        {more && <option value="more">{all ? "Fewer models" : "More models…"}</option>}
      </select>
      {current && current.levels.length > 1 && (
        <Level label={`Thinking level for ${name}`} model={current} value={model!.thinking ?? (helps ? current.helps : "medium")} pick={(thinking) => pick({ ...model!, thinking })} />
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
export const ModelsContext = createContext<{ models: ModelInfo[]; /** What a new conversation gets when nothing is chosen for all. */ last?: ModelRef; usual(from?: string): ModelRef | undefined }>({ models: [], usual: () => undefined });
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
