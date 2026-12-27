import { useState } from "react";
import type { ConversationInfo, Item } from "../shared.ts";
import { messageOf } from "./api.ts";
import { useCommands } from "./commands.ts";
import { nameOf } from "./model.ts";
import { Icon } from "./parts.tsx";
import { Sheet } from "./picker.tsx";

/** Empties the bin from the menu. The second press is the yes, because conversations cannot be brought back. */
export function EmptyBin({ files, trash, empty }: { files: boolean; trash: boolean; empty(): Promise<void> }) {
  const [now, setNow] = useState<"" | "sure" | "busy">("");
  // A double click is not a yes.
  const press = (event: React.MouseEvent) => {
    if (event.detail > 1) return;
    if (!now) return setNow("sure");
    setNow("busy");
    void empty().finally(() => setNow(""));
  };
  return <button className={now && "sure"} disabled={now === "busy"} onClick={press} onBlur={() => now === "sure" && setNow("")} title={`${files && trash ? "Files go to the Trash of this Mac. The rest" : files ? "Files are deleted. What is in it" : "What is in it"} cannot be restored after this`}>{now === "busy" ? "Emptying…" : now ? "Empty permanently?" : "Empty"}</button>;
}

/** What was removed from this project: to bring back, or to be rid of. Files go to the computer's own Trash. Where there is none they are deleted, and only after a second press. */
export function Bin({ trash, tabs, conversations, items, restoreTab, restoreItem, empty, close }: {
  trash: boolean;
  tabs: { id: string; name: string }[];
  conversations: ConversationInfo[];
  items: Item[];
  restoreTab(id: string): void;
  restoreItem(id: string): void;
  /** Takes these away for good. */
  empty(items: string[], conversations: string[]): Promise<void>;
  close(): void;
}) {
  const act = useCommands();
  const [sure, setSure] = useState(false);
  /** The box whose file goes with the next press. */
  const [last, setLast] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (boxes: string[], talks: string[]) => {
    setBusy(true);
    setError(undefined);
    await empty(boxes, talks).catch((error) => setError(messageOf(error)));
    setBusy(false);
    setSure(false);
  };
  const files = items.filter((item) => item.own && item.path).length;
  const many = (count: number, one: string, more: string) => (count ? [`${count} ${count === 1 ? one : more}`] : []);
  const what = [...many(items.length, "box", "boxes"), ...many(conversations.length, "conversation", "conversations")].join(" and ");
  const away = (name: string, title: string, boxes: string[], talks: string[]) => (
    <button className="ib" disabled={busy} onClick={() => void run(boxes, talks)} aria-label={`Take ${name} out of the bin permanently`} title={title}><Icon name="trash" /></button>
  );
  const restore = (run: () => void) => <button className="chip" disabled={busy} onClick={run}>Restore</button>;
  return (
    <Sheet title="Bin" close={close}>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="binned">
        {items.length > 0 && <section><b>Boxes</b>
          {items.map((item) => (
            <div key={item.id}><span title={item.title}>{item.title}</span>{restore(() => restoreItem(item.id))}
              {item.own && item.path && !trash
                ? <button className={last === item.id ? "chip sure" : "ib"} disabled={busy} onClick={(event) => { if (event.detail > 1) return; if (last !== item.id) return setLast(item.id); setLast(""); void run([item.id], []); }} onBlur={() => setLast("")}
                    aria-label={last === item.id ? `Delete the file of ${item.title} permanently` : `Delete ${item.title}`} title="Delete its file">{last === item.id ? "Delete permanently?" : <Icon name="trash" />}</button>
                : away(item.title, item.own && item.path ? "Move its file to the Trash" : "Take it out of the bin permanently", [item.id], [])}</div>
          ))}
        </section>}
        {conversations.length > 0 && <section><b>Conversations</b>{conversations.map((one) => <div key={one.id}><span title={nameOf(one)}>{nameOf(one)}</span>{restore(() => act.restore([one.id]))}
          {away(nameOf(one), "Take it out of the bin permanently, with its branches that are here", [], [one.id])}</div>)}</section>}
        {tabs.length > 0 && <section><b>Canvases</b>{tabs.map((one) => <div key={one.id}><span title={one.name}>{one.name}</span>{restore(() => restoreTab(one.id))}</div>)}</section>}
        {items.length + conversations.length + tabs.length === 0 && <p>The bin is empty.</p>}
      </div>
      {what && (sure
        ? <div className="acts"><span>{files ? (trash ? `${files === 1 ? "1 file goes" : `${files} files go`} to the Trash of this Mac. ` : `${files === 1 ? "1 file is" : `${files} files are`} deleted. `) : ""}After this, {what} cannot be restored here.</span>
            <button className="chip pri" disabled={busy} autoFocus onClick={() => void run(items.map((item) => item.id), conversations.map((one) => one.id))}>{busy ? "Emptying…" : "Empty"}</button><button className="chip" disabled={busy} onClick={() => setSure(false)}>Cancel</button></div>
        : <div className="acts"><button className="chip" onClick={() => setSure(true)}>Empty the bin…</button></div>)}
    </Sheet>
  );
}
