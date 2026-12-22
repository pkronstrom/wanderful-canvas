import { useEffect, useState } from "react";
import type { Place } from "../shared.ts";
import { get, messageOf } from "./api.ts";

/** Whether a canvas's files are right in the folder or kept apart in it. */
export const PlaceChoice = ({ place, git, pick }: { place: Place; git: boolean; pick: (place: Place) => void }) => (
  <fieldset className="where">
    <legend>Notes and files of the canvas</legend>
    <label><input type="radio" name="place" checked={place === "expanded"} onChange={() => pick("expanded")} /><span>Tidy in this folder<small>{git ? "This is a git repository, so notes and dropped files can end up in git." : "For research and notes. You see everything when you open the folder."}</small></span></label>
    <label><input type="radio" name="place" checked={place === "contained"} onChange={() => pick("contained")} /><span>Kept apart in .wanderful<small>For code and folders with other things in them. Git leaves it out.</small></span></label>
  </fieldset>
);

/** Files that are in the project but not on the canvas, to tick. */
export function FromFolder({ project, add, close }: { project: string; add: (paths: string[]) => void; close: () => void }) {
  const [files, setFiles] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [words, setWords] = useState("");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => void get<string[]>(`projects/${project}/others`).then(setFiles, (error) => setError(messageOf(error))), [project]);
  const shown = files?.filter((file) => file.toLowerCase().includes(words.trim().toLowerCase())) ?? [];
  const tick = (file: string) => {
    const next = new Set(ticked);
    if (!next.delete(file)) next.add(file);
    setTicked(next);
  };
  return (
    <form className="sheet" role="dialog" aria-label="Add from the folder" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); add([...ticked]); close(); }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <h2>Add from the folder</h2>
      <p className="empty">The files stay where they are, and the boxes follow them.</p>
      <input name="find" value={words} autoFocus placeholder="Find a file" aria-label="Find a file" onChange={(event) => setWords(event.target.value)} />
      <div className="pick">
        {error ? <p className="err" role="alert">{error}</p> : !files ? <p>Looking…</p> : shown.length === 0 && <p>{files.length ? "No file by that name." : "Everything in the folder is on the canvas."}</p>}
        {shown.map((file) => <label key={file}><input type="checkbox" checked={ticked.has(file)} onChange={() => tick(file)} /><span>{file}</span></label>)}
      </div>
      <div className="acts"><button className="chip pri" disabled={!ticked.size}>{ticked.size > 1 ? `Add ${ticked.size} files` : "Add"}</button><button type="button" className="chip" onClick={close}>Cancel</button></div>
    </form>
  );
}
