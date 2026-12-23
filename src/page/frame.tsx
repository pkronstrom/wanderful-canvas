import type { Frame } from "../shared.ts";
import type { Rect } from "./layout.ts";

/** A titled area behind the boxes. The map is moved through it, so only its title and its corner take the pointer. */
export function FrameArea({ frame, at, naming, name, done }: { frame: Frame; at: Rect; naming: boolean; /** Begins to change the title. */ name: () => void; /** Without a title, it stays as it was. */ done: (title?: string) => void }) {
  return (
    <section className="frame" aria-label={`Frame ${frame.title}`} style={{ left: at.x, top: at.y, width: at.w, height: at.h }}>
      {naming ? (
        <input className="ft" name="frame" autoFocus defaultValue={frame.title} aria-label="Title of this frame" maxLength={80} onFocus={(event) => event.target.select()}
          onBlur={(event) => { const title = event.target.value.trim(); done(title && title !== frame.title ? title : undefined); }}
          onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") event.currentTarget.value = frame.title; if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur(); }} />
      ) : (
        <button className="ft" data-frame={frame.id} onClick={name} title="Drag to move it with what is in it. Click to rename">{frame.title}</button>
      )}
      <div className="rz" data-frame={frame.id} data-corner="" />
    </section>
  );
}
