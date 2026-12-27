import { useContext, useEffect, useRef } from "react";
import { previewsBy } from "../plugin-state.ts";
import type { Item } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { useItems } from "./item.tsx";
import { useFile } from "./item-file.ts";
import { showsFirst, unreadWith } from "./links.ts";
import { hostOf, PluginsContext } from "./plugin.tsx";

/** In the row of a link that nobody read. What an agent put here waits for this press, because opening an address tells its site what stands in it. `look`: shows the addresses first. */
export function PreviewButton({ item, look }: { item: Item; look: (ids: string[]) => void }) {
  const act = useCommands();
  const viewing = useViewing();
  const wanted = useContext(PluginsContext).some(previewsBy);
  const items = useItems();
  const { reading } = item;
  if (reading && !reading.problem) return <small className="pvw" role="status">Loading preview…</small>;
  if (viewing || !wanted) return null;
  const press = () => {
    const links = unreadWith(item, items.values());
    if (showsFirst(links)) look(links.map(({ id }) => id));
    else act.readItem(item.id);
  };
  return <button className={`pvw ${reading ? "again" : ""}`} onClick={press} title={reading?.problem ?? "Opens this page once, for a small preview and its text"}>{reading ? "Try again" : "Preview"}</button>;
}

/** The whole addresses, before they are opened. The list stays as it was shown, so that nothing is opened that came later. */
export function PreviewLook({ ids, close }: { ids: string[]; close: () => void }) {
  const act = useCommands();
  const items = useItems();
  const links = ids.flatMap((id) => { const item = items.get(id); return item && !item.removed ? [item] : []; });
  const box = useRef<HTMLDivElement>(null);
  // Not on a button: a key that is still held would press it before anybody looked.
  useEffect(() => box.current!.focus({ preventScroll: true }), []);
  const run = (some: Item[]) => { for (const { id } of some) act.readItem(id); close(); };
  return (
    <div className="pvl" ref={box} role="group" tabIndex={-1} aria-label="Addresses to open" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <ul tabIndex={0} aria-label="The whole addresses">{links.map(({ id, text }) => <li key={id}>{text}</li>)}</ul>
      <div className="acts">
        <button className="chip pri" onClick={() => run(links)}>{links.length > 1 ? `Preview all ${links.length}` : "Preview"}</button>
        {links.length > 1 && <button className="chip" onClick={() => run(links.slice(0, 1))}>Only this</button>}
        <button className="chip" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

/** Where a link leads, whatever its words say. */
function To({ address, children }: { address: string; children: React.ReactNode }) {
  return <a href={address} target="_blank" rel="noopener noreferrer" title={address}>{children}</a>;
}

/** The address of a box in one line. The site is always whole, because it says where the link leads. The rest is cut, and shown when it is pointed at. */
export function Address({ address }: { address: string }) {
  const host = hostOf(address);
  const rest = address.slice(address.indexOf("//") + 2).replace(/^[^/?#]*/, "").replace(/^\/$/, "");
  return <a className="addr" href={address} target="_blank" rel="noopener noreferrer" title={address}><span>{host || address}</span>{host && rest && <span>{rest}</span>}</a>;
}

/** So much of a title fits in the head of a box. A longer one is cut there, so the card has it too. */
const FITS = 30;

/** What a plugin found behind a link. All of it is only words, and the address below it comes from the box and not from the card. */
export function LinkCard({ item, large = false }: { item: Item; large?: boolean }) {
  const { title, subtitle, facts, summary, picture, page } = item.card!;
  // The words are those of the page that it led to in the end.
  const elsewhere = page && page !== hostOf(item.text)?.replace(/^www\./, "") ? page : undefined;
  // The box has its own address already.
  const links = item.card!.links.filter((one) => one.address !== item.text);
  const { address } = useFile(picture);
  return (
    <div className={`lcard ${page ? "page" : ""} ${large ? "large" : title === item.title && title.length <= FITS ? "same" : ""}`} data-passage={item.id}>
      <div className="lc1">
        {address && <img src={address} alt="" draggable={false} />}
        <div>
          <b>{title}</b>
          {subtitle && <p>{subtitle}</p>}
          {facts.length > 0 && <dl>{facts.map(({ label, value }, at) => <div key={at}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
        </div>
      </div>
      {summary && <p className="lc2">{summary}</p>}
      {links.length > 0 && <ul>{links.map(({ label, address }, at) => <li key={at}><To address={address}>{label}</To> <small>{hostOf(address)}</small></li>)}</ul>}
      <p className="lc3">{large ? <To address={item.text}>{item.text}</To> : <Address address={item.text} />}{elsewhere && <small>Leads to {elsewhere}</small>}</p>
    </div>
  );
}
