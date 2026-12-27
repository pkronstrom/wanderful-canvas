import { useState } from "react";
import { goesTo, hearingSays, isGoing, isUnheard } from "../says.ts";
import { isSound, type Item } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { useService } from "./services.tsx";

/** For the menu of a box, once there is a text: another service may hear better. */
export const canHearAgain = (item: Item) => !item.hearing && !isUnheard(item) && (!!item.sound || (isSound(item) && !!item.small));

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
  if (isGoing(hearing)) {
    return (
      <div className="what hear" role="status">
        <span>{hearingSays(hearing)} {!viewing && link("Stop", () => act.stopHearing(item.id))}</span>
        <progress value={hearing.done} aria-label="How much is done" />
      </div>
    );
  }
  if (ask && !viewing) return <p className="what" role="alert">{ask} {link("Send it", () => void start(true))} {link("Cancel", () => setAsk(undefined))}</p>;
  if (hearing) return <p className="what" role="alert">{hearingSays(hearing)} {!viewing && <>{link(hearing.done ? "Go on" : "Try again", () => void start())} {link("Forget it", () => act.stopHearing(item.id, true))}</>}</p>;
  if (!isUnheard(item) || viewing) return null;
  const label = !service ? "Transcribe…" : service.where === "mac" ? "Transcribe" : `Transcribe with ${service.name}`;
  const about = !service ? "Writes down what is said. Choose a service first" : service.where === "mac" ? `With ${service.name}, stays on this Mac` : service.price ? `About $${service.price.toFixed(2)} for an hour of sound` : `The sound goes to ${service.host}`;
  const more = service ? `${goesTo(service)}${item.sound?.host ? `. The sound is at ${item.sound.host}` : ""}` : "Choose first what writes down what is said";
  return <p className="what hear"><button className="chip" onClick={() => void start()} title={more}>{label}</button><small>{about}</small></p>;
}
