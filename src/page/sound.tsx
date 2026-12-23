import { useState } from "react";
import { type Hearing, isSound, type Item } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { goesTo, useService } from "./services.tsx";

/** Whether the sound of a box can become text and has not. */
const isOpen = (item: Item) => (item.sound ? !item.sound.said : isSound(item) && !item.small);
/** For the menu of a box, once there is a text: another service may hear better. */
export const canHearAgain = (item: Item) => !item.hearing && !isOpen(item) && (!!item.sound || (isSound(item) && !!item.small));

const percent = (done: number) => `${Math.round(done * 100)}%`;
const part = (done?: number) => (done === undefined ? "" : `, ${percent(done)}`);
function saysOf({ state, by, from, done, problem }: Hearing): string {
  if (state === "waiting") return "Waiting until other sound is done";
  if (state === "getting") return `Getting the sound${from ? ` from ${from}` : ""}${part(done)}`;
  if (state === "preparing") return `Cutting the sound into parts${part(done)}`;
  if (state === "listening") return `${by} is writing down what is said${part(done)}`;
  const kept = done ? ` ${percent(done)} is written down, and is kept for a day.` : "";
  return `${state === "stopped" ? "Stopped." : (problem ?? "It did not work.")}${kept}`;
}

/** The sound of a box: the button that makes it text, and how far that is. */
export function Sound({ item }: { item: Item }) {
  const act = useCommands();
  const viewing = useViewing();
  const { service, choose } = useService();
  /** What the user has to say yes to first. */
  const [ask, setAsk] = useState<string>();
  const { hearing } = item;
  const start = async (own = false) => {
    if (!service) return choose();
    setAsk(await act.hear(item.id, service.id, own));
  };
  const link = (label: string, run: () => void) => <button className="lk" onClick={run}>{label}</button>;
  if (hearing && hearing.state !== "stopped" && hearing.state !== "failed") {
    return (
      <div className="what hear" role="status">
        <span>{saysOf(hearing)} {!viewing && link("Stop", () => act.stopHearing(item.id))}</span>
        <progress value={hearing.done} aria-label="How much is done" />
      </div>
    );
  }
  if (ask && !viewing) return <p className="what" role="alert">{ask} {link("Send it", () => void start(true))} {link("Cancel", () => setAsk(undefined))}</p>;
  if (hearing) return <p className="what" role="alert">{saysOf(hearing)} {!viewing && <>{link(hearing.done ? "Go on" : "Try again", () => void start())} {link("Forget it", () => act.stopHearing(item.id, true))}</>}</p>;
  if (!isOpen(item) || viewing) return null;
  const label = !service ? "Transcribe…" : service.where === "mac" ? "Transcribe" : `Transcribe with ${service.name}`;
  const about = !service ? "Writes down what is said. Choose with what" : service.where === "mac" ? `With ${service.name}, stays on this Mac` : service.price ? `About $${service.price.toFixed(2)} for an hour of sound` : `The sound goes to ${service.host}`;
  const more = service ? `${goesTo(service)}${item.sound?.host ? `. The sound is at ${item.sound.host}` : ""}` : "Choose first what writes down what is said";
  return <p className="what hear"><button className="chip" onClick={() => void start()} title={more}>{label}</button><small>{about}</small></p>;
}
