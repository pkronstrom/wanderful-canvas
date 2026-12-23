import type { Item } from "../shared.ts";
import { hostOf } from "./plugin.tsx";
import { useFile } from "./item-file.ts";

/** Where a link leads, whatever its words say. */
function To({ address, children }: { address: string; children: React.ReactNode }) {
  return <a href={address} target="_blank" rel="noopener noreferrer" title={address}>{children}</a>;
}

/** So much of a title fits in the head of a box. A longer one is cut there, so the card has it too. */
const FITS = 30;

/** What a plugin found behind a link. All of it is only words, and the address below it comes from the box and not from the card. */
export function LinkCard({ item, large = false }: { item: Item; large?: boolean }) {
  const { title, subtitle, facts, summary, links, picture } = item.card!;
  const { address } = useFile(picture);
  return (
    <div className={`lcard ${large ? "large" : title === item.title && title.length <= FITS ? "same" : ""}`} data-passage={item.id}>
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
      <p className="lc3"><To address={item.text}>{item.text}</To></p>
    </div>
  );
}
