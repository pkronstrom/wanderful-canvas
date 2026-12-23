import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Helpers, ModelInfo, ModelRef, ModelsState, ServicesState, Thinking } from "../shared.ts";
import { messageOf, post } from "./api.ts";
import { Row } from "./parts.tsx";
import { keyOf, Level, ModelPicker, openWith, StartModel } from "./picker.tsx";
import { SoundServices } from "./services.tsx";

type Choice = { model?: string; level?: Thinking };
/** Who does one small job at one provider. Nothing chosen: the small model there, or the conversation's own where none is known. */
function HelperPicker({ job, provider, state, chosen, set }: { job: string; provider: string; state: ModelsState; chosen: Choice; set(choice: Choice): void }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLSelectElement>(null);
  const own = state.models.filter((model) => model.provider === provider && (!model.unpicked || model.modelId === chosen.model));
  const name = own[0]?.from ?? provider;
  const itself = state.models.find((model) => model.provider === provider && model.modelId === state.small[provider]);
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

const OWN = "Each chat's own provider";
/** One model for a job in all conversations, and where their words go then. `what`: which words. `by`: without one, a choice for each provider. */
function ForAll({ job, what, models, chosen, set, by }: { job: string; what: string; models: ModelInfo[]; chosen?: ModelRef; set(one?: ModelRef): void; by: ReactNode }) {
  const one = chosen && models.find((model) => keyOf(model) === keyOf(chosen));
  return (
    <>
      <div className="job"><span>All chats</span><ModelPicker name={job} none={OWN} helps model={chosen} models={models} pick={set} /></div>
      {!chosen ? by : <small>{!one ? "Nothing takes its place until you choose." : one.served ? `Stays on this computer.${one.provider.endsWith("/small") ? "" : " Only while it is running."}` : `${what} of every chat go to ${one.provider === "local" ? "your own server" : one.from}.`}</small>}
    </>
  );
}

/**
 * What Wanderful needs done, and which model does each. Most are chosen by themselves, and shown so that the user knows. `sound`: opened to
 * choose what turns sound into text.
 */
export function Jobs({ state, set, services, setServices, sound }: { state?: ModelsState; set(state: ModelsState): void; services?: ServicesState; setServices(state: ServicesState): void; sound: boolean }) {
  const [error, setError] = useState<string>();
  const pick = (helpers: Helpers) => {
    setError(undefined);
    post<ModelsState>("helpers", helpers).then(set, (error) => setError(messageOf(error)));
  };
  return (
    <>
      <h2>Jobs</h2>
      {error && <p className="err" role="alert">{error}</p>}
      {!!state?.models.length && <Row name="New chats" control={<span className="llm"><StartModel state={state} set={set} /></span>} />}
      {!!state?.models.length && <Helping state={state} pick={pick} />}
      <Sound state={services} set={setServices} first={sound} />
    </>
  );
}

function Helping({ state, pick }: { state: ModelsState; pick(helpers: Helpers): void }) {
  const { helpers } = state;
  const { on, search, all, judge, levels = {} } = helpers;
  const writers = [...state.here, ...state.models];
  const nameOf = (one: ModelRef) => writers.find((model) => keyOf(model) === keyOf(one))?.name ?? `${one.modelId} is not there`;
  // The models of plugins do these jobs themselves in their own conversations: another one would have to take the place of the one that answers.
  const providers = [...new Set(state.models.filter((model) => !model.served).map((model) => model.provider))];
  const by = (job: string, kind: "check" | "models") => providers.map((provider) => (
    <HelperPicker key={provider} job={job} provider={provider} state={state} chosen={{ model: helpers[kind]?.[provider], level: levels[kind]?.[provider] }}
      set={({ model, level }) => pick({ ...helpers, [kind]: without(helpers[kind], provider, model), levels: { ...levels, [kind]: without(levels[kind], provider, level) } })} />));
  const itself = state.models.some((model) => model.served) && <small>A model on this computer does it itself in its own chats, and only while it is running.</small>;
  const openai = providers.includes("openai");
  return (
    <>
      <Row name="Summaries" about="Title and a sentence or two on a collapsed chat" state={!on ? "Off" : all ? nameOf(all) : OWN}
        control={<input type="checkbox" role="switch" name="summaries" aria-label="Summaries" checked={on} onChange={() => pick({ ...helpers, on: !on })} />}>
        <ForAll job="Summaries" what="Words" models={writers} chosen={all} set={(all) => pick({ ...helpers, all })} by={<>{by("Summaries", "models")}{itself}</>} />
        <SummaryWords key={helpers.words} words={helpers.words} usual={state.words} save={(words) => pick({ ...helpers, words })} />
      </Row>
      <Row name="Judging commands" about="In Auto, reads a command before it runs" state={judge ? nameOf(judge) : OWN}>
        <ForAll job="Judging commands" what="Commands and your questions" models={state.models} chosen={judge} set={(judge) => pick({ ...helpers, judge })} by={<>{by("Judging commands", "check")}{itself}</>} /><small>It has 20 seconds, so much thinking can end in a question to you.</small></Row>
      <Row name="Web search" about="Searches with OpenAI, for all your chats" state={openai ? nameOf({ provider: "openai", modelId: search ?? state.small.openai ?? "" }) : "Needs OpenAI"}>
        {openai && <HelperPicker job="Web search" provider="openai" state={state} chosen={{ model: search, level: levels.search }} set={({ model, level }) => pick({ ...helpers, search: model, levels: { ...levels, search: level } })} />}
      </Row>
    </>
  );
}

function Sound({ state, set, first }: { state?: ServicesState; set(state: ServicesState): void; first: boolean }) {
  const top = useRef<HTMLDivElement>(null);
  const heard = state?.services.find((one) => one.chosen && one.allowed);
  useEffect(() => { if (first && state) top.current?.scrollIntoView({ block: "start" }); }, [first, !state]);
  return (
    <div className="sounds" ref={top}>
      <Row name="Sound to text" about="Only when you press Transcribe, or say yes to an agent" state={state && (heard ? `${heard.name}, ${heard.title}` : state.services.some((one) => one.chosen) || state.gone ? "Needs your choice" : "Nothing chosen")} first={first}>
        <SoundServices state={state} set={set} />
      </Row>
    </div>
  );
}
