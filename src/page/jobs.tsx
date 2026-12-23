import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Helpers, ModelRef, ModelsState, ServicesState, Thinking } from "../shared.ts";
import { messageOf, post } from "./api.ts";
import { Row } from "./parts.tsx";
import { keyOf, Level, openWith, StartModel } from "./picker.tsx";
import { SoundServices } from "./services.tsx";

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
  const { on, search, all, levels = {} } = helpers;
  // The models of plugins do these jobs themselves in their own conversations: another one would have to take the place of the one that answers.
  const providers = [...new Set(state.models.filter((model) => !model.served).map((model) => model.provider))];
  const by = (job: string, kind: "check" | "models") => providers.map((provider) => (
    <HelperPicker key={provider} job={job} provider={provider} state={state} chosen={{ model: helpers[kind]?.[provider], level: levels[kind]?.[provider] }}
      set={({ model, level }) => pick({ ...helpers, [kind]: without(helpers[kind], provider, model), levels: { ...levels, [kind]: without(levels[kind], provider, level) } })} />));
  const itself = state.models.some((model) => model.served) && <small>A model on this computer does it itself in its own chats, and only while it is running.</small>;
  const OWN = "Each chat's own provider";
  const openai = providers.includes("openai");
  const nameOf = (id?: string) => state.models.find((one) => one.provider === "openai" && one.modelId === id)?.name;
  return (
    <>
      <Row name="Summaries" about="Title and a sentence or two on a collapsed chat" state={!on ? "Off" : all ? (state.here.find((one) => keyOf(one) === keyOf(all))?.name ?? `${all.modelId} is not there`) : OWN}
        control={<input type="checkbox" role="switch" name="summaries" aria-label="Summaries" checked={on} onChange={() => pick({ ...helpers, on: !on })} />}>
        <SummingUp state={state} set={(all) => pick({ ...helpers, all })} />{!all && by("Summaries", "models")}{!all && itself}
        <SummaryWords key={helpers.words} words={helpers.words} usual={state.words} save={(words) => pick({ ...helpers, words })} />
      </Row>
      <Row name="Judging commands" about="In Auto, reads a command before it runs" state={OWN}>{by("Judging commands", "check")}{itself}<small>It has 20 seconds, so much thinking can end in a question to you.</small></Row>
      <Row name="Web search" about="Searches with OpenAI, for all your chats" state={openai ? nameOf(search ?? state.small.openai) : "Needs OpenAI"}>
        {openai && <HelperPicker job="Web search" provider="openai" state={state} chosen={{ model: search, level: levels.search }} set={({ model, level }) => pick({ ...helpers, search: model, levels: { ...levels, search: level } })} />}
      </Row>
    </>
  );
}

function Sound({ state, set, first }: { state?: ServicesState; set(state: ServicesState): void; first: boolean }) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (first && state) top.current?.scrollIntoView({ block: "start" }); }, [first, !state]);
  return (
    <div className="sounds" ref={top}>
      <Row name="Sound to text" about="Only when you press Transcribe, or say yes to an agent" state={state && (state.services.find((one) => one.chosen && one.allowed)?.name ?? "Nothing chosen")} first={first}>
        <SoundServices state={state} set={set} />
      </Row>
    </div>
  );
}
