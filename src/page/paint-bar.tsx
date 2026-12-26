import { useSyncExternalStore } from "react";
import type { Shape } from "../shared.ts";
import { Icon, type IconName } from "./parts.tsx";
import { COLOURS, SIZES } from "./strokes.ts";

export type Tool = "select" | "pen" | Shape | "text" | "pin" | "eraser";
export type Paint = { tool: Tool; colour: string; /** Thin or thick. */ thick: boolean };
export const PEN: Paint = { tool: "pen", colour: COLOURS[0]!, thick: false };
export const isShape = (tool: Tool): tool is Shape => tool === "line" || tool === "arrow" || tool === "rect" || tool === "ellipse";

/** Once there was a pen, fingers only move things, until the user lets them draw too. "yes": there was one. "fingers": they draw all the same. */
const PEN_SEEN = "pen-seen";
const watchers = new Set<() => void>();
const watch = (tell: () => void) => (watchers.add(tell), () => void watchers.delete(tell));
const pens = () => localStorage.getItem(PEN_SEEN);
const setPens = (to: string) => { localStorage.setItem(PEN_SEEN, to); for (const tell of watchers) tell(); };
export const fingersDraw = () => pens() !== "yes";
export const penSeen = () => { if (!pens()) setPens("yes"); };

const TOOLS: Record<Tool, { icon: IconName; says: string }> = {
  select: { icon: "pointer", says: "Move and open" },
  pin: { icon: "chat", says: "Comment on a spot" },
  pen: { icon: "sketch", says: "Pen" },
  line: { icon: "line", says: "Line" },
  arrow: { icon: "arrow", says: "Arrow" },
  rect: { icon: "rect", says: "Rectangle. Hold Shift for a square" },
  ellipse: { icon: "ellipse", says: "Ellipse. Hold Shift for a circle" },
  text: { icon: "text", says: "Text" },
  eraser: { icon: "eraser", says: "Eraser" },
};
const NAMES = ["Black", "Red", "Blue", "Green"];

/** What to draw with. The same on paper, over boxes and on the canvas. */
export function PaintBar({ tools, paint, set, undo, redo, done, fingers, className = "" }: {
  tools: Tool[]; paint: Paint; set(paint: Paint): void; undo?: () => void; redo?: () => void; /** Without it, the bar belongs to its paper and cannot be closed. */ done?: () => void; /** Fingers can draw here, and once there was a pen, there is a switch for it. */ fingers?: boolean; className?: string;
}) {
  // A colour is for drawing, so choosing one takes the eraser away.
  const pen = useSyncExternalStore(watch, pens);
  const drawing = paint.tool === "eraser" || paint.tool === "select" ? "pen" : paint.tool;
  return (
    <div className={`skt ${className}`} role="toolbar" aria-label="Drawing">
      {tools.map((tool) => <button key={tool} type="button" aria-pressed={paint.tool === tool} onClick={() => set({ ...paint, tool })} title={TOOLS[tool].says} aria-label={TOOLS[tool].says}><Icon name={TOOLS[tool].icon} /></button>)}
      {fingers && pen && <button type="button" aria-pressed={pen === "fingers"} onClick={() => setPens(pen === "fingers" ? "yes" : "fingers")} title="Draw with fingers too" aria-label="Draw with fingers too"><Icon name="finger" /></button>}
      <span className="gap" />
      {COLOURS.map((colour, i) => <button key={colour} type="button" className="dot" aria-pressed={colour === paint.colour} aria-label={NAMES[i]} title={NAMES[i]} onClick={() => set({ ...paint, colour, tool: drawing })}><i style={{ background: colour }} /></button>)}
      <span className="gap" />
      {SIZES.map((size, i) => <button key={size} type="button" className="dot" aria-pressed={paint.thick === (i === 1)} aria-label={["Thin", "Thick"][i]} title={["Thin", "Thick"][i]} onClick={() => set({ ...paint, thick: i === 1, tool: drawing })}><i className={["thin", "thick"][i]} /></button>)}
      <span className="gap" />
      <button type="button" disabled={!undo} onClick={undo} aria-label="Undo" title="Undo"><Icon name="undo" /></button>
      <button type="button" className="redo" disabled={!redo} onClick={redo} aria-label="Redo" title="Redo"><Icon name="undo" /></button>
      {done && <><span className="gap" /><button type="button" className="end" onClick={done} title="Done (Escape)">Done</button></>}
    </div>
  );
}
