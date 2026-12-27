import { type KeyboardEvent, type ReactNode, type RefObject, type SyntheticEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./parts.tsx";
import { createPortal } from "react-dom";
import type { SkillInfo, SkillsState } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";
import { useViewing } from "./commands.ts";
import { matching, typedName, withName } from "./slash.ts";

const project = () => new URLSearchParams(location.hash.slice(1)).get("project") ?? "";
const address = () => (project() ? `skills/${project()}` : "skills");

/** What the list showed last, so that it is there at once the next time. */
let last: { of: string; skills: SkillInfo[] } | undefined;

/** The skills while the list is open, looked up again each time it opens. Undefined until they are here. */
function useSkills(open: boolean): SkillInfo[] | undefined {
  const [skills, setSkills] = useState<SkillInfo[]>();
  useEffect(() => {
    if (!open) return;
    const of = address();
    let gone = false;
    setSkills(last?.of === of ? last.skills : undefined);
    // Without an answer the question can still be sent: the app looks for the name itself.
    get<SkillsState>(of).then(({ skills }) => { last = { of, skills }; return skills; }, () => []).then((found) => { if (!gone) setSkills(found); });
    return () => { gone = true; };
  }, [open]);
  return skills;
}

/**
 * The list of skills over a question field, while a name is typed after a "/" at its start. `field` goes on the field,
 * `keys` comes before its own keys and says whether it took one, and `list` can stand anywhere.
 */
export function useSlash(text: string, set: (text: string) => void, box: RefObject<HTMLTextAreaElement | null>) {
  const [caret, setCaret] = useState(-1);
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  const id = useId();
  const viewing = useViewing();
  const typed = viewing || caret < 1 ? undefined : typedName(text, caret);
  const open = typed !== undefined && !shut;
  const skills = useSkills(open);
  const found = open && skills ? matching(skills, typed) : [];
  const on = Math.min(at, found.length - 1);
  useEffect(() => setAt(0), [typed]);
  useEffect(() => { if (typed === undefined) setShut(false); }, [typed === undefined]);
  /** Where the cursor goes once the name is in the field. */
  const next = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (next.current === undefined) return;
    box.current?.setSelectionRange(next.current, next.current);
    next.current = undefined;
  });
  const pick = (skill: SkillInfo) => {
    const made = withName(text, skill.name);
    next.current = made.caret;
    set(made.text);
    setCaret(made.caret);
    box.current?.focus({ preventScroll: true });
  };
  const keys = (event: KeyboardEvent): boolean => {
    if (!open || event.nativeEvent.isComposing) return false;
    const take = () => { event.preventDefault(); event.stopPropagation(); return true; };
    if (event.key === "Escape") return setShut(true), take();
    if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey && !skills) return take(); // they are here in a moment
    if (!found.length) return false;
    if (event.key === "ArrowDown") return setAt((on + 1) % found.length), take();
    if (event.key === "ArrowUp") return setAt((on - 1 + found.length) % found.length), take();
    // With the whole name written, Enter sends it.
    if (event.key === "Enter" && (event.shiftKey || found[on]!.name.toLowerCase() === typed!.toLowerCase())) return false;
    if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) return pick(found[on]!), take();
    return false;
  };
  const look = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = event.currentTarget;
    setCaret(document.activeElement === event.currentTarget && selectionStart === selectionEnd ? selectionStart : -1);
  };
  const field = {
    onInput: look, onSelect: look, onBlur: () => setCaret(-1),
    "aria-autocomplete": "list" as const, "aria-controls": open ? id : undefined, "aria-activedescendant": open && found[on] ? `${id}-${on}` : undefined,
  };
  const list = open && <SlashList id={id} box={box} found={found} loading={!skills} typed={typed} on={on} point={setAt} pick={pick} />;
  return { keys, field, list };
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** Over the whole page and not in the box, which would cut it off and is drawn smaller when the map is far away. */
export function Offers({ id, box, label, on, count, children, empty }: { id: string; box: RefObject<HTMLTextAreaElement | null>; label: string; on: number; count: number; children: ReactNode; empty?: string }) {
  const list = useRef<HTMLDivElement>(null);
  // The field moves with the map, and the page shrinks for a phone's keyboard, so its place is looked at while this is open.
  useLayoutEffect(() => {
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const [field, el] = [box.current?.getBoundingClientRect(), list.current];
      if (!field || !el) return;
      const [wide, high] = [innerWidth, Math.min(innerHeight, window.visualViewport?.height ?? innerHeight)];
      const width = Math.min(wide - 16, Math.max(300, Math.min(460, field.width)));
      const below = high - field.bottom - 14, above = field.top - 14;
      const under = below >= 240 || below >= above;
      Object.assign(el.style, {
        width: `${width}px`, left: `${Math.max(8, Math.min(wide - width - 8, field.left))}px`, maxHeight: `${Math.max(90, Math.min(320, under ? below : above))}px`,
        top: under ? `${field.bottom + 6}px` : "auto", bottom: under ? "auto" : `${innerHeight - field.top + 6}px`,
      });
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [on, count]);
  return createPortal(
    // The field keeps the focus, and nothing here reaches the map.
    <div className="slash" ref={list} onMouseDown={(event) => { event.preventDefault(); stop(event); }} onPointerDown={stop} onPointerUp={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop}>
      <div id={id} role="listbox" aria-label={label}>
        {children}
      </div>
      {!count && <p role="status">{empty}</p>}
    </div>,
    document.body,
  );
}
function SlashList({ id, box, found, loading, typed, on, point, pick }: { id: string; box: RefObject<HTMLTextAreaElement | null>; found: SkillInfo[]; loading: boolean; typed: string; on: number; point: (at: number) => void; pick: (skill: SkillInfo) => void }) {
  return (
    <Offers id={id} box={box} label="Skills" on={on} count={found.length} empty={loading ? "Looking for skills…" : typed ? "No skill has this name. It is sent as ordinary text." : "There are no skills yet. Settings, Skills says where they are looked for."}>
      {found.map((one, index) => (
        <button type="button" key={one.name} id={`${id}-${index}`} role="option" tabIndex={-1} aria-selected={index === on} title={one.description}
          onPointerMove={(event) => { if (event.pointerType !== "touch") point(index); }} onClick={() => pick(one)}>
          <span><b>/{one.name}</b><em>{one.from === "project" ? "project" : "your own"}</em></span><small>{one.description}</small>
        </button>
      ))}
    </Offers>
  );
}

const BROKEN = "Cannot be used";
/** The skills of one folder, with one tick for all of them. Half on: the first press switches the rest on. */
function Place({ place, list, open, toggle, set }: { place: string; list: SkillInfo[]; open: boolean; toggle(): void; set(name: string | string[], on: boolean): void }) {
  const box = useRef<HTMLInputElement>(null);
  const on = list.filter((one) => one.on).length;
  useEffect(() => { box.current!.indeterminate = on > 0 && on < list.length; }, [on, list.length]);
  return (
    <div className="place">
      <div className="all">
        <input ref={box} type="checkbox" checked={on === list.length} onChange={() => set(list.map((one) => one.name), on < list.length)} aria-label={`All in ${place}`} title={on === list.length ? "Switch all of these off" : "Switch all of these on"} />
        <button type="button" aria-expanded={open} onClick={toggle}><Icon name="chev" /><code>{place}</code><small>{on} of {list.length} on</small></button>
      </div>
      {open && list.map((one) => <label key={one.name}><input type="checkbox" checked={one.on} onChange={() => set(one.name, !one.on)} /><span><b>{one.name}</b><small className="says" title={one.description}>{one.description}</small></span></label>)}
    </div>
  );
}

/** Which skills there are, and which of them agents are told about. */
export function SkillSettings() {
  const [state, setState] = useState<SkillsState>();
  const [error, setError] = useState<string>();
  const [words, setWords] = useState("");
  /** The folders that the user opened or closed. */
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  const here = useRef(address()).current;
  const take = (work: Promise<SkillsState>) => work.then((state) => { setState(state); setError(undefined); }, (error) => setError(messageOf(error)));
  useEffect(() => void take(get(here)), []);
  const all = state?.skills ?? [];
  const seen = all.filter((one) => `${one.name} ${one.description}`.toLowerCase().includes(words.trim().toLowerCase()));
  const groups = [
    { title: "In this project", list: seen.filter((one) => !one.problem && one.from === "project") },
    { title: "Your own", list: seen.filter((one) => !one.problem && one.from === "personal") },
    { title: BROKEN, list: seen.filter((one) => one.problem) },
  ];
  return (
    <div className="skills">
      <h2>Skills</h2>
      <p>A skill is a folder with instructions for one kind of work. Agents know the name and description of those that are on here, and read the rest when a task needs it. Type / at the start of a question to use any of them, also one that is off. A skill gives no rights: you are asked as always.</p>
      <p>They are looked for in <code>.agents/skills</code> and <code>.claude/skills</code>, in the project and in your home folder. Your own, from the home folder, are listed below: they are off until you tick them, and then on for all projects.</p>
      {error && <p className="err" role="alert">{error}</p>}
      {!state && !error && <p>Loading…</p>}
      {state && !all.length && <p>None were found.</p>}
      {all.length > 8 && <input type="search" name="find-skill" value={words} onChange={(event) => setWords(event.target.value)} placeholder={`Find among ${all.length}`} aria-label="Find a skill" autoComplete="off" />}
      {!!state?.told && <p className="told">Those that are on take {state.told.toLocaleString("en")} characters of every new conversation. At {state.most.toLocaleString("en")}, their descriptions are cut shorter.</p>}
      {groups.map(({ title, list }) => list.length > 0 && (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          {title === BROKEN
            ? list.map((one) => <p key={`${one.place}/${one.name}`} className="bad"><b>{one.name}</b><small>{one.problem}</small><small className="whence">{one.place}</small></p>)
            : [...Map.groupBy(list, (one) => one.place)].map(([place, some]) => {
              // What was searched for shows at once. Otherwise a long list starts closed.
              const key = `${title} ${place}`, open = !!words.trim() || (turned[key] ?? all.length <= 8);
              return <Place key={key} place={place} list={some} open={open} toggle={() => setTurned({ ...turned, [key]: !open })} set={(name, on) => void take(post(here, { name, from: some[0]!.from, on }))} />;
            })}
        </section>
      ))}
      {all.length > 0 && !seen.length && <p>None with these words.</p>}
    </div>
  );
}
