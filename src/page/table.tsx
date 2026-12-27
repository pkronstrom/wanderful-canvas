import { useMemo, useRef, useState } from "react";
import type { Item } from "../shared.ts";
import { Icon } from "./parts.tsx";
import { useViewing } from "./commands.ts";
import { numbersIn, readTable, sorted, type Table, textOfRows, ticksOf, timesIn } from "./table.ts";

export const isTable = (item: Item) => item.kind === "file" && item.gives !== "name" && (/\.(csv|tsv|tab)$/i.test(item.title) || /^text\/(csv|tab-separated-values)/i.test(item.file!.mime));
export const useTable = (item: Item, text: string | undefined) => useMemo(() => (text !== undefined && isTable(item) ? readTable(text, /\.(tsv|tab)$/i.test(item.title)) : undefined), [item.title, item.file?.hash, text]);

/** Asks for the small form with a question about these words from a box. `rows`: they stand for themselves, so the whole file does not go along. */
export type AskAbout = { item: string; quote: string; box: DOMRect; rows: true };

const STEP = 200;
/** More than this would drown the question. */
const MOST = 20_000;

/** The first rows, in a box on the map. */
export function FewRows({ table, more }: { table: Table; more: React.ReactNode }) {
  const right = useMemo(() => table.head.map((_, column) => !!numbersIn(table, column)), [table]);
  return (
    <>
      <div className="tb few"><table><thead><tr>{table.head.map((name, at) => <th key={at} className={right[at] ? "num" : undefined}>{name}</th>)}</tr></thead>
        <tbody>{table.rows.slice(0, 6).map((row, at) => <tr key={at}>{row.map((cell, column) => <td key={column} className={right[column] ? "num" : undefined}>{cell}</td>)}</tr>)}</tbody></table></div>
      <p className="what">{table.rows.length.toLocaleString()} rows. {more}</p>
    </>
  );
}

/** A whole table: sort by a column, draw one, and ask about some rows. */
export function WholeTable({ item, table, plain }: { item: Item; table: Table; plain: () => void }) {
  const [by, setBy] = useState<{ column: number; down: boolean }>();
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [shown, setShown] = useState(STEP);
  const [chart, setChart] = useState(false);
  const last = useRef<number>(undefined);
  const numeric = useMemo(() => table.head.map((_, column) => !!numbersIn(table, column)), [table]);
  const order = useMemo(() => sorted(table, by), [table, by]);
  const picked = order.filter((at) => chosen.has(at));
  const quote = useMemo(() => textOfRows(table, picked), [table, picked.join()]);
  const choose = (place: number, on: boolean, range: boolean) => {
    const from = range && last.current !== undefined ? last.current : place;
    const next = new Set(chosen);
    for (const at of order.slice(Math.min(from, place), Math.max(from, place) + 1)) on ? next.add(at) : next.delete(at);
    last.current = place;
    setChosen(next);
  };
  const viewing = useViewing();
  const ask = (event: React.MouseEvent) => {
    const detail: AskAbout = { item: item.id, quote, box: event.currentTarget.getBoundingClientRect(), rows: true };
    dispatchEvent(new CustomEvent("ask-about", { detail }));
  };
  return (
    <div className="tw">
      <div className="tt">
        <span>{table.rows.length.toLocaleString()} rows</span>
        {numeric.some(Boolean) && <button className="chip" aria-pressed={chart} onClick={() => setChart(!chart)}>Chart</button>}
        <button className="chip" onClick={plain}>As text</button>
        {!viewing && (picked.length > 0
          ? <><button className="chip go1" disabled={quote.length > MOST} title={quote.length > MOST ? "Too many to ask about at once. Attach the file instead" : undefined} onClick={ask}><Icon name="chat" />Ask about {picked.length === 1 ? "this row" : `these ${picked.length} rows`}</button><button className="lk" onClick={() => setChosen(new Set())}>Clear</button></>
          : <span className="what">Select rows to ask about them</span>)}
      </div>
      {chart && <Chart table={table} order={order} numeric={numeric} />}
      <div className="tb">
        <table>
          <thead><tr><th className="tick"><span className="hid">Choose</span></th>{table.head.map((name, column) => (
            <th key={column} className={numeric[column] ? "num" : undefined} aria-sort={by?.column === column ? (by.down ? "descending" : "ascending") : undefined}>
              <button onClick={() => { last.current = undefined; setBy(by?.column !== column ? { column, down: false } : by.down ? undefined : { column, down: true }); }} title="Sort by this column">{name}<i aria-hidden>{by?.column === column ? (by.down ? "↓" : "↑") : "↕"}</i></button>
            </th>
          ))}</tr></thead>
          <tbody>{order.slice(0, shown).map((at, place) => (
            <tr key={at} aria-selected={chosen.has(at)}>
              <td className="tick"><label><input type="checkbox" checked={chosen.has(at)} aria-label={`Row ${at + 1}, ${table.rows[at]![0]}`} onChange={() => {}} onClick={(event) => choose(place, event.currentTarget.checked, event.shiftKey)} /></label></td>
              {table.rows[at]!.map((cell, column) => <td key={column} className={numeric[column] ? "num" : undefined}>{cell}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {order.length > shown && <button className="chip" onClick={() => setShown(shown + STEP)}>Show {Math.min(STEP, order.length - shown)} more</button>}
    </div>
  );
}

const BARS = 30;
/** One column of numbers: a line over dates, otherwise a bar for each row in the order of the table. */
function Chart({ table, order, numeric }: { table: Table; order: number[]; numeric: boolean[] }) {
  const words = numeric.flatMap((is, column) => (is ? [] : [column]));
  const dated = table.head.findIndex((_, column) => !!timesIn(table, column));
  const numbers = numeric.flatMap((is, column) => (is && column !== dated ? [column] : []));
  const [of, setOf] = useState(numbers[0] ?? numeric.indexOf(true));
  const [along, setAlong] = useState(dated >= 0 ? dated : (words[0] ?? 0));
  const values = useMemo(() => numbersIn(table, of) ?? [], [table, of]);
  const times = useMemo(() => timesIn(table, along), [table, along]);
  const rows = order.filter((at) => values[at] !== undefined);
  const pick = (name: string, value: number, set: (column: number) => void, columns: number[]) => (
    <label>{name} <select value={value} onChange={(event) => set(Number(event.target.value))}>{columns.map((column) => <option key={column} value={column}>{table.head[column]}</option>)}</select></label>
  );
  return (
    <figure className="ch" aria-label={`${table.head[of]} by ${table.head[along]}`}>
      <figcaption>{pick("Show", of, setOf, numeric.flatMap((is, column) => (is ? [column] : [])))}{pick("by", along, setAlong, table.head.map((_, column) => column))}</figcaption>
      {times ? <Line table={table} of={of} along={along} points={rows.map((at) => ({ at, x: times[at]!, y: values[at]! })).sort((a, b) => a.x - b.x)} />
        : <Bars rows={rows.slice(0, BARS).map((at) => ({ at, name: table.rows[at]![along]!, text: table.rows[at]![of]!, value: values[at]! }))} />}
      {!times && rows.length > BARS && <p className="what">The first {BARS} of {rows.length.toLocaleString()} rows, in the order of the table.</p>}
    </figure>
  );
}

function Bars({ rows }: { rows: { at: number; name: string; text: string; value: number }[] }) {
  const low = Math.min(0, ...rows.map((row) => row.value));
  const all = Math.max(0, ...rows.map((row) => row.value)) - low || 1;
  const part = (value: number) => `${(value / all) * 100}%`;
  return (
    <div className="bars">{rows.map(({ at, name, text, value }) => (
      <div key={at} title={`${name}: ${text}`}><span>{name}</span><div><i className={value < 0 ? "neg" : undefined} style={{ left: part(Math.min(0, value) - low), width: part(Math.abs(value)) }} /></div><b>{text}</b></div>
    ))}</div>
  );
}

function Line({ table, of, along, points }: { table: Table; of: number; along: number; points: { at: number; x: number; y: number }[] }) {
  const [on, setOn] = useState<number>();
  const ys = points.map((point) => point.y);
  const ticks = ticksOf(Math.min(...ys), Math.max(...ys));
  const [low, high] = [ticks[0]!, ticks.at(-1)!];
  const [from, to] = [points[0]!.x, points.at(-1)!.x];
  const left = (x: number) => ((x - from) / (to - from || 1)) * 100;
  const top = (y: number) => 100 - ((y - low) / (high - low)) * 100;
  const near = (event: React.PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = from + ((event.clientX - box.left) / box.width) * (to - from);
    setOn(points.reduce((best, point, at) => (Math.abs(point.x - x) < Math.abs(points[best]!.x - x) ? at : best), 0));
  };
  const point = on === undefined ? undefined : points[on];
  const cell = (at: number, column: number) => table.rows[at]![column];
  return (
    <div className="line">
      <div className="ys" aria-hidden>{ticks.map((tick) => <span key={tick} style={{ top: `${top(tick)}%` }}>{tick.toLocaleString()}</span>)}</div>
      <div className="plot" tabIndex={0} role="img" aria-label={`${table.head[of]} from ${cell(points[0]!.at, along)} to ${cell(points.at(-1)!.at, along)}. ${point ? `${cell(point.at, along)}: ${cell(point.at, of)}` : "Arrow keys go through the points"}`}
        onPointerMove={near} onPointerDown={near} onPointerLeave={() => setOn(undefined)} onBlur={() => setOn(undefined)}
        onKeyDown={(event) => { const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0; if (!by) return; event.preventDefault(); setOn(Math.max(0, Math.min(points.length - 1, on === undefined ? 0 : on + by))); }}>
        {ticks.map((tick) => <i key={tick} className="grid" style={{ top: `${top(tick)}%` }} />)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><polyline points={points.map(({ x, y }) => `${left(x)},${top(y)}`).join(" ")} vectorEffect="non-scaling-stroke" /></svg>
        {point && <><i className="cross" style={{ left: `${left(point.x)}%` }} /><i className="dot" style={{ left: `${left(point.x)}%`, top: `${top(point.y)}%` }} />
          <span className="tip" style={left(point.x) > 50 ? { right: `${100 - left(point.x)}%` } : { left: `${left(point.x)}%` }}><b>{cell(point.at, of)}</b> {cell(point.at, along)}</span></>}
      </div>
      <div className="xs" aria-hidden><span>{cell(points[0]!.at, along)}</span><span>{cell(points.at(-1)!.at, along)}</span></div>
    </div>
  );
}
