import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ServedModelState } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";

const NOW: Record<ServedModelState["now"], string> = { off: "Starts when you ask it something", starting: "Starting", running: "Running", other: "Another server offers it. Wanderful did not start that one, and does not stop it" };

/** What the models of plugins are used for now. `sums`: the plugin whose model writes all summaries, or true when each writes those of its own chats. `hears`: the one for sound. */
export const DoesContext = createContext<{ sums: string | boolean; hears?: string }>({ sums: false });

/** The models that one plugin gives, and which of them runs. `on`: changes when what is allowed changes. */
export function ServedModels({ plugin, on }: { plugin: string; on: string }) {
  const { sums, hears } = useContext(DoesContext);
  const [models, setModels] = useState<ServedModelState[]>([]);
  const [error, setError] = useState<string>();
  const look = useCallback(() => get<ServedModelState[]>("served").then(setModels, () => {}), []);
  // Answers and time change it too, without a word to this page.
  useEffect(() => {
    void look();
    const timer = setInterval(look, 2000);
    return () => clearInterval(timer);
  }, [look, on]);
  const call = (what: "start" | "stop", key: string) => {
    setError(undefined);
    post<ServedModelState[]>(`served/${what}`, { key }).then(setModels, (error) => setError(messageOf(error)));
  };
  const says = ({ key, now, answering, small, sound }: ServedModelState) => {
    if (now !== "off" || (answering && !small)) return answering && now !== "starting" ? "Working" : NOW[now];
    if (small) return answering ? "Writing a summary" : sums === true || sums === plugin ? "Starts when a summary is needed" : "Not used for summaries now. See Jobs";
    return !sound ? NOW.off : key === hears ? "Starts when you transcribe something" : "Not used for sound now. See Jobs";
  };
  const mine = models.filter((one) => one.plugin === plugin);
  if (!mine.length) return null;
  return (
    <div className="served" role="group" aria-label="Models">
      {mine.map((one) => {
        const { key, name, now, problem, small, sound, swaps } = one;
        return <div key={key}>
          <span><b>{name}</b><small role="status">{says(one)}</small>{problem && now === "off" && <small className="err">{problem}</small>}</span>
          {!small && !sound && now === "off" && <button className="chip" aria-label={`${swaps ? "Switch to" : "Start"} ${name}`} onClick={() => call("start", key)}>{swaps ? "Switch to this" : "Start"}</button>}
          {!small && (now === "running" || now === "starting") && <button className="chip" aria-label={`Stop ${name}`} onClick={() => call("stop", key)}>Stop</button>}
        </div>;
      })}
      {error && <p className="err" role="alert">{error}</p>}
      <small>They stop by themselves after ten minutes without work.</small>
    </div>
  );
}
