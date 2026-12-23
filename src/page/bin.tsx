import { useState } from "react";
import type { ConversationInfo, Item } from "../shared.ts";
import { messageOf } from "./api.ts";
import { useCommands } from "./commands.ts";
import { nameOf } from "./model.ts";
import { Icon } from "./parts.tsx";
import { Sheet } from "./picker.tsx";

/** What was removed from this project: to bring back, or to be rid of. Files go to the computer's own Trash, never away at once. */
export function Bin({ tabs, conversations, items, restoreTab, restoreItem, empty, close }: {
  tabs: { id: string; name: string }[];
  conversations: ConversationInfo[];
  items: Item[];
  restoreTab(id: string): void;
  restoreItem(id: string): void;
  /** Takes these boxes away for good, one after the other. */
  empty(ids: string[]): Promise<void>;
  close(): void;
}) {
  const act = useCommands();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (ids: string[]) => {
    setBusy(true);
    setError(undefined);
    await empty(ids).catch((error) => setError(messageOf(error)));
    setBusy(false);
    setSure(false);
  };
  const files = items.filter((item) => item.own && item.path).length;
  const restore = (run: () => void) => <button className="chip" disabled={busy} onClick={run}>Restore</button>;
  return (
    <Sheet title="Bin" close={close}>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="binned">
        {items.length > 0 && <section><b>Boxes</b>
          {items.map((item) => (
            <div key={item.id}><span title={item.title}>{item.title}</span>{restore(() => restoreItem(item.id))}
              <button className="ib" disabled={busy} onClick={() => void run([item.id])} aria-label={`Take ${item.title} out of the bin for good`} title={item.own && item.path ? "Move its file to the Trash" : "Take it out of the bin for good"}><Icon name="trash" /></button></div>
          ))}
        </section>}
        {conversations.length > 0 && <section><b>Conversations</b>{conversations.map((one) => <div key={one.id}><span title={nameOf(one)}>{nameOf(one)}</span>{restore(() => act.restore([one.id]))}</div>)}</section>}
        {tabs.length > 0 && <section><b>Canvases</b>{tabs.map((one) => <div key={one.id}><span title={one.name}>{one.name}</span>{restore(() => restoreTab(one.id))}</div>)}</section>}
        {items.length + conversations.length + tabs.length === 0 && <p>The bin is empty.</p>}
      </div>
      {items.length > 0 && (sure
        ? <div className="acts"><span>{files ? `${files === 1 ? "1 file goes" : `${files} files go`} to the Trash of this Mac. ` : ""}The {items.length === 1 ? "box" : `${items.length} boxes`} cannot be restored here after this.</span>
            <button className="chip pri" disabled={busy} autoFocus onClick={() => void run(items.map((item) => item.id))}>{busy ? "Emptying…" : "Empty"}</button><button className="chip" disabled={busy} onClick={() => setSure(false)}>Cancel</button></div>
        : <div className="acts"><button className="chip" onClick={() => setSure(true)}>Empty the boxes…</button></div>)}
    </Sheet>
  );
}
