import { createContext, type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { messageOf, post } from "./api.ts";
import { useCommands } from "./commands.ts";
import { Icon } from "./parts.tsx";
import type { ConversationInfo, Mode, ModelInfo, ModelRef, ModelsState, Helpers, Thinking } from "../shared.ts";

const LEVELS: Record<Thinking, string> = { off: "No thinking", minimal: "Thinking: minimal", low: "Thinking: low", medium: "Thinking: medium", high: "Thinking: high", xhigh: "Thinking: extra high", max: "Thinking: max" };
const keyOf = (model: { provider: string; modelId: string }) => `${model.provider}/${model.modelId}`;

/** Opens a list again after it changed. Browsers that refuse leave it to the next click. */
function openWith(list: RefObject<HTMLSelectElement | null>, change: () => void) {
  change();
  setTimeout(() => { try { list.current?.showPicker(); } catch {} });
}
const Level = ({ label, model: { levels }, value, pick }: { label: string; model: ModelInfo; value: Thinking; pick(level: Thinking): void }) => (
  <select aria-label={label} title="More thinking is slower and uses more of your plan" value={value} onChange={(event) => pick(event.target.value as Thinking)}>
    {levels.map((level) => <option key={level} value={level}>{level !== "off" && levels.length === 2 && levels[0] === "off" ? "Thinking" : LEVELS[level]}</option>)}
  </select>
);

type Choice = { model?: string; level?: Thinking };
/** Who does one small job at one provider. Nothing chosen: the small model there, or the conversation's own where none is known. */
function HelperPicker({ job, provider, state, chosen, set }: { job: string; provider: string; state: ModelsState; chosen: Choice; set(choice: Choice): void }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLSelectElement>(null);
  const own = state.models.filter((model) => model.provider === provider);
  const name = own[0]?.from ?? provider;
  const itself = own.find((model) => model.modelId === state.small[provider]);
  const picked = own.find((model) => model.modelId === chosen.model);
  const model = picked ?? itself;
  const shown = own.filter((one) => all || one.main || one === picked);
  return (
    <div className="job"><span>{name}</span>
      <select ref={list} aria-label={`${job}, ${name}`} value={picked?.modelId ?? ""}
        onChange={({ target: { value } }) => {
          if (value === "more") return openWith(list, () => setAll(!all));
          // Another model may not have the level that was chosen.
          set({ model: value || undefined });
        }}>
        <option value="">{itself ? `Automatic (${itself.name})` : "Same as the conversation"}</option>
        {shown.map((one) => <option key={one.modelId} value={one.modelId}>{one.name}</option>)}
        {own.some((one) => !one.main) && <option value="more">{all ? "Fewer models" : "More models…"}</option>}
      </select>
      {model && model.levels.length > 1 && <Level label={`Thinking level, ${job}, ${name}`} model={model} value={chosen.level && model.levels.includes(chosen.level) ? chosen.level : model.helps} pick={(level) => set({ ...chosen, level })} />}
    </div>
  );
}
const without = <T,>(all: Record<string, T> | undefined, key: string, value: T | undefined): Record<string, T> => {
  const { [key]: _, ...others } = all ?? {};
  return value === undefined ? others : { ...others, [key]: value };
};

/** What a summary says and how. Its form stays with Wanderful, which has to read it. */
function SummaryWords({ words, usual, save }: { words?: string; usual: string; save(words?: string): void }) {
  const [text, setText] = useState(words ?? usual);
  return (
    <details className="words" open={words !== undefined || undefined}><summary>Instructions{words !== undefined && " (your own)"}</summary>
      <textarea aria-label="Instructions for summaries" value={text} maxLength={6000} onChange={(event) => setText(event.target.value)} />
      <div className="acts">
        <button className="chip pri" disabled={!text.trim() || text.trim() === (words ?? usual)} onClick={() => save(text)}>Save</button>
        {(words !== undefined || text !== usual) && <button className="chip" onClick={() => (words === undefined ? setText(usual) : save(undefined))}>Use the original</button>}
        <small>A box gets a new summary the next time you collapse it.</small>
      </div>
    </details>
  );
}

/** One model on this computer for all summaries. Only there when a plugin gives one, or when the one that was picked is gone. */
function SummingUp({ state: { here, helpers: { all } }, set }: { state: ModelsState; set(all?: ModelRef): void }) {
  if (!here.length && !all) return null;
  const gone = all && !here.some((one) => keyOf(one) === keyOf(all));
  return (
    <div className="job"><span>All conversations</span>
      <select aria-label="Summing up, all conversations" value={all ? keyOf(all) : ""} onChange={({ target: { value } }) => set(here.find((one) => keyOf(one) === value))}>
        <option value="">The helper of each provider</option>
        {here.map((one) => <option key={keyOf(one)} value={keyOf(one)}>{one.name}, {one.from.replace("On", "on")}</option>)}
        {gone && <option value={keyOf(all)}>{all.modelId} is not there</option>}
      </select>
    </div>
  );
}

/** Which model does each small job. They are chosen by themselves, and shown so that the user knows. */
export function HelperModels({ state, pick }: { state: ModelsState; pick(helpers: Helpers): void }) {
  const { helpers } = state;
  const { on, search, levels = {} } = helpers;
  // The models of plugins do these jobs themselves in their own conversations: another one would have to take the place of the one that answers.
  const providers = [...new Set(state.models.filter((model) => !model.served).map((model) => model.provider))];
  const by = (job: string, kind: "check" | "models") => providers.map((provider) => (
    <HelperPicker key={provider} job={job} provider={provider} state={state} chosen={{ model: helpers[kind]?.[provider], level: levels[kind]?.[provider] }}
      set={({ model, level }) => pick({ ...helpers, [kind]: without(helpers[kind], provider, model), levels: { ...levels, [kind]: without(levels[kind], provider, level) } })} />));
  return (
    <section className="helpers">
      <h2>Helper models</h2>
      <p>Small, fast models do these jobs beside your conversations. A conversation uses the helper of its own provider.</p>
      {state.models.some((model) => model.served) && <p>A model that a plugin runs on this computer does them itself, and only while it is running. It is never started for them.</p>}
      <section><b>Judging commands in Auto</b><small>Reads a command before it runs and asks you when it could do harm. It has 20 seconds, so much thinking can end in a question to you.</small>{by("Judging commands", "check")}</section>
      <section><b>Searching the web</b><small>Wanderful has no search engine of its own. This model searches with OpenAI and gives your agent a short answer with its sources.</small>
        {providers.includes("openai") ? <HelperPicker job="Searching the web" provider="openai" state={state} chosen={{ model: search, level: levels.search }} set={({ model, level }) => pick({ ...helpers, search: model, levels: { ...levels, search: level } })} /> : <small>Needs the sign-in for OpenAI.</small>}</section>
      <section><label><input type="checkbox" name="summaries" checked={on} onChange={() => pick({ ...helpers, on: !on })} /><b>Summing up collapsed conversations</b></label><small>Writes the title and a sentence or two that a collapsed box shows.</small>{on && <><SummingUp state={state} set={(all) => pick({ ...helpers, all })} />{!helpers.all && by("Summing up", "models")}<SummaryWords key={helpers.words} words={helpers.words} usual={state.words} save={(words) => pick({ ...helpers, words })} /></>}</section>
    </section>
  );
}

/** The model of all new conversations. */
export function StartModel({ state, set }: { state: ModelsState; set(state: ModelsState): void }) {
  const [error, setError] = useState<string>();
  const pick = (model?: ModelRef) => void post<ModelsState>("start", model ?? {}).then((state) => { set(state); setError(undefined); }, (error) => setError(messageOf(error)));
  return (
    <>
      <ModelPicker name="new conversations" none="The model I used last" model={state.start} models={state.models} pick={pick} />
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

/** The newest model of each family, the rest on request, and how long it thinks. */
/** `none`: the words for having no choice, where that is one too. */
export function ModelPicker({ name, model, models, pick, none }: { name: string; model?: ModelRef; models: ModelInfo[]; none?: undefined; pick(model: ModelRef): void } | { name: string; model?: ModelRef; models: ModelInfo[]; none: string; pick(model?: ModelRef): void }) {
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
            openWith(list, () => setAll(!all));
            return;
          }
          if (!event.target.value && none) return pick();
          const next = models.find((item) => keyOf(item) === event.target.value)!;
          // A model that cannot think says nothing about what is wanted from the next one.
          pick({ provider: next.provider, modelId: next.modelId, thinking: current && current.levels.length > 1 ? model?.thinking : undefined });
        }}>
        <option value="" disabled={!none}>{none ?? (model ? `${model.modelId} is not there` : "Pick a model")}</option>
        {[...new Set(shown.map((item) => item.provider))].map((provider) => (
          <optgroup key={provider} label={shown.find((item) => item.provider === provider)!.from}>
            {shown.filter((item) => item.provider === provider).map((item) => <option key={item.modelId} value={keyOf(item)}>{item.name}</option>)}
          </optgroup>
        ))}
        {more && <option value="more">{all ? "Fewer models" : "More models…"}</option>}
      </select>
      {current && current.levels.length > 1 && (
        <Level label={`Thinking level for ${name}`} model={current} value={model!.thinking ?? "medium"} pick={(thinking) => pick({ ...model!, thinking })} />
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
