import { useRef, useState } from "react";
import type { ModelInfo, ModelRef, Thinking } from "../shared.ts";

const PROVIDERS: Record<string, string> = { openai: "OpenAI", anthropic: "Claude", local: "Local" };
const LEVELS: Record<Thinking, string> = { off: "No thinking", minimal: "Thinking: minimal", low: "Thinking: low", medium: "Thinking: medium", high: "Thinking: high", xhigh: "Thinking: extra high", max: "Thinking: max" };
const keyOf = (model: { provider: string; modelId: string }) => `${model.provider}/${model.modelId}`;

/** The newest model of each family, the rest on request, and how long it thinks. */
export function ModelPicker({ name, model, models, pick }: { name: string; model?: ModelRef; models: ModelInfo[]; pick(model: ModelRef): void }) {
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
            setAll(!all);
            // Opens the list again, now with the others. Browsers that refuse leave it to the next click.
            setTimeout(() => { try { list.current?.showPicker(); } catch {} });
            return;
          }
          const next = models.find((item) => keyOf(item) === event.target.value)!;
          // A model that cannot think says nothing about what is wanted from the next one.
          pick({ provider: next.provider, modelId: next.modelId, thinking: current && current.levels.length > 1 ? model?.thinking : undefined });
        }}>
        <option value="" disabled>Pick a model</option>
        {[...new Set(shown.map((item) => item.provider))].map((provider) => (
          <optgroup key={provider} label={PROVIDERS[provider] ?? provider}>
            {shown.filter((item) => item.provider === provider).map((item) => <option key={item.modelId} value={keyOf(item)}>{item.name}</option>)}
          </optgroup>
        ))}
        {more && <option value="more">{all ? "Fewer models" : "More models…"}</option>}
      </select>
      {current && current.levels.length > 1 && (
        <select aria-label={`Thinking level for ${name}`} title="More thinking is slower and uses more of your plan" value={model!.thinking ?? "medium"} onChange={(event) => pick({ ...model!, thinking: event.target.value as Thinking })}>
          {current.levels.map((level) => <option key={level} value={level}>{LEVELS[level]}</option>)}
        </select>
      )}
    </>
  );
}
