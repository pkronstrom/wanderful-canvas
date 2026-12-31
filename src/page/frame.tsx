import { useEffect, useRef, useState } from "react";
import type { Frame } from "../shared.ts";
import type { Rect } from "./layout.ts";

/** A titled area behind the boxes. The map is moved through it, so only its title, its edges and its corner take the pointer. */
export function FrameArea({ frame, badge, at, empty, chosen, naming, name, done, give, gives }: { frame: Frame; /** What an agent marked it with. */ badge?: string; at: Rect; chosen: boolean; /** A column with nothing in it. */ empty: boolean; /** Asks an agent about what is in it. */ give?: () => void; /** How many boxes that would be. */ gives: number; naming: boolean; /** Begins to change the title. */ name: () => void; /** Without a title, it stays as it was. */ done: (title?: string) => void }) {
  return (
    <section className={`frame ${frame.boxes ? "column" : ""} ${chosen ? "chosen" : ""}`} data-tint={frame.colour} aria-label={`${frame.boxes ? "Column" : "Frame"} ${frame.title}`} style={{ left: at.x, top: at.y, width: at.w, height: at.h }}>
      {naming ? (
        <input className="fl" name="frame" autoFocus defaultValue={frame.title} aria-label={`Title of this ${frame.boxes ? "column" : "frame"}`} maxLength={80} onFocus={(event) => event.target.select()}
          onBlur={(event) => { const title = event.target.value.trim(); done(title && title !== frame.title ? title : undefined); }}
          onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") event.currentTarget.value = frame.title; if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur(); }} />
      ) : (
        <button className="fl" data-frame={frame.id} onClick={name} title="Drag this or an edge to move it with what is in it. Click to rename">{badge && `${badge} `}{frame.title}</button>
      )}
      {give && gives > 0 && <GiveDot frame={frame} give={give} gives={gives} />}
      {empty && <p>Drop boxes here</p>}
      {["top", "right", "bottom", "left"].map((side) => <div key={side} className={`fe ${side}`} data-frame={frame.id} />)}
      <div className="rz" data-frame={frame.id} data-corner="" />
    </section>
  );
}

/** So close to the right edge, in pixels of the screen, the dot shows. */
const NEAR = 32;

/** Begins a line from all that is in the frame. Like the dot of a box, it shows when the mouse comes near the edge. A finger has the menu of the frame. */
function GiveDot({ frame, give, gives }: { frame: Frame; give: () => void; gives: number }) {
  const dot = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    // The frame lets the pointer through to the map, so it never hears of it itself.
    const stage = dot.current!.closest<HTMLElement>(".stage")!;
    const move = (event: PointerEvent) => {
      // While something is dragged, it stays as it was.
      if (event.buttons) return;
      const { right, top, bottom } = dot.current!.parentElement!.getBoundingClientRect();
      setNear(event.pointerType === "mouse" && Math.abs(event.clientX - right) <= NEAR && event.clientY >= top && event.clientY <= bottom);
    };
    const gone = () => setNear(false);
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerleave", gone);
    return () => { stage.removeEventListener("pointermove", move); stage.removeEventListener("pointerleave", gone); };
  }, []);
  const [boxes, them] = gives === 1 ? ["the box", "it"] : [`the ${gives} boxes`, "them"];
  return <button className={`give ${near ? "" : "away"}`} ref={dot} data-give={frame.id} onClick={give} aria-label={`Ask about what is in ${frame.title}`} title={`Ask about ${boxes} in it. Drag to a conversation to attach ${them}`} />;
}
