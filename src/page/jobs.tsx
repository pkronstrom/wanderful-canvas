import { useEffect, useRef, useState } from "react";
import type { Helpers, ModelInfo, ModelRef, ModelsState, PluginInfo, ServicesState } from "../shared.ts";
import { messageOf, post } from "./api.ts";
import { Row } from "./parts.tsx";
import { keyOf, ModelPicker, StartModel } from "./picker.tsx";
import { SoundServices } from "./services.tsx";

/** What a summary says and how. Its form stays with Wanderful, which has to read it. */
function SummaryWords({ words, usual, save }: { words?: string; usual: string; save(words?: string): void }) {
  const [text, setText] = useState(words ?? usual);
  return (
    <details className="words"><summary>Instructions{words !== undefined && " (your own)"}</summary>
      <textarea aria-label="Instructions for summaries" value={text} maxLength={6000} onChange={(event) => setText(event.target.value)} />
      <div className="acts">
        <button className="chip pri" disabled={!text.trim() || text.trim() === (words ?? usual)} onClick={() => save(text)}>Save</button>
        {(words !== undefined || text !== usual) && <button className="chip" onClick={() => (words === undefined ? setText(usual) : save(undefined))}>Use the original</button>}
        <small>A box gets a new summary the next time you collapse it.</small>
      </div>
    </details>
  );
}

const AUTOMATIC = "Automatic";
/** One model for a job in all conversations, and where their words go then. `what`: which words. `now`: who does it without a choice. */
function ForAll({ job, what, models, chosen, set, now }: { job: string; what: string; models: ModelInfo[]; chosen?: ModelRef; set(one?: ModelRef): void; now: string }) {
  const one = chosen && models.find((model) => keyOf(model) === keyOf(chosen));
  return (
    <>
      <div className="job"><span>Model</span><ModelPicker name={job} none={AUTOMATIC} helps model={chosen} models={models} pick={set} /></div>
      <small>{!chosen ? now : !one ? "Nothing takes its place until you choose." : one.served ? `Stays on this computer.${one.provider.endsWith("/small") ? "" : " Only while it is running."}` : `${what} of every chat go to ${one.provider === "local" ? "your own server" : one.from}.`}</small>
    </>
  );
}

/**
 * What Wanderful needs done, and which model does each. Most are chosen by themselves, and shown so that the user knows. `plugins`: those
 * that give models. `sound`: opened to choose what turns sound into text.
 */
export function Jobs({ plugins = [], state, set, services, setServices, sound }: { plugins?: readonly PluginInfo[]; state?: ModelsState; set(state: ModelsState): void; services?: ServicesState; setServices(state: ServicesState): void; sound: boolean }) {
  const [error, setError] = useState<string>();
  const pick = (helpers: Helpers) => {
    setError(undefined);
    post<ModelsState>("helpers", helpers).then(set, (error) => setError(messageOf(error)));
  };
  return (
    <div className="plugins">
      <h2>Jobs</h2>
      {error && <p className="err" role="alert">{error}</p>}
      {state && !state.models.length && <p>Chats, summaries and web search need a model first. Add one under Providers.</p>}
      {!!state?.models.length && <Row name="New chats" control={<span className="llm"><StartModel state={state} set={set} /></span>} />}
      {!!state?.models.length && <Helping plugins={plugins} state={state} pick={pick} />}
      <Sound state={services} set={setServices} first={sound} />
    </div>
  );
}

function Helping({ plugins, state, pick }: { plugins: readonly PluginInfo[]; state: ModelsState; pick(helpers: Helpers): void }) {
  const { helpers } = state;
  const { on, search, all, judge, levels } = helpers;
  const writers = [...state.here, ...state.models];
  const nameOf = (one: ModelRef) => writers.find((model) => keyOf(model) === keyOf(one))?.name ?? `${one.modelId} is not there`;
  /** Who does it now where nothing is chosen. `small`: also the ones that plugins have for summaries. */
  const now = (small: boolean) => {
    const providers = [...new Map(state.models.map((model) => [model.provider, model.from]))];
    const known = providers.flatMap(([provider, from]) => {
      const own = state.small[provider];
      const name = own ? nameOf({ provider, modelId: own }) : small && state.here.find((one) => one.provider === `${provider}/small`)?.name;
      return name ? [`${name} for ${plugins.find(({ id }) => provider === `plugin:${id}`)?.name ?? from}`] : [];
    });
    return !known.length ? "The chat's own model." : `${known.join(", ")}${known.length < providers.length ? ", elsewhere the chat's own model" : ""}.`;
  };
  const openai = state.models.filter(({ provider }) => provider === "openai");
  return (
    <>
      <Row name="Summaries" about="Title and a sentence or two on a collapsed chat" state={!on ? "Off" : all ? nameOf(all) : AUTOMATIC}
        control={<input type="checkbox" role="switch" name="summaries" aria-label="Summaries" checked={on} onChange={() => pick({ ...helpers, on: !on })} />}>
        <ForAll job="Summaries" what="Words" models={writers} chosen={all} set={(all) => pick({ ...helpers, all })} now={now(true)} />
        <SummaryWords key={helpers.words} words={helpers.words} usual={state.words} save={(words) => pick({ ...helpers, words })} />
      </Row>
      <Row name="Judging commands" about="In Auto, reads a command before it runs" state={judge ? nameOf(judge) : AUTOMATIC}>
        <ForAll job="Judging commands" what="Commands and your questions" models={state.models} chosen={judge} set={(judge) => pick({ ...helpers, judge })} now={now(false)} /><small>It has 20 seconds, so much thinking can end in a question to you.</small></Row>
      <Row name="Web search" about="Searches with OpenAI, for all your chats" state={!openai.length ? "Needs OpenAI" : search ? nameOf({ provider: "openai", modelId: search }) : AUTOMATIC}>
        {openai.length > 0 && <>
          <div className="job"><span>Model</span><ModelPicker name="Web search" none={AUTOMATIC} helps model={search ? { provider: "openai", modelId: search, thinking: levels?.search } : undefined} models={openai}
            pick={(one) => pick({ ...helpers, search: one?.modelId, levels: { search: one?.thinking } })} /></div>
          {!search && state.small.openai && <small>{nameOf({ provider: "openai", modelId: state.small.openai })}.</small>}
        </>}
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
      <Row name="Speech to text" about="Transcribes podcasts, videos and other recorded speech. Only when you press Transcribe, or say yes to an agent" state={state && (heard ? `${heard.name}, ${heard.title}` : state.services.some((one) => one.chosen) || state.gone ? "Needs your choice" : "Nothing chosen")} first={first}>
        <SoundServices state={state} set={set} />
      </Row>
    </div>
  );
}
