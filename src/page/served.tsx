import { useCallback, useEffect, useState } from "react";
import type { ServedModelState } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";

const NOW: Record<ServedModelState["now"], string> = { off: "Starts when you ask it something", starting: "Starting", running: "Running", other: "Another server offers it. Wanderful did not start that one, and does not stop it" };

/** The models that one plugin gives, and which of them runs. `on`: changes when what is allowed changes. */
export function ServedModels({ plugin, on }: { plugin: string; on: string }) {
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
  const mine = models.filter((one) => one.plugin === plugin);
  if (!mine.length) return null;
  return (
    <div className="served" role="group" aria-label="Models">
      {mine.map(({ key, name, now, answering, problem, small, sound }) => (
        <div key={key}>
          <span><b>{name}</b><small role="status">{small ? "Writes summaries, beside the others" : sound && now === "off" ? "Turns sound into text" : answering ? "Working" : NOW[now]}</small>{problem && now === "off" && <small className="err">{problem}</small>}</span>
          {!small && !sound && now === "off" && <button className="chip" aria-label={`Start ${name}`} onClick={() => call("start", key)}>Start</button>}
          {(now === "running" || now === "starting") && <button className="chip" aria-label={`Stop ${name}`} onClick={() => call("stop", key)}>Stop</button>}
        </div>
      ))}
      {error && <p className="err" role="alert">{error}</p>}
      <small>They stop by themselves after ten minutes without work.</small>
    </div>
  );
}
