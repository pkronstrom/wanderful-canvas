import { useEffect, useRef, useSyncExternalStore } from "react";
import type { UserAnswer, Part } from "../shared.ts";
import { useDraft } from "./exchange.tsx";
import { Icon } from "./parts.tsx";

type Question = NonNullable<Extract<Part, { type: "tool" }>["question"]>;
export type Reply = (tool: Extract<Part, { type: "tool" }>, choice: UserAnswer) => Promise<boolean>;

/** Answers on their way. The box and the full screen both wait for them. */
const sending = new Set<string>();
const heard = (tell: () => void) => { addEventListener("answer-sending", tell); return () => removeEventListener("answer-sending", tell); };

/** A question from the agent: pick an option, write something, or both. Nothing is sent before OK. */
export function AskUser({ id, question: { text, options, several }, send }: { id: string; question: Question; send(choice: UserAnswer): Promise<boolean> }) {
  // What was chosen and typed survives closing the page, as in the question field. The box and the full screen share it.
  const [marked, setMarked] = useDraft(`chosen:${id}`);
  const chosen = marked.split(",").filter(Boolean).map(Number).filter((at) => at < options.length);
  const setChosen = (all: number[]) => { setMarked(all.join(",")); shared("chosen"); };
  const shared = (what: string) => { dispatchEvent(new CustomEvent("draft-added", { detail: `${what}:${id}` })); };
  const [words, setWords] = useDraft(`answer:${id}`);
  const busy = useSyncExternalStore(heard, () => sending.has(id));
  const setBusy = (on: boolean) => { if (on) sending.add(id); else sending.delete(id); dispatchEvent(new Event("answer-sending")); };
  const form = useRef<HTMLFormElement>(null);
  // A small box shows its end. Here the question matters, so that comes to the top.
  useEffect(() => {
    const [box, el] = [form.current!.closest(".sc"), form.current!];
    if (box && el.offsetHeight > box.clientHeight - 40) box.scrollTop += (el.getBoundingClientRect().top - box.getBoundingClientRect().top) * (box.clientHeight / box.getBoundingClientRect().height) - 6;
  }, []);
  const ready = !busy && (chosen.length > 0 || !!words.trim());
  const reply = async (choice: UserAnswer) => {
    setBusy(true);
    if (await send(choice)) { setWords(""); setChosen([]); shared("answer"); }
    else setBusy(false);
  };
  const ok = () => { if (ready) void reply({ chosen, words }); };
  const turn = (at: number) => setChosen(several ? (chosen.includes(at) ? chosen.filter((one) => one !== at) : [...chosen, at]) : [at]);
  return (
    <form ref={form} className="askbox asks" aria-label="The agent asks you" onSubmit={(event) => { event.preventDefault(); ok(); }}>
      <h3>{text}</h3>
      {several && options.length > 0 && <p>Choose any that fit.</p>}
      {options.length > 0 && (
        <div className="opts" role={several ? "group" : "radiogroup"} aria-label={text}>
          {options.map(({ name, about }, at) => (
            <label key={at}><input type={several ? "checkbox" : "radio"} name={`answer-${id}`} checked={chosen.includes(at)} disabled={busy} onChange={() => turn(at)} /><span><b>{name}</b>{about && <small>{about}</small>}</span></label>
          ))}
        </div>
      )}
      <textarea rows={1} name="answer" value={words} maxLength={10_000} disabled={busy} aria-label={options.length ? "Say more, or something else" : "Your answer"} placeholder={options.length ? "Say more, or something else" : "Your answer"}
        onChange={(event) => { setWords(event.target.value); shared("answer"); }}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); ok(); } }} />
      <div className="acts">
        <button className="chip pri" disabled={!ready}>Answer</button>
        <button type="button" className="chip" disabled={busy} title="The agent goes on with what it thinks is best" onClick={() => void reply({ chosen: [], words: "", skip: true })}>You decide</button>
      </div>
    </form>
  );
}

/** What was asked and answered. It stays in sight, because what follows rests on it. */
export const Answered = ({ question: { text, answer } }: { question: Question }) => (
  <div className="answered"><small>{text}</small><p><Icon name="check" /><span>{answer}</span></p></div>
);
