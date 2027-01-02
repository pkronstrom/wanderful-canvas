import { isBareLink, startsOpen } from "./links.ts";
import { chosenIn } from "../amount.ts";
import { answerOf, type Copy, copiesOf, referenceTo, referenceToItem, wholeOf } from "./copy.ts";
import { wordsHeight } from "./tall.tsx";
import { type PointerEvent as ReactPointer, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { lasts, pathOf } from "../path.ts";
import { addressOf, targetText } from "../ref-link.ts";
import { type Frame, TINTS, type Tint } from "../shared.ts";
import type { Badges, ConversationInfo, Exchange, MapState, Mark, NodeLayout, PluginInfo, Relation } from "../shared.ts";
import { messageOf, SignedOut } from "./api.ts";
import { type Command, commandsOf } from "./find.ts";
import { newName } from "./tabs.tsx";
import { type Choice, Menu, type MenuAt } from "./menu.tsx";
import { useCommands, useViewing } from "./commands.ts";
import { FrameArea } from "./frame.tsx";
import { useArrivals } from "./arrive.ts";
import { keptNote, Marks, noteAt, NoteWindow, type OpenNote, Painter, type Pins } from "./marks.tsx";
import { type Paint, PEN } from "./paint-bar.tsx";
import { COLOURS } from "./strokes.ts";
import { align, apart, type Area, around, atCorner, begins, belongs, besidePin, type Box, clear, COLUMN, covers, fits, GRID, grouped, holds, inBand, isBackground, isOn, ITEM_WIDTH, landing, nearest, organize, piled, place, putDown, type Rect, restack, route, settle, shift, snapped, spread, stack, toGrid, WIDTH, widthIn, wire, zIndexOf } from "./layout.ts";
import { ON_A_MAC, ownLines, usePeek } from "./bare.ts";
import { pastedRef, RefsContext, shortly } from "./refs.ts";
import { huesOf, nameOf, parentOf, useByConversation, useStable } from "./model.ts";
import { type Look, TOUCH } from "./look.ts";
import { type Blank, BlankNode, BlankReader, Node } from "./node.tsx";
import { Icon } from "./parts.tsx";
import { type Pulled, pulledFrom, pulledIn } from "./pulled.ts";
import { useLinked, useUses } from "./refs.ts";
import { linksIn, makeOf, type Piece, piecesOf } from "./incoming.ts";
import { videoOf } from "../video.ts";
import { isSketch, newSketch } from "./sketch.tsx";
import { plainChoice, PluginsContext } from "./plugin.tsx";
import { EdgeDot, type Side } from "./edge-dot.tsx";
import { canOpen } from "./found.tsx";
import { FromFolder } from "./place.tsx";
import { useKeptPlaces } from "./places.ts";
import { wheelOwner } from "./wheel.ts";
import { textChoice } from "./found.tsx";
import { useService } from "./services.tsx";
import { canHearAgain } from "./sound.tsx";
import { DueContext, ItemNode, PickFiles } from "./item.tsx";

type Camera = { x: number; y: number; z: number };
type Drag =
  | { type: "pan"; x: number; y: number; from: Camera }
  | { type: "pinch" }
  /** `along`: the other chosen boxes, which move too. */
  | { type: "node"; id: string; x: number; y: number; from: Rect; to: Rect; along: string[]; /** The frames and columns that were chosen with them. */ areas: string[] }
  /** A titled area. `along`: the boxes in it, and `inner` the areas in it, which move too. `size`: only its corner is moved. */
  | { type: "area"; id: string; x: number; y: number; from: Rect; to: Rect; along: string[]; inner: string[]; size: boolean }
  /** A band drawn around boxes, to choose them. `before`: what was chosen already. */
  | { type: "band"; x: number; y: number; from: { x: number; y: number }; to: { x: number; y: number }; before: ReadonlySet<string> }
  | { type: "size"; id: string; x: number; y: number; from: Rect; to: Rect }
  | { type: "link"; id: string; exchange?: string; x: number; y: number; from: { x: number; y: number } };
/** The dot in the middle of a box's edge, to go on from there. Without an exchange it is on an item. */
type Port = { id: string; exchange?: string };

const EMPTY: Exchange[] = [];
const MAX_AT_ONCE = 20;
/** The least zoom at which words can be written: a field then has letters of 12 pixels. */
const READABLE = 0.75;
const SUMMARISE = "Look over the whole canvas and open what matters. Then tell me briefly: what this is about, what has been decided, what is still open or waiting for me, and where conversations disagree. Name the conversations you mean.";
const stored = <T,>(key: string): T | undefined => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
};
const escape = (id: string) => CSS.escape(id);

export function MapView({ tab, first, state, whole, active, setActive, fail, goal, covered: reading, showContext, colours, snap, grid, history, theme, plain, bare, offers }: {
  tab: string;
  /** The canvas from before there were tabs. Its view and drafts were kept for the project. */
  first: boolean;
  state: MapState;
  /** With what is on the other canvases. */
  whole: MapState;
  active: string;
  /** Without an id, nothing is chosen. */
  setActive: (id?: string) => void;
  /** Shows an error, or without one takes the last one away. */
  fail: (error?: unknown) => void;
  /** A conversation to bring into view. A new object asks again. */
  goal?: { id: string; calm?: boolean; /** Comes near enough to read it. Also for frames and lines. */ near?: boolean; /** One answer of it to show. */ answer?: string };
  covered: boolean;
  showContext: boolean;
  colours: boolean;
  theme: Look["theme"];
  /** Boxes without a title bar, but with a ground of their own. */
  plain: boolean;
  /** Only what is in the boxes, without frames and lines. */
  bare: boolean;
  /** Boxes that are moved, sized or added line up with the grid. */
  snap: boolean;
  /** How large the squares of the grid are. */
  grid: number;
  history: { undo?: () => void; redo?: () => void };
  /** Gives what can be done with the chosen box and the canvas, for the search field. */
  offers: React.RefObject<() => Command[]>;
}) {
  const act = useCommands();
  const named = useLinked();
  /** The boxes of this canvas on others. */
  const above = useUses(tab);
  const { service } = useService();
  const due = useContext(DueContext);
  const project = state.project.id;
  /** Both show the controls of a box only when they are wanted, and beside it, so nothing shifts. */
  const calm = theme === "hidden" || plain || bare;
  const peek = usePeek(bare);
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const leaving = useRef<HTMLDivElement>(null);
  useArrivals(world, leaving);
  useKeptPlaces(world);
  const cam = useRef<Camera>([stored<Camera>(`camera:${tab}`), first ? stored<Camera>(`camera:${project}`) : undefined].find((one) => one && one.z > 0 && Number.isFinite(one.x) && Number.isFinite(one.y)) ?? { x: 0, y: 0, z: 0 });
  const [sizes, setSizes] = useState<ReadonlyMap<string, { w: number; h: number }>>(new Map());
  /** The draft that is open over the whole map. */
  const [large, setLarge] = useState<string>();
  const [closings, setClosings] = useState(0);
  const [blanks, setBlanks] = useState<Blank[]>(() => stored<Blank[]>(`blanks:${tab}`) ?? (first ? stored<Blank[]>(`blanks:${project}`) : undefined) ?? []);
  const [drag, setDragState] = useState<Drag>();
  const dragging = useRef<Drag>(undefined);
  const [pointedPort, setPort] = useState<Port>();
  /** Boxes chosen together, with Shift. */
  const [group, setGroup] = useState<ReadonlySet<string>>(new Set());
  /** The frames and columns that are chosen as a whole, for as long as `of` is what is chosen. */
  const [taken, setTaken] = useState<{ of: ReadonlySet<string>; ids: string[] }>();
  const chosenAreas = taken?.of === group ? taken.ids : [];
  const chooseWith = (ids: ReadonlySet<string>, areas: string[]) => { setGroup(ids); setTaken({ of: ids, ids: areas }); };
  /** The node the pointer is on. */
  const [pointed, setPointed] = useState<string>();
  const [pointer, setPointer] = useState<{ x: number; y: number }>();
  const [scrolled, setScrolled] = useState(0);
  const setDrag = (next: Drag | undefined) => setDragState((dragging.current = next));

  useEffect(() => localStorage.setItem(`blanks:${tab}`, JSON.stringify(blanks)), [blanks, tab]);

  // ---- what is on the map
  const conversations = state.conversations.filter((item) => !item.removed);
  const items = state.items.filter((item) => !item.removed);
  const own = useByConversation(state.exchanges);
  const layouts = useMemo(() => new Map(state.layout.map((node) => [node.id, node])), [state.layout]);
  const branchList = conversations.filter((item) => item.from);
  const branches = useStable(
    branchList.reduce((all, item) => all.set(item.from!.exchange, [...(all.get(item.from!.exchange) ?? []), item]), new Map<string, ConversationInfo[]>()),
    branchList.map((item) => `${item.id} ${item.name}`).join(),
  );
  const talk = conversations.some((item) => item.id === active);
  // For a box that an answer made: the way to that answer.
  const madeIn = state.exchanges.find((one) => one.id === items.find((item) => item.id === active)?.madeBy);
  const way = talk ? pathOf(active, whole.conversations, whole.exchanges)
    : madeIn && conversations.some((item) => item.id === madeIn.conversationId) ? pathOf(madeIn.conversationId, whole.conversations, whole.exchanges).filter((one) => one.conversationId !== madeIn.conversationId || one.number <= madeIn.number) : [];
  const path = showContext ? way : [];
  const known = useStable(new Set(path.map((item) => item.id)), path.map((item) => item.id).join());
  const litNodes = useStable(new Set(path.map((item) => item.conversationId)), path.map((item) => item.conversationId).join());
  const wayNodes = new Set(way.map((item) => item.conversationId));
  const litItems = new Set(path.length || showContext ? [...path.flatMap((item) => item.used?.map((one) => one.id) ?? []), ...items.filter((item) => item.attached.includes(active)).map((item) => item.id)] : []);
  // What came from the same conversation: where that is selected, or one of the boxes that it made.
  const from = talk ? active : madeIn?.conversationId;
  const made = new Set(state.exchanges.filter((one) => one.conversationId === from).map((one) => one.id));
  const kin = new Set(from === undefined ? [] : [from, ...items.filter((item) => item.madeBy && made.has(item.madeBy)).map((item) => item.id)]);
  const structure = state.conversations.map((item) => item.id).join();
  const hues = useMemo(() => (colours ? huesOf(state) : new Map<string, string>()), [colours, structure]);

  const [naming, setNaming] = useState<string>();
  /** The line whose label is being written. */
  const [labelling, setLabelling] = useState<string>();
  const marks = useMemo(() => state.marks.filter((mark) => !mark.removed), [state.marks]);
  const [painting, setPainting] = useState(false);
  const [paint, setPaint] = useState<Paint>({ ...PEN, colour: COLOURS[1]! });
  // Words that were not stored when the page was closed.
  const [note, setNote] = useState<OpenNote | undefined>(() => keptNote(tab, state.marks));
  /** The answer that a question about a comment goes on from, once that has ended. */
  const answerAt = ({ on, look }: Mark): string | undefined => {
    const ended = state.exchanges.filter((one) => one.conversationId === on && one.closed && one.sent);
    return look.exchange ? ended.find((one) => one.id === look.exchange)?.id : ended.at(-1)?.id;
  };
  const [pins, setPins] = useState<Record<string, Pins>>({});
  const foundPins = useCallback((node: string, next: Pins) => setPins((old) => (JSON.stringify(old[node] ?? {}) === JSON.stringify(next) ? old : { ...old, [node]: next })), []);
  const stopPainting = useCallback(() => setPainting(false), []);
  const zoomNow = useCallback(() => cam.current.z, []);
  const frames = state.frames.filter((frame) => !frame.removed);


  // ---- where it is
  const viewing = useViewing();
  const drafts = blanks.filter((blank) => !state.conversations.some((item) => item.id === blank.id) && (!blank.from || blank.here || conversations.some((item) => item.id === ownerOf(blank.from!))));
  // In view mode they are out of sight but still there, with what was chosen and what is on its way.
  const live = viewing ? [] : drafts;
  const covered = reading || live.some((blank) => blank.id === large);
  function ownerOf(exchange: string) {
    return state.exchanges.find((item) => item.id === exchange)?.conversationId;
  }
  const sizeOf = (id: string) => sizes.get(id) ?? { w: state.items.some((item) => item.id === id) ? ITEM_WIDTH : WIDTH, h: 120 };
  const isLocked = (id: string) => layouts.get(id)?.locked === true;
  const columns = new Map(frames.flatMap(({ id, boxes }) => {
    const { x, y, w } = layouts.get(id) ?? {};
    if (!boxes || x === undefined || y === undefined || w === undefined) return [];
    // While its corner is pulled, its boxes follow.
    return [[id, stack({ x, y, w: drag?.type === "area" && drag.size && drag.id === id ? drag.to.w : w }, boxes.filter((one) => items.some((item) => item.id === one)), (one) => sizeOf(one).h)] as const];
  }));
  const areas = new Map(frames.flatMap(({ id }): [string, Area][] => {
    const { x, y, w, h } = layouts.get(id) ?? {};
    return x === undefined || y === undefined || w === undefined || h === undefined ? [] : [[id, columns.get(id)?.area ?? { x, y, w, h }]];
  }));
  const columnAreas = [...columns.values()].map(({ area }) => area);
  /** The boxes that a column holds. Their place and width are its business. */
  const inColumn = new Map([...columns.values()].flatMap(({ rects }) => [...rects]));
  const fitted = (id: string, node = layouts.get(id)): NodeLayout | undefined => { const w = inColumn.get(id)?.w; return w === undefined ? node : { ...node, id, w, lowW: w }; };
  const widthsKey = [...inColumn].map(([id, { w }]) => `${id} ${w}`).join();
  /** As the boxes are drawn. The same objects while nothing changed, so that they are not drawn again. */
  const fittedLayouts = useMemo(() => new Map([...inColumn.keys()].map((id) => [id, fitted(id)])), [layouts, widthsKey]);
  const boxes: Box[] = [
    ...conversations.map((item) => {
      const node = layouts.get(item.id);
      return { id: item.id, parent: parentOf(item, state.exchanges), ...sizeOf(item.id), z: node?.z, at: node?.x !== undefined && node.y !== undefined ? { x: node.x, y: node.y } : undefined };
    }),
    ...items.map((item) => {
      const node = layouts.get(item.id);
      const held = inColumn.get(item.id);
      if (held) return { id: item.id, ...sizeOf(item.id), at: { x: held.x, y: held.y } };
      return { id: item.id, parent: item.madeBy && ownerOf(item.madeBy), ...sizeOf(item.id), z: node?.z, at: node?.x !== undefined && node.y !== undefined ? { x: node.x, y: node.y } : undefined };
    }),
    ...live.map((blank) => ({ id: blank.id, parent: blank.from && ownerOf(blank.from), ...sizeOf(blank.id), at: blank.at, z: blank.z })),
  ];
  const measured = boxes.every((box) => sizes.has(box.id));
  const toldSizes = useRef(new Map<string, string>());
  useEffect(() => {
    // Not while a box still grows, and only what is new.
    const wait = setTimeout(() => {
      const news = [...sizes].filter(([id, { w, h }]) => toldSizes.current.get(id) !== `${w} ${h}`);
      for (const [id, { w, h }] of news) toldSizes.current.set(id, `${w} ${h}`);
      if (news.length) act.measured(news.map(([id, { w, h }]) => ({ id, w, h })));
    }, 400);
    return () => clearTimeout(wait);
  }, [sizes, act]);
  const still = useRef(new Map<string, Rect>());
  const wanted = place(boxes);
  /** What the user put over or under others, or locked. No other box moves these. */
  const placed = new Set(boxes.flatMap(({ id, z }) => (z !== undefined || isLocked(id) || inColumn.has(id) ? [id] : [])));
  const settled = settle(wanted, undefined, placed, columnAreas);
  const rects = useStable(settled, JSON.stringify([...settled]));
  if (!drag) still.current = rects;
  /** Nothing gives way to what is dragged, but what arrives meanwhile has its place too. */
  const held = drag ? new Map([...rects, ...still.current]) : rects;
  const shown = drag?.type === "node" ? carried([drag.id, ...drag.along], drag) : drag?.type === "area" && !drag.size ? carried(drag.along, drag) : drag?.type === "size" ? new Map(held).set(drag.id, drag.to) : rects;
  /** Everything in its place, but `ids` as far away as something was dragged. */
  function carried(ids: string[], { from, to }: { from: Rect; to: Rect }, all: ReadonlyMap<string, Rect> = held) {
    const next = new Map(all);
    for (const id of ids) next.set(id, { ...next.get(id)!, x: next.get(id)!.x + to.x - from.x, y: next.get(id)!.y + to.y - from.y });
    return next;
  }
  const shownAreas: ReadonlyMap<string, Rect> = drag?.type === "node" && drag.areas.length ? carried(drag.areas, drag, areas) : drag?.type !== "area" ? areas : drag.size ? new Map(areas).set(drag.id, { ...drag.to, h: columns.get(drag.id)?.area.h ?? drag.to.h }) : carried([drag.id, ...drag.inner], drag, areas);
  /** While boxes are dragged, they lie where they will when they are let go. */
  const layers = new Map<string, number | undefined>([...boxes.map(({ id, z }) => [id, z] as const), ...(drag?.type === "node" ? layersAt([drag.id, ...drag.along]) : [])]);
  function layersAt(ids: string[]) {
    return putDown(new Map(ids.map((id) => [id, shown.get(id)!])), held, boxes);
  }
  const background = boxes.flatMap(({ id, z }) => (isBackground(z) ? [id] : [])).join();
  /** What new boxes keep clear of. */
  const inTheWay = useCallback(() => [...[...latest.current].flatMap(([id, rect]) => (background.split(",").includes(id) ? [] : [rect])), ...latestColumns.current], [background]);
  const latestColumns = useRef(columnAreas);
  latestColumns.current = columnAreas;
  const latestAreas = useRef(shownAreas);
  latestAreas.current = shownAreas;
  const latest = useRef(shown);
  latest.current = shown;

  // A place that was worked out is kept, so nothing moves by itself later.
  const placedOnce = useRef(new Set<string>());
  useEffect(() => {
    if (!measured || drag) return;
    const fresh = [...conversations, ...items].filter((item) => layouts.get(item.id)?.x === undefined && !placedOnce.current.has(item.id));
    if (!fresh.length) return;
    for (const { id } of fresh) placedOnce.current.add(id);
    act.arrange(fresh.map(({ id }) => ({ ...layouts.get(id), id, x: wanted.get(id)!.x, y: wanted.get(id)!.y })), { silent: true });
  });

  // ---- measuring
  const observer = useRef<ResizeObserver>(undefined);
  observer.current ??= new ResizeObserver(() => measure());
  const measure = useCallback(() => {
    setSizes((before) => {
      const next = new Map<string, { w: number; h: number }>();
      let changed = false;
      for (const el of world.current?.querySelectorAll<HTMLElement>(".node[data-node]") ?? []) {
        const size = { w: el.offsetWidth, h: el.offsetHeight };
        const old = before.get(el.dataset.node!);
        changed ||= old?.w !== size.w || old.h !== size.h;
        next.set(el.dataset.node!, size);
      }
      return changed || next.size !== before.size ? next : before;
    });
  }, []);
  const ids = boxes.map((box) => box.id).join();
  useLayoutEffect(() => {
    observer.current!.disconnect();
    for (const el of world.current!.querySelectorAll(".node[data-node]")) observer.current!.observe(el);
    measure();
    return () => observer.current?.disconnect();
  }, [ids, measure]);

  // ---- the camera. It moves without drawing the map again.
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const move = useCallback((next: Camera) => {
    cam.current = next;
    // Zoomed out, what shows the way and the place of the keyboard keeps a width that can be seen.
    const far = `${Math.round(Math.max(1, Math.min(6, 0.7 / next.z)) * 10) / 10}`;
    if (world.current!.style.getPropertyValue("--far") !== far) world.current!.style.setProperty("--far", far);
    world.current!.style.transform = `translate(${next.x}px,${next.y}px) scale(${next.z})`;
    // The squares that boxes line up with. Zoomed out, only every second or fourth line, and so on.
    let size = grid * next.z;
    while (size > 0 && size < (grid < GRID ? 9 : 14)) size *= 2;
    stage.current!.style.backgroundSize = `${size}px ${size}px`;
    stage.current!.style.backgroundPosition = `${next.x}px ${next.y}px`;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => localStorage.setItem(`camera:${tab}`, JSON.stringify(next)), 300);
  }, [tab, grid]);
  const zoom = useCallback((by: number, cx = stage.current!.clientWidth / 2, cy = stage.current!.clientHeight / 2) => {
    const { x, y, z } = cam.current;
    const next = Math.max(0.04, Math.min(2, z * by));
    move({ x: cx - ((cx - x) * next) / z, y: cy - ((cy - y) * next) / z, z: next });
  }, [move]);
  const fit = useCallback((only?: Rect[]) => {
    const all = only ?? [...latest.current.values(), ...latestAreas.current.values()];
    if (!all.length) return;
    const [left, top] = [Math.min(...all.map((r) => r.x)), Math.min(...all.map((r) => r.y))];
    const [w, h] = [Math.max(...all.map((r) => r.x + r.w)) - left, Math.max(...all.map((r) => r.y + r.h)) - top];
    const { clientWidth: W, clientHeight: H } = stage.current!;
    const z = Math.max(0.04, Math.min(1, (W - 60) / w, (H - 110) / h));
    move({ x: (W - w * z) / 2 - left * z, y: Math.max(24, (H - 50 - h * z) / 2) - top * z, z });
  }, [move]);
  /** With fingers: brings the field that is written in above the keyboard and the tools. The zoom stays, unless the words would be too small to read. */
  const reveal = useCallback(() => {
    const field = document.activeElement;
    const node = field?.closest("[data-node]");
    if (!TOUCH || !node || !stage.current?.contains(node) || !field!.matches("textarea, input")) return;
    const box = stage.current.getBoundingClientRect();
    const at = field!.getBoundingClientRect();
    if (cam.current.z < READABLE) zoom(READABLE / cam.current.z, at.left - box.left, at.top - box.top);
    // With the button beside it, but not all of a wide box: then the field itself could be out of sight.
    const near = (field!.closest(".cp") ?? field!).getBoundingClientRect();
    let { x, y } = cam.current;
    y -= Math.max(0, near.bottom - (box.bottom - 60));
    y += Math.max(0, box.top + 10 - (near.top + y - cam.current.y));
    x -= Math.max(0, near.right - (box.right - 10));
    x += Math.max(0, box.left + 10 - (near.left + x - cam.current.x));
    if (x !== cam.current.x || y !== cam.current.y) move({ ...cam.current, x, y });
  }, [move, zoom]);
  // The keyboard makes the map lower, some time after the field has the focus.
  useEffect(() => {
    const el = stage.current!;
    const sizes = new ResizeObserver(reveal);
    sizes.observe(el);
    el.addEventListener("focusin", reveal);
    return () => { sizes.disconnect(); el.removeEventListener("focusin", reveal); };
  }, [reveal]);
  // A box that grows, or makes room for another, takes its field along.
  useLayoutEffect(reveal, [rects, reveal]);
  const nodeOf = (id: string) => world.current?.querySelector<HTMLElement>(`[data-node="${escape(id)}"]`);
  const show = useCallback((id: string) => {
    const rect = latest.current.get(id);
    if (!rect) return;
    let { x, y, z } = cam.current;
    const { clientWidth: W, clientHeight: H } = stage.current!;
    x -= Math.max(0, x + (rect.x + rect.w) * z - (W - 40));
    y -= Math.max(0, y + (rect.y + rect.h) * z - (H - 64));
    x += Math.max(0, 24 - (x + rect.x * z));
    y += Math.max(0, 24 - (y + rect.y * z));
    move({ x, y, z });
    reveal();
  }, [move, reveal]);
  useLayoutEffect(() => {
    if (!measured) return;
    if (cam.current.z === 0) fit();
    // With nothing to fit to, it is as the page draws it. Without a zoom, nothing could be dropped or dragged.
    if (cam.current.z === 0) cam.current = { x: 0, y: 0, z: 1 };
    else move(cam.current);
  }, [measured, fit, move]);
  const reached = useRef<object>(undefined);
  useEffect(() => {
    if (!goal || !measured || reached.current === goal) return;
    if (goal.near) {
      const line = state.relations.find((one) => one.id === goal.id);
      const rects = (line ? [line.from, line.to] : [goal.id]).flatMap((id) => latest.current.get(id) ?? latestAreas.current.get(id) ?? []);
      if (!rects.length) return;
      reached.current = goal;
      return fit(rects);
    }
    if (!latest.current.has(goal.id)) return;
    reached.current = goal;
    if (goal.calm) {
      const [{ x, y, z }, rect, { clientWidth: W, clientHeight: H }] = [cam.current, latest.current.get(goal.id)!, stage.current!];
      if (x + (rect.x + rect.w) * z > 0 && x + rect.x * z < W && y + (rect.y + rect.h) * z > 0 && y + rect.y * z < H) return;
    }
    show(goal.id);
    const { id, answer } = goal;
    if (!answer) return;
    if (!isOpen(id)) return act.openReader(id, answer);
    // Once the box is where it can be seen.
    setTimeout(() => nodeOf(id)?.dispatchEvent(new CustomEvent("wanderful:answer", { detail: answer })), 60);
  });
  useEffect(() => {
    const el = stage.current!;
    const movesMap = wheelOwner(el);
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const box = el.getBoundingClientRect();
        zoom(Math.exp(-event.deltaY * 0.01), event.clientX - box.left, event.clientY - box.top);
        return;
      }
      if ((event.target as Element).closest(".cm")) return; // a long menu is scrolled itself
      if (!movesMap(event)) return;
      event.preventDefault();
      move({ ...cam.current, x: cam.current.x - event.deltaX, y: cam.current.y - event.deltaY });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [move, zoom]);
  // Two fingers move and zoom the map, wherever they are. These events always name every finger that is down, also after
  // the browser took one of them for scrolling, or the element under it is gone.
  useEffect(() => {
    const el = stage.current!;
    let last: { x: number; y: number; distance: number } | undefined;
    const middle = ({ touches: [a, b] }: TouchEvent) => {
      const box = el.getBoundingClientRect();
      return { x: (a!.clientX + b!.clientX) / 2 - box.left, y: (a!.clientY + b!.clientY) / 2 - box.top, distance: Math.max(1, Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY)) };
    };
    // A hand that rests beside a pen does not zoom.
    const pen = (event: TouchEvent) => [...event.touches].some((one) => (one as Touch & { touchType?: string }).touchType === "stylus");
    const start = (event: TouchEvent) => {
      if (pen(event)) return void (last = undefined);
      if (event.touches.length < 2) return;
      // Otherwise the browser zooms the whole page.
      if (event.cancelable) event.preventDefault();
      last = event.touches.length === 2 ? middle(event) : undefined;
      if (last) pinching.current();
    };
    const go = (event: TouchEvent) => {
      // Nor does the browser scroll the words under a corner that is held.
      if (event.touches.length < 2 && dragging.current?.type !== "size") return;
      if (event.cancelable) event.preventDefault();
      if (event.touches.length < 2 || !last || event.touches.length > 2) return;
      const now = middle(event);
      move({ ...cam.current, x: cam.current.x + now.x - last.x, y: cam.current.y + now.y - last.y });
      zoom(now.distance / last.distance, now.x, now.y);
      last = now;
    };
    const end = (event: TouchEvent) => {
      if (event.touches.length === 2) return void (last = middle(event));
      last = undefined;
      if (!event.touches.length) setTimeout(() => pinched.current());
    };
    const own = (event: Event) => event.preventDefault();
    el.addEventListener("touchstart", start, { passive: false });
    el.addEventListener("touchmove", go, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    el.addEventListener("gesturestart", own);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", go);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      el.removeEventListener("gesturestart", own);
    };
  }, [move, zoom]);

  // ---- new branches
  const addBlank = useCallback((from: string | undefined, at?: { x: number; y: number }, items?: string[], more?: Pick<Blank, "here" | "about" | "made">) => {
    if (viewing) return;
    const exchange = from && whole.exchanges.find((item) => item.id === from);
    const id = crypto.randomUUID();
    setBlanks((all) => [...all, { id, from, at: at && snap ? { x: toGrid(at.x, grid), y: toGrid(at.y, grid) } : at, items, label: exchange ? exchange.question.slice(0, 80) : "", ...more }]);
    setPort(undefined);
    setTimeout(() => show(id), 60);
  }, [whole.exchanges, show, snap, grid, viewing]);
  const latestAdd = useRef(addBlank);
  latestAdd.current = addBlank;
  /** A new conversation on the side where the dot was clicked, with room for the line between them. */
  const addBeside = ({ id, exchange: latest }: Port, { x, y, w, h }: Rect, side: Side) => {
    // With others chosen too, it is about all of them, and not a branch of this one.
    const exchange = withChosen(id).length > 1 ? undefined : latest;
    const [far, high] = [110, 160];
    // A branch goes where the map puts branches, which is on the right.
    if (exchange && side === "right") return addBlank(exchange);
    const wanted = { right: { x: x + w + far, y }, left: { x: x - WIDTH - far, y }, bottom: { x, y: y + h + far }, top: { x, y: y - high - far } }[side];
    const { x: left, y: top } = side === "right" ? wanted : nearest({ ...wanted, w: WIDTH, h: high }, inTheWay());
    if (exchange) addBlank(exchange, { x: left, y: top });
    else void askAbout(withChosen(id), { x: left, y: top });
  };
  const refs = useContext(RefsContext);
  /** Goes on beside a reference with all that was said in the original, which stays where it is. */
  const goOnHere = (id: string) => {
    const [from, item, rect] = [refs.get(id)?.from, items.find((one) => one.id === id), latest.current.get(id)];
    if (!from || !item || !rect) return;
    const about = `This goes on from “${item.title}” with all that was said there, up to “${from.question}”.${from.busy ? " A newer question is still being answered there, and is not part of it." : ""}`;
    addBlank(from.exchange, { x: rect.x + rect.w + 110, y: rect.y }, undefined, { here: true, about });
  };
  const latestGoOn = useRef(goOnHere);
  latestGoOn.current = goOnHere;
  useEffect(() => {
    const go = (event: Event) => latestGoOn.current((event as CustomEvent<string>).detail);
    document.addEventListener("wanderful:go-on", go);
    return () => document.removeEventListener("wanderful:go-on", go);
  }, []);
  /** Asks an earlier question in other words. What came of it stays, so nothing that branched off loses its place. */
  const again = (id: string, words: string) => {
    if (viewing) return;
    const old = state.exchanges.find((item) => item.id === id)!;
    const origin = conversations.find((item) => item.id === old.conversationId)!;
    const before = state.exchanges.filter((item) => item.conversationId === origin.id && item.number < old.number && item.closed && item.sent).at(-1);
    const from = before?.id ?? origin.from?.exchange;
    const rect = latest.current.get(origin.id)!;
    const blank: Blank = {
      id: crypto.randomUUID(), from, here: !!from && !before && !ownerOf(from), edit: true, label: "", at: from === before?.id && from ? undefined : { x: rect.x + rect.w + 110, y: rect.y },
      quote: before ? undefined : origin.from?.quote, items: old.used?.map((one) => one.id).filter((one) => items.some((item) => item.id === one)),
    };
    localStorage.setItem(`draft:blank:${blank.id}`, words);
    const named = chosenIn(old.used).join(" ");
    if (named) localStorage.setItem(`draft:named:${blank.id}`, named);
    setBlanks((all) => [...all, blank]);
    setPort(undefined);
  };
  const latestAgain = useRef(again);
  latestAgain.current = again;
  const ownerNow = useRef(ownerOf);
  ownerNow.current = ownerOf;
  // From an answer that is shown over the whole page, also one of a conversation on another canvas.
  useEffect(() => {
    const branch = (event: Event) => {
      const { exchange, edit } = (event as CustomEvent<{ exchange: string; edit?: string }>).detail;
      if (edit !== undefined && ownerNow.current(exchange)) latestAgain.current(exchange, edit);
      else latestAdd.current(exchange, undefined, undefined, { here: !ownerNow.current(exchange) });
    };
    document.addEventListener("wanderful:branch", branch);
    return () => document.removeEventListener("wanderful:branch", branch);
  }, []);
  const onBranch = useCallback((exchange: string, edit?: string) => (edit !== undefined ? latestAgain.current(exchange, edit) : latestAdd.current(exchange)), []);

  // ---- things that are pasted, dropped or picked
  const [overNode, setOver] = useState<string>();
  /** Where in a column what is dragged would come to stand. */
  const [land, setLand] = useState<{ column: string; index: number; y: number }>();
  /** Under the pointer, for these boxes. Conversations stay out of columns: they grow while an agent writes, and all below would keep moving. */
  const landAt = (ids: string[], event: { clientX: number; clientY: number }) => {
    const { x, y } = at(event);
    // A little below it still means its end.
    const column = [...columns].findLast(([, { area }]) => x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h + GRID);
    if (!column) return undefined;
    const [id, { area, rects }] = column;
    return { column: id, ...landing(area, area.boxes!.filter((one) => !ids.includes(one)), rects, y) };
  };
  /** Frames without these boxes. */
  const letGo = (ids: string[], but?: string) => frames.flatMap((frame) => (frame.id !== but && frame.boxes?.some((one) => ids.includes(one)) ? [{ ...frame, boxes: frame.boxes.filter((one) => !ids.includes(one)) }] : []));
  /** Puts boxes in a column, before the one that is at `index` there without them. */
  const putIn = (column: string, ids: string[], index: number) => {
    const frame = frames.find((one) => one.id === column)!;
    const rest = frame.boxes!.filter((one) => !ids.includes(one));
    // What is in the bin keeps its place in the list too.
    const next = columns.get(column)!.area.boxes!.filter((one) => !ids.includes(one))[index];
    const to = next === undefined ? rest.length : rest.indexOf(next);
    const boxes = [...rest.slice(0, to), ...ids, ...rest.slice(to)];
    if (boxes.join() !== frame.boxes!.join()) act.setFrames([...letGo(ids, column), { ...frame, boxes }]);
  };
  const latestPut = useRef((ids: string[], from: { clientX: number; clientY: number }) => {});
  latestPut.current = (ids, from) => { const spot = landAt(ids, from); if (spot) putIn(spot.column, ids, spot.index); };
  /** What was just made at a place that is in a column goes in there. */
  const putAt = (ids: string[], from: { clientX: number; clientY: number }) => { if (ids.length) latestPut.current(ids, from); };
  const [focusItem, setFocusItem] = useState<string>();
  const mouse = useRef<{ clientX: number; clientY: number }>(undefined);
  /** From one box to the next, in whole squares of the grid, so all gaps are the same. */
  const stepOf = (size: number) => Math.ceil((size + GRID) / GRID) * GRID;
  /** Many boxes stand in rows, so they can be seen together. */
  const inRows = (i: number, n: number) => { const wide = n > 3 ? Math.min(5, Math.ceil(Math.sqrt(n))) : 1; return { column: i % wide, row: Math.floor(i / wide), wide }; };
  /** `list`: links from one list, or from a note. Each gets a box, but not every conversation has to hear about all of them. `source`: the note, which gets a line to it. */
  const take = async (pieces: Piece[], to: string | undefined, from?: { clientX: number; clientY: number }, list = false, source?: string): Promise<void> => {
    if (viewing) return;
    const links = pieces.length === 1 && !pieces[0]!.plain && !covered ? linksIn(pieces[0]!.text ?? "") : [];
    if (links.length) {
      const { left, top, width, height } = stage.current!.getBoundingClientRect();
      const some = links.slice(0, MAX_AT_ONCE);
      return setMenu({ x: from?.clientX ?? left + width / 2 - 100, y: from?.clientY ?? top + height / 3, title: `${links.length} links`, groups: [[
        { label: some.length < links.length ? `Paste the first ${some.length} of ${links.length} links as boxes` : `Paste as ${links.length} boxes`, icon: "link", run: () => void take(some.map((text) => ({ text })), to, from, true) },
        { label: "Paste as one note", icon: "note", run: () => void take([{ ...pieces[0]!, plain: true }], to, from) },
      ]] });
    }
    const blank = live.find((one) => one.id === to);
    const conversation = conversations.find((item) => item.id === to);
    const box = stage.current!.getBoundingClientRect();
    const spot = at(from ?? { clientX: box.left + box.width / 2 - 125, clientY: box.top + box.height / 3 });
    const made: string[] = [];
    const errors: unknown[] = pieces.length > MAX_AT_ONCE ? [new Error(`Only the first ${MAX_AT_ONCE} files were added.`)] : [];
    fail();
    // Several at once make room for each other, before the map has measured them.
    const placed = new Map<string, Rect>();
    for (const [i, piece] of pieces.slice(0, MAX_AT_ONCE).entries()) {
      try {
        let what = await makeOf(piece);
        if (!what) continue;
        const points = what.kind === "link" && !piece.plain ? pastedRef(whole, what.text ?? "") : undefined;
        if (points) what = { kind: "ref", text: points };
        // A conversation is not told of itself.
        const owner = points === `box/${conversation?.id}` ? undefined : conversation?.id;
        const id = crypto.randomUUID();
        const size = { w: ITEM_WIDTH, h: what.kind === "image" || (what.kind === "link" && videoOf(what.text ?? "")) ? 240 : 150 };
        const target = to && !isBackground(layers.get(to)) && latest.current.get(to);
        const { column, row, wide } = inRows(i, Math.min(pieces.length, MAX_AT_ONCE));
        const start = target ? { x: target.x - size.w - 110 - (wide - 1) * stepOf(size.w), y: target.y } : spot;
        const wanted = { x: start.x + column * stepOf(size.w), y: start.y + row * stepOf(size.h), ...size };
        const others = [...inTheWay(), ...placed.values()];
        const rect = snap ? snapped(clear(wanted, others), others) : clear(wanted, others);
        placed.set(id, rect);
        await act.addItem({ ...what, pin: !to && !list }, { id, x: Math.round(rect.x), y: Math.round(rect.y), open: true }, owner, tab);
        made.push(id);
      } catch (error) {
        errors.push(error);
      }
    }
    if (source) act.setRelations(made.map((id) => ({ id: crypto.randomUUID(), tab, from: source, to: id, label: "", plain: false, removed: false })), true);
    if (from && !to) putAt(made, from);
    if (errors.length) fail(errors.find((error) => error instanceof SignedOut) ?? new Error(errors.map(messageOf).join(" ")));
    if (!made.length) return;
    if (blank) setBlanks((all) => all.map((one) => (one.id === blank.id ? { ...one, items: [...(one.items ?? []), ...made] } : one)));
    else if (!conversation) {
      setActive(made.at(-1)!);
      setFocusItem(made.at(-1));
    }
    if (!covered) setTimeout(() => show(made.at(-1)!), 80);
  };
  /** Makes a box of a link in a note, with a line from that note. One that leads to a box on this canvas only goes there. */
  const pull = ({ from, box, piece }: Pulled, to?: string, at?: { clientX: number; clientY: number }) => {
    if (box && latest.current.has(box)) return act.goTo({ box });
    void take([box ? { text: addressOf(location.origin, whole.project.id, { box }) } : piece!], to, at, true, to ? undefined : from);
  };
  const latestTake = useRef({ take, active, covered });
  latestTake.current = { take, active, covered };
  useEffect(() => {
    let shift = false;
    const key = (event: KeyboardEvent) => void (shift = event.shiftKey);
    const paste = (event: ClipboardEvent) => {
      const { take, active } = latestTake.current;
      const target = event.target as HTMLElement;
      const field = target.closest?.(`input, textarea:not([data-fresh="box"]), select, [contenteditable]`);
      const pieces = piecesOf(event.clipboardData, shift);
      const files = pieces.some((piece) => piece.file);
      // Behind a picture in full screen nobody would see what came.
      if (!pieces.length || (field && !files) || document.querySelector(".reader .pic")) return;
      // A file in the field for a first question or a question in a conversation belongs to that question.
      const question = target.closest?.<HTMLElement>("[data-composer]")?.dataset.composer ?? target.closest?.<HTMLElement>(".node.draft")?.dataset.node;
      if (field && !question && !target.closest(".node.item")) return;
      event.preventDefault();
      void take(pieces, question ?? (target.closest?.(".node.item") ? undefined : active), mouse.current);
    };
    const add = (event: Event) => {
      const { pieces, to, near } = (event as CustomEvent<{ pieces: Piece[]; to?: string; /** The box that it goes beside. */ near?: string }>).detail;
      const box = near && stage.current!.querySelector(`[data-node="${near}"]`)?.getBoundingClientRect();
      void latestTake.current.take(pieces, to, box ? { clientX: box.right + 40, clientY: box.top } : undefined, !!near);
    };
    const choose = () => setFolder({});
    // Without this, a file that misses the map would replace the app in this tab.
    const stop = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    document.addEventListener("keydown", key, true);
    document.addEventListener("keyup", key, true);
    document.addEventListener("paste", paste);
    document.addEventListener("wanderful:add", add);
    document.addEventListener("wanderful:from-folder", choose);
    document.addEventListener("dragover", stop);
    document.addEventListener("drop", stop);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("keyup", key, true);
      document.removeEventListener("paste", paste);
      document.removeEventListener("wanderful:add", add);
      document.removeEventListener("wanderful:from-folder", choose);
      document.removeEventListener("dragover", stop);
      document.removeEventListener("drop", stop);
    };
  }, []);
  const nodeAt = (event: { clientX: number; clientY: number }) => document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-node]")?.dataset.node;
  /** The conversation or draft under the pointer. Items take no attachments. */
  const targetAt = (event: { clientX: number; clientY: number }) => {
    const id = nodeAt(event);
    return conversations.some((item) => item.id === id) || live.some((blank) => blank.id === id) ? id : undefined;
  };
  /** The box or frame that a drawn line would end at. A frame takes it at its title, because a new conversation can be put down inside. */
  const endAt = (event: { clientX: number; clientY: number }) => {
    const id = nodeAt(event);
    if (id) return items.some((one) => one.id === id) || conversations.some((one) => one.id === id) ? id : undefined;
    return document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("button[data-frame]")?.dataset.frame;
  };
  /** What a line from here would be drawn to, to say how the two relate. Nothing where it gives something to a conversation. */
  const relates = (from: string, about: readonly string[], event: { clientX: number; clientY: number }) => {
    const to = endAt(event);
    if (!to || to === from || (targetAt(event) && (about.length > 1 || !conversations.some((one) => one.id === from)))) return undefined;
    // A frame says already how it relates to what is in it.
    return [[from, to], [to, from]].some(([area, box]) => areas.has(area!) && belongs(area!, areas, latest.current).includes(box!)) ? undefined : to;
  };
  const relate = (from: string[], to: string) => {
    const there = (id: string) => state.relations.some((one) => !one.removed && one.from === id && one.to === to);
    act.setRelations(from.filter((id) => id !== to && !there(id)).map((id) => ({ id: crypto.randomUUID(), tab, from: id, to, label: "", plain: false, removed: false })));
  };
  /** `dropped`: they were moved there, which could have been meant as only a move. */
  const connect = async (boxes: string[], to: string, dropped = false) => {
    const rect = latest.current.get(to);
    const ids = (await forAgent(boxes.filter((id) => id !== to), { x: (rect?.x ?? 0) - ITEM_WIDTH - 110, y: rect?.y ?? 0 }, to))?.ids;
    if (!ids) return;
    if (live.some((blank) => blank.id === to)) return setBlanks((all) => all.map((one) => (one.id === to ? { ...one, items: [...new Set([...(one.items ?? []), ...ids])] } : one)));
    const fresh = ids.filter((id) => !state.items.find((one) => one.id === id)?.attached.includes(to));
    const [one, talk] = [items.find((item) => item.id === fresh[0]), conversations.find((item) => item.id === to)];
    if (fresh.length) act.attach(fresh, to, true, dropped && talk ? `Connected ${fresh.length > 1 || !one ? `${fresh.length} boxes` : `“${one.title || "Empty note"}”`} to “${nameOf(talk)}”` : undefined);
  };
  /** The boxes among some that an agent can be asked about: all but drafts and conversations where nothing was asked yet. */
  const askable = (ids: string[]) => ids.filter((id) => items.some((item) => item.id === id) || !!own.get(id)?.length);
  /**
   * What goes along when an agent is asked about some boxes. A conversation goes as a reference: its summary, questions and latest answer, and
   * the agent opens the rest when it needs that. One that is on this canvas already is used again, others are made at `spot`.
   */
  const forAgent = async (ids: string[], spot: { x: number; y: number }, to?: string): Promise<{ ids: string[]; made: string[] } | undefined> => {
    const all: string[] = [], made: string[] = [];
    const placed: Rect[] = [];
    try {
      for (const id of ids) {
        if (items.some((item) => item.id === id)) { all.push(id); continue; }
        const text = targetText({ box: id });
        // It is not told of itself.
        if (text === targetText({ box: to ?? "" })) continue;
        const there = items.find((item) => item.kind === "ref" && item.text === text);
        if (there) { all.push(there.id); continue; }
        const fresh = crypto.randomUUID();
        const others = [...inTheWay(), ...placed];
        const free = clear({ x: spot.x, y: spot.y + placed.length * stepOf(150), w: ITEM_WIDTH, h: 150 }, others);
        const rect = snap ? snapped(free, others) : free;
        await act.addItem({ kind: "ref", text }, { id: fresh, x: Math.round(rect.x), y: Math.round(rect.y), open: true }, undefined, tab);
        placed.push(rect);
        made.push(fresh);
        all.push(fresh);
      }
    } catch (error) {
      if (made.length) void act.removeAll([], made);
      fail(error);
      return undefined;
    }
    return { ids: [...new Set(all)], made };
  };
  /** A new conversation about some boxes. New references stand between them and it. */
  const askAbout = async (ids: string[], spot: { x: number; y: number }) => {
    const along = await forAgent(ids, spot);
    if (along) addBlank(undefined, along.made.length ? { x: spot.x + ITEM_WIDTH + 110, y: spot.y } : spot, along.ids, { made: along.made });
  };
  /** What the plus of a box is about: all that are chosen, when it is one of them. */
  const withChosen = (id: string) => (group.has(id) ? askable([...group]) : [id]);

  // ---- the plus at the edge
  const portTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const portOf = (id: string): Port | undefined => {
    if (items.some((item) => item.id === id)) return { id };
    // Earlier answers have their own branch buttons.
    const exchange = own.get(id)?.findLast((item) => item.closed && item.sent);
    return exchange && { id, exchange: exchange.id };
  };
  const port = viewing ? undefined : pointedPort ?? (calm && active && (!drag || drag.type === "link") ? portOf(active) : undefined);
  // Safari on a phone drops a tap when something new shows while the finger is down. There, the plus waits for the tap.
  const hover = (event: ReactPointer) => {
    if (event.pointerType !== "touch" && !dragging.current) pointAt(event.target as Element);
  };
  const pointAt = (target: Element) => {
    if (target.closest(".port")) return clearTimeout(portTimer.current);
    const node = target.closest<HTMLElement>("[data-node]");
    const id = node?.dataset.node;
    setPointed(id);
    const next = id && portOf(id);
    clearTimeout(portTimer.current);
    if (!next) portTimer.current = setTimeout(() => setPort(undefined), 450);
    else if (pointedPort?.id !== next.id || pointedPort.exchange !== next.exchange) setPort(next);
  };

  // ---- dragging, panning and pinching
  const byFinger = useRef(false);
  const moved = useRef(false);
  const at = (event: { clientX: number; clientY: number }) => {
    const box = stage.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left - cam.current.x) / cam.current.z, y: (event.clientY - box.top - cam.current.y) / cam.current.z };
  };
  /** Where a pin is on the canvas, while it shows. */
  function pinRect({ id, on }: Mark): Rect | undefined {
    const [pin, box] = [pins[on ?? ""]?.[id], on ? shown.get(on) : { x: 0, y: 0 }];
    return pin && box && { x: box.x + pin.x - 10, y: box.y + pin.y - 10, w: 20, h: 20 };
  }
  /** `from`: where on the screen the comment was opened, for one that has no pin yet. */
  const answerSpot = (mark: Mark, from: { x: number; y: number }) => {
    const spot = at({ clientX: from.x - 12, clientY: from.y });
    const pin = pinRect(mark) ?? { x: spot.x - 10, y: spot.y - 10, w: 20, h: 20 };
    const on = mark.on && !isBackground(layers.get(mark.on)) ? shown.get(mark.on) : undefined;
    const { x, y } = besidePin({ x: pin.x + 10, y: pin.y + 10 }, ANSWER, on, [...inTheWay(), pin, ...marks.flatMap((one) => pinRect(one) ?? [])]);
    return { x: Math.round(x), y: Math.round(y) };
  };
  // ---- the menu of a right click or a long press
  const [menu, setMenu] = useState<MenuAt>();
  const [folder, setFolder] = useState<{ from?: { clientX: number; clientY: number } }>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const picker = useRef<HTMLInputElement>(null);
  const pickFor = useRef<{ to?: string; from?: { clientX: number; clientY: number } }>({});
  const lastConversation = useRef<string>(undefined);
  if (conversations.some((item) => item.id === active)) lastConversation.current = active;
  const addFiles = (to?: string, from?: { clientX: number; clientY: number }) => {
    pickFor.current = { to, from };
    picker.current!.click();
  };
  const pasteAt = async (from: { clientX: number; clientY: number }) => {
    try {
      const pieces: Piece[] = [];
      for (const entry of await navigator.clipboard.read()) {
        const image = entry.types.find((type) => type.startsWith("image/"));
        if (entry.types.includes("text/plain")) pieces.push({ text: await (await entry.getType("text/plain")).text() });
        else if (image) pieces.push({ file: new File([await entry.getType(image)], "Pasted picture", { type: image }) });
      }
      if (!pieces.some((piece) => piece.file || piece.text?.trim())) throw new Error("There is nothing to paste.");
      await take(pieces, undefined, from);
    } catch (error) {
      fail(error instanceof DOMException ? new Error("The browser did not allow pasting.") : error);
    }
  };
  /** A new file of a kind that a plugin knows. */
  const addOwn = async ({ create }: PluginInfo, from: { clientX: number; clientY: number }) => {
    const id = crypto.randomUUID();
    const rect = clear({ ...at(from), w: 360, h: 300 }, inTheWay());
    try {
      const { name, text } = create!;
      await act.addItem(name === undefined ? { kind: "note", text } : { kind: "file", name, file: new File([text], name) }, { id, x: Math.round(rect.x), y: Math.round(rect.y), w: 360, open: true }, undefined, tab);
      act.openReader(id);
    } catch (error) {
      fail(error);
    }
  };
  const plugins = useContext(PluginsContext);
  const makers = plugins.filter((one) => one.enabled && one.create);
  const addSketch = async (from: { clientX: number; clientY: number }) => {
    const id = crypto.randomUUID();
    const w = 480;
    const rect = clear({ ...at(from), w, h: 440 }, inTheWay());
    try {
      const number = Math.max(0, ...state.items.map((item) => Number(/^Sketch (\d+)\.svg$/.exec(item.title)?.[1] ?? 0))) + 1;
      await act.addItem(await newSketch(number), { id, x: Math.round(rect.x), y: Math.round(rect.y), w, open: true }, undefined, tab);
      setActive(id);
      setTimeout(() => show(id), 80);
    } catch (error) {
      fail(error);
    }
  };
  /** `here`: the user pointed there, so in a column it becomes a part of it. */
  const newNote = async (from: { clientX: number; clientY: number }, here = false) => {
    const id = crypto.randomUUID();
    const wanted = { ...at(from), w: ITEM_WIDTH, h: 120 };
    const by = shift([wanted], inTheWay());
    const rect = { ...wanted, x: wanted.x + by.x, y: wanted.y + by.y };
    try {
      await act.addItem({ kind: "note", text: "", pin: true }, { id, x: Math.round(rect.x), y: Math.round(rect.y), open: true }, undefined, tab);
      if (here) putAt([id], from);
      setActive(id);
      setFocusItem(id);
      setTimeout(() => show(id), 80); // the nearest free place may be out of sight
    } catch (error) {
      fail(error);
    }
  };
  /** Puts a frame on the map, and its title is written next. */
  const addFrame = (at: Rect) => {
    const id = crypto.randomUUID();
    const number = Math.max(0, ...state.frames.map((frame) => Number(/^Frame (\d+)$/.exec(frame.title)?.[1] ?? 0))) + 1;
    act.setFrame({ id, tab, title: `Frame ${number}`, removed: false }, { id, ...at });
    setNaming(id);
  };
  /** A column, with these boxes in it. Those of another column leave it. */
  const addColumn = (spot: { x: number; y: number }, ids: string[] = []) => {
    const id = crypto.randomUUID();
    const number = Math.max(0, ...state.frames.map((frame) => Number(/^Column (\d+)$/.exec(frame.title)?.[1] ?? 0))) + 1;
    // It looks for room, so that nothing has to give way.
    const others = past(ids, []);
    const wanted = { ...spot, w: COLUMN.w, h: stack({ ...spot, w: COLUMN.w }, ids, (one) => sizeOf(one).h).area.h };
    act.setFrames([...letGo(ids), { id, tab, title: `Column ${number}`, removed: false, boxes: ids }], [{ id, ...spotFor(snapped(nearest(wanted, others), others)), ...COLUMN }]);
    setNaming(id);
  };
  /** Frames and columns that stand in no other one, each with what goes along with it. What the user locked in them keeps them where they are. */
  const wholes = () => [...areas.keys()].flatMap((id) => {
    const [mine, inner] = [belongs(id, areas, still.current), innerOf(id)];
    return [...areas.keys()].some((one) => one !== id && innerOf(one).includes(id) && !innerOf(id).includes(one)) || mine.some(isLocked) ? [] : [{ id, mine, inner }];
  });
  /** With the title that stands above it. */
  const withTitle = ({ x, y, w, h }: Rect): Rect => ({ x, y: y - GRID * 2, w, h: h + GRID * 2 });
  /** Lets the boxes of columns stand freely in a frame, beside and below each other. What is around makes way. */
  const unstack = (ids: string[]) => {
    const made = new Map(ids.flatMap((id) => { const { rects } = columns.get(id)!; return [...rects.keys()].some(isLocked) || !rects.size ? [] : [[id, { block: grouped([...rects].map(([one, { w, h }]) => ({ id: one, w, h }))) }] as const]; }));
    const all = wholes();
    const held = new Set(all.flatMap((one) => one.mine));
    const others = [...still.current].filter(([id]) => !held.has(id) && !inColumn.has(id) && !isLocked(id) && !isBackground(layers.get(id)) && !live.some((blank) => blank.id === id));
    const to = apart([
      ...all.map(({ id }) => { const was = withTitle(areas.get(id)!); const next = made.get(id)?.block.area; return { id, was, w: next?.w ?? was.w, h: next ? next.h + GRID * 2 : was.h }; }),
      ...others.map(([id, was]) => ({ id, was, w: was.w, h: was.h })),
    ], false);
    const nodes: NodeLayout[] = others.flatMap(([id, was]) => { const at = to.get(id)!; return at.x === was.x && at.y === was.y ? [] : [{ ...layouts.get(id), id, ...spotFor({ ...was, ...at }) }]; });
    for (const { id, mine, inner } of all) {
      const [was, at, one] = [areas.get(id)!, to.get(id)!, made.get(id)];
      const [x, y] = [at.x, at.y + GRID * 2];
      if (one) {
        nodes.push({ ...layouts.get(id), id, x, y, w: one.block.area.w, h: one.block.area.h });
        for (const [box, rect] of one.block.rects) nodes.push({ ...layouts.get(box), id: box, ...spotFor({ ...rect, x: x + rect.x, y: y + rect.y }), [isOpen(box) ? "w" : "lowW"]: rect.w, z: undefined });
      } else if (x !== was.x || y !== was.y) for (const box of [id, ...inner, ...mine.filter((one) => !inColumn.has(one))]) { const from = areas.get(box) ?? still.current.get(box)!; nodes.push({ ...layouts.get(box), id: box, ...spotFor({ ...from, x: from.x + x - was.x, y: from.y + y - was.y }) }); }
    }
    act.setFrames(frames.filter((one) => made.has(one.id)).map(({ boxes: _, ...frame }) => frame), nodes);
  };
  /** Without a column, its boxes stay as they were in it. */
  const removeFrame = (frame: Frame) => act.setFrames([{ ...frame, removed: true }], [...(columns.get(frame.id)?.rects ?? [])].map(([id, rect]) => ({ ...layouts.get(id), id, ...spotFor(rect), [isOpen(id) ? "w" : "lowW"]: rect.w })));
  const allOf = (one: ConversationInfo): Copy => ({ label: "Whole conversation", said: "Copied the conversation", type: "text/plain", from: () => wholeOf(nameOf(one), own.get(one.id)!) });
  const copying = (what: Copy): Choice => ({ label: what.label, icon: "copy", reads: true, run: () => act.copy(what) });
  const hide = (id: string, isPrivate: boolean): Choice => ({ label: isPrivate ? "Let agents see this" : "Hide from other agents", icon: "hidden", run: () => act.setPrivate(id, !isPrivate) });
  const lay = (nodes: NodeLayout[]) => act.arrange(nodes.map((node) => ({ ...layouts.get(node.id), ...node })));
  const order = (ids: string[]): Choice[] => (["front", "back"] as const).map((to) => ({ label: to === "front" ? "Bring to front" : "Send to back", icon: to === "front" ? "toFront" : "toBack", run: () => lay([...restack(new Set(ids), boxes, to)].map(([id, z]) => ({ id, z }))) }));
  /** It is locked where it is shown now. With a layer it also stays there once it is unlocked, when something grew over it meanwhile. */
  const lock = (ids: string[], on: boolean) => lay(ids.map((id) => (on ? { id, ...spotFor(latest.current.get(id)!), z: layouts.get(id)?.z ?? 0, locked: true } : { id, locked: false })));
  const locks = (ids: string[]): Choice => {
    const on = !ids.every(isLocked);
    return { label: on ? "Lock" : "Unlock", icon: on ? "lock" : "unlock", run: () => lock(ids, on) };
  };
  const pin = (id: string, pinned: boolean): Choice => ({ label: pinned ? "Unpin" : "Pin for every conversation", icon: "pin", run: () => act.setPinned(id, !pinned) });
  const comment = (from: { clientX: number; clientY: number }): Choice => ({ label: "Comment here", icon: "mark", run: () => setNote(noteAt({ tab, marks, paint, world: world.current!, zoom: zoomNow() }, from, "pin")) });
  /** For notes and frames. The one that all of them have is ticked. */
  const colours6 = (now: Tint | "mixed" | undefined, set: (colour?: Tint) => void): Choice[] => [
    ...TINTS.map((tint): Choice => ({ label: tint[0]!.toUpperCase() + tint.slice(1), tint, on: now === tint, run: () => set(tint) })),
    ...(now ? [{ label: "No colour", run: () => set() }] : []),
  ];
  const sameOf = <T,>(all: readonly T[]) => (all.every((one) => one === all[0]) ? all[0] : "mixed" as const);
  /** What stands in a frame and can go along with a question. What is hidden stays out: nobody picked it by hand. */
  const inFrame = (id: string) => askable(belongs(id, areas, latest.current)).filter((one) => ![...items, ...conversations].some((box) => box.id === one && box.private));
  /** What a dragged line is about. */
  const linked = (id: string) => (areas.has(id) ? inFrame(id) : withChosen(id));
  const askFrame = (id: string) => { const { x, y, w } = areas.get(id)!; void askAbout(inFrame(id), { x: x + w + 110, y }); };
  /** False where the browser's own menu is the better one: words, links and fields. */
  const tabs = whole.tabs.filter((one) => !one.removed);
  /** The area that is taken on another canvas. The size of what was never sized is a guess: only its own canvas shows it. */
  const placesOn = (on: string): Rect | undefined => {
    const all = [...whole.items, ...whole.conversations, ...whole.frames].flatMap((one) => {
      const node = one.tab === on && !one.removed ? layouts.get(one.id) : undefined;
      return node?.x === undefined || node.y === undefined ? [] : [{ x: node.x, y: node.y, w: node.w ?? ITEM_WIDTH, h: node.h ?? 200 }];
    });
    return all.length ? around(all) : undefined;
  };
  /** The tab of another canvas that something is held over. It is outside of the map, so it is marked there. */
  const tabUnder = (event?: { clientX: number; clientY: number }) => {
    const over = event && document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-tab]");
    const to = over ? tabs.find((one) => one.id === over.dataset.tab && one.id !== tab) : undefined;
    for (const one of document.querySelectorAll("[data-tab]")) one.toggleAttribute("data-over", !!to && one === over);
    return to;
  };
  /** Those that can go to another canvas or be copied: a conversation stays, and so does what is locked. */
  const loose = (ids: string[], copy = false) => ids.filter((one) => items.some((item) => item.id === one) && (copy || !isLocked(one)));
  /** The frames and columns that stand in a frame, and go where it goes. */
  const innerOf = (id: string) => { const area = areas.get(id); return !area || area.boxes ? [] : [...areas].flatMap(([one, rect]) => (one !== id && (rect.boxes ? begins(area, rect) : holds(area, rect)) ? [one] : [])); };
  /** Where boxes and frames are now, as if put down there by hand. */
  const whereNow = (ids: string[], areaIds: string[]) => [...ids.map((one) => [one, still.current.get(one)!] as const), ...areaIds.map((one) => [one, areas.get(one)!] as const)];
  /** Puts them on another canvas as they lie, beside what is there. */
  const moveTo = async (to: { id: string; name: string; fresh?: boolean }, ids: string[], areaIds: string[] = [], boxed = false) => {
    const mine = whereNow(ids, areaIds);
    if (!mine.length) return;
    const there = placesOn(to.id);
    const [x, y] = [Math.min(...mine.map(([, one]) => one.x)), Math.min(...mine.map(([, one]) => one.y))];
    const by = there ? { x: toGrid(there.x + there.w - x) + GRID * 4, y: toGrid(there.y - y) } : { x: 0, y: 0 };
    // Its box stands where they were, beside what stays there.
    const gone = new Set(ids);
    const others = [...[...latest.current].flatMap(([one, rect]) => (gone.has(one) || isBackground(layers.get(one)) ? [] : [rect])), ...[...columns].flatMap(([one, { area }]) => (areaIds.includes(one) ? [] : [area]))];
    const box = boxed ? { id: crypto.randomUUID(), ...spotFor(clear({ x, y, w: ITEM_WIDTH, h: 220 }, others)), open: true } : undefined;
    const going = act.moveTo(to, ids, areaIds, mine.map(([one, rect]) => ({ ...layouts.get(one), id: one, ...(areaIds.includes(one) && { w: rect.w, h: rect.h }), ...spotFor({ ...rect, x: rect.x + by.x, y: rect.y + by.y }), locked: undefined })), box);
    setGroup(new Set());
    if ((await going) && box) setActive(box.id);
  };
  /** An empty canvas, with its box here. */
  const addCanvas = async (from: { clientX: number; clientY: number }) => {
    const id = crypto.randomUUID();
    const rect = clear({ ...at(from), w: ITEM_WIDTH, h: 110 }, inTheWay());
    if (!(await act.addCanvas({ id: crypto.randomUUID(), name: newName(whole.tabs) }, { id, ...spotFor(snap ? snapped(rect, inTheWay()) : rect), open: true }))) return;
    putAt([id], from);
    setActive(id);
    setTimeout(() => show(id), 80);
  };
  /** Copies them beside the first ones, as they lie, and chooses the copies. */
  const duplicate = async (ids: string[], areaIds: string[] = []) => {
    const mine = whereNow(ids, areaIds);
    if (!mine.length) return;
    const rects = mine.map(([, rect]) => ({ ...rect, x: rect.x + GRID, y: rect.y + GRID }));
    const by = shift(rects, inTheWay());
    const copies = new Map(mine.map(([one]) => [one, crypto.randomUUID()]));
    const pair = (one: string): [string, string] => [one, copies.get(one)!];
    const made = await act.duplicate(ids.map(pair), areaIds.map(pair), mine.map(([one], at) => ({ ...layouts.get(one), id: copies.get(one)!, ...(areaIds.includes(one) && { w: rects[at]!.w, h: rects[at]!.h }), ...spotFor({ ...rects[at]!, x: rects[at]!.x + by.x, y: rects[at]!.y + by.y }), z: undefined, locked: undefined })));
    if (!made) return;
    if (ids.length === 1 && !areaIds.length) { setGroup(new Set()); setActive(copies.get(ids[0]!)!); }
    else setGroup(new Set(ids.map((one) => copies.get(one)!)));
  };
  const openMenu = (target: Element, from: { clientX: number; clientY: number }, mouse = false, open: (menu: MenuAt) => void = setMenu): boolean => {
    const id = target.closest<HTMLElement>("[data-node]")?.dataset.node;
    // A computer's own menu for web links stays. A finger cannot drag a link out, so it gets this one.
    const link = target.closest<HTMLElement>(mouse ? ".nv[data-passage] [data-wiki]" : ".nv[data-passage] :is(a[href], [data-wiki])");
    const note = link && items.find((one) => one.id === id && one.kind === "note");
    const pulled = note && pulledFrom(link, note, named);
    if (pulled) {
      const go = link.dataset.wiki ? () => act.followLink(link.dataset.wiki!, note) : pulled.piece?.text ? () => void window.open(pulled.piece!.text, "_blank", "noopener,noreferrer") : undefined;
      const here = !!pulled.box && latest.current.has(pulled.box);
      open({ x: from.clientX, y: from.clientY, title: link.innerText.slice(0, 80), groups: [[
        ...(go ? [{ label: link.dataset.wiki ? "Go there" : "Open", icon: "out" as const, reads: true as const, run: go }] : []),
        ...(!here && !viewing ? [{ label: "Put on the canvas", icon: "plus" as const, run: () => pull(pulled!) }] : []),
      ]] });
      return true;
    }
    if (target.closest("input, textarea, select, a:not(.nt a), iframe, .tools, .port, .draft")) return false;
    const shownOf = (groups: (Choice | false | undefined)[][]) => groups.map((group) => group.filter((choice) => !!choice).filter((choice) => !viewing || choice.reads)).filter((group) => group.length);
    const choose = (title: string, ...groups: (false | (Choice | false | undefined)[])[]) => {
      const badged = [target.closest<HTMLElement>("[data-frame]")?.dataset.frame, target.closest<SVGElement | HTMLElement>("[data-line]")?.dataset.line, group.size > 1 ? undefined : id].find((one) => one && state.badges[one]);
      const shown = shownOf([...groups.filter((group) => !!group), badged ? [{ label: `Take off the mark “${state.badges[badged]}”`, icon: "close", run: () => act.unmark(badged) }] : []]);
      if (!shown.length) return false;
      open({ x: from.clientX, y: from.clientY, title, groups: shown });
      return true;
    };
    /** Its rows open in the place of this menu, so that all of it fits on a phone and “Remove” is in sight. */
    const more = (label: string, icon: Choice["icon"], title: string, ...groups: (Choice | false | undefined)[][]): Choice | false => {
      const rows = shownOf(groups).flat();
      return rows.length > 0 && { label, icon, reads: true, rows, run: () => void choose(title, ...groups) };
    };
    const formats = plugins.filter((one) => one.enabled).flatMap((one) => one.exports.map((format) => ({ ...format, plugin: one.id, by: one.name })));
    /** The rows open in the place of this menu. `ids`: only these boxes. */
    const exporting = (ids?: string[]): Choice | false => {
      const rows = (ids?: string[], hidden?: boolean) => formats.map(({ id, name, plugin, print, png, by }): Choice => ({
        label: formats.some((one) => one.name === name && one.plugin !== plugin) ? `${name}, ${by}` : name, icon: "file", reads: true, run: () => act.exportTo({ plugin, format: id, print, png }, ids, hidden),
      }));
      const list = (ids?: string[], hidden?: boolean) => void choose("Export", rows(ids, hidden));
      const isHidden = (id: string) => [...items, ...conversations].some((one) => one.id === id && one.private);
      const [closed, open] = [ids?.filter(isHidden) ?? [], ids?.filter((id) => !isHidden(id))];
      if (!closed.length) return more("Export…", "out", "Export", rows(ids));
      const them = closed.length === 1 ? "it" : "them";
      return formats.length > 0 && { label: "Export…", icon: "out", reads: true, run: () => void choose("Hidden boxes", [
        { label: ids!.length === 1 ? "This box is hidden. Export it anyway…" : `${closed.length} of these ${closed.length === 1 ? "is" : "are"} hidden. Export ${them} too…`, icon: "out", reads: true, run: () => list(ids, true) },
        open!.length > 0 && { label: `Leave ${them} out…`, icon: "hidden", reads: true, run: () => list(open) },
      ]) };
    };
    const moving = (ids: string[], areaIds: string[] = []): Choice | false => ids.length + areaIds.length > 0 && more("Move to…", "out", "Move to another canvas", [
      ...tabs.filter((one) => one.id !== tab).map((one): Choice => ({ label: one.name, run: () => void moveTo(one, ids, areaIds) })),
      { label: "A new canvas", icon: "plus", run: () => void moveTo({ id: crypto.randomUUID(), name: newName(whole.tabs), fresh: true }, ids, areaIds) },
    ]);
    /** `all`: how many were chosen, when some of them stay. */
    const turning = (ids: string[], name: string, areaIds: string[] = [], all = ids.length): Choice | false => ids.length + areaIds.length > 0 && {
      label: ids.length < all ? `Turn ${ids.length} into a canvas, not the ${chosen.some(isLocked) ? "others" : "conversations"}` : "Turn into a canvas", icon: "frame", run: () => void moveTo({ id: crypto.randomUUID(), name, fresh: true }, ids, areaIds, true),
    };
    const frame = frames.find((one) => one.id === target.closest<HTMLElement>("[data-frame]")?.dataset.frame);
    if (frame) {
      const inside = belongs(frame.id, areas, latest.current);
      const given = inFrame(frame.id);
      const boxes = given.length === 1 ? "its box" : `its ${given.length} boxes`;
      const to = conversations.find((one) => one.id === lastConversation.current);
      return choose(frame.title, given.length > 0 && [
        { label: `Attach ${boxes} to a new agent`, icon: "chat", run: () => askFrame(frame.id) },
        to && given.some((one) => one !== to.id && !items.find((item) => item.id === one)?.attached.includes(to.id)) && { label: `Attach ${boxes} to “${nameOf(to)}”`, icon: "link", run: () => void connect(given, to.id, true) },
      ], [
        { label: "Rename", icon: "edit", run: () => setNaming(frame.id) },
        frame.boxes && inside.length > 0 && { label: "Turn into a frame", icon: "frame", run: () => unstack([frame.id]) },
        frame.boxes && columns.size > 1 && { label: `Turn all ${columns.size} columns into frames`, icon: "frame", run: () => unstack([...columns.keys()]) },
        !frame.boxes && inside.length > 0 && { label: "Fit to its boxes", icon: "frame", run: () => act.arrange([{ id: frame.id, ...around(inside.map((one) => latest.current.get(one)!)) }]) },
        inside.length > 1 && { label: "Choose its boxes", icon: "tidy", run: () => setGroup(new Set(inside)) },
        more("Colour…", "paint", `Colour of ${frame.title}`, colours6(frame.colour, (colour) => act.setFrame({ ...frame, colour }))),
        { label: "Duplicate", icon: "copy", run: () => void duplicate(loose(inside, true), [frame.id, ...innerOf(frame.id)]) },
        moving(loose(inside), [frame.id, ...innerOf(frame.id)]),
        turning(loose(inside), frame.title, [frame.id, ...innerOf(frame.id)]),
      ], [
        { label: `Remove the ${frame.boxes ? "column" : "frame"}, keep its boxes`, icon: "trash", run: () => removeFrame(frame) },
      ]);
    }
    const line = state.relations.find((one) => one.id === target.closest<SVGElement | HTMLElement>("[data-line]")?.dataset.line);
    if (line) return choose(line.label || "Line", [
      { label: line.label ? "Change the label" : "Add a label", icon: "edit", run: () => setLabelling(line.id) },
      { label: "Turn around", icon: "arrow", run: () => act.setRelations([{ ...line, from: line.to, to: line.from }]) },
      { label: line.plain ? "With an arrowhead" : "Without an arrowhead", icon: "line", run: () => act.setRelations([{ ...line, plain: !line.plain }]) },
    ], [{ label: "Remove the line", icon: "trash", run: () => act.setRelations([{ ...line, removed: true }]) }]);
    if (!id) return choose("Canvas", [
      { label: "New conversation here", icon: "chat", run: () => addBlank(undefined, at(from)) },
      { label: "New note here", icon: "note", run: () => void newNote(from, true) },
      { label: "New sketch here", icon: "sketch", run: () => void addSketch(from) },
      ...makers.map((one) => ({ label: `${one.create!.label} here`, icon: one.create!.icon ? { path: one.create!.icon } : "page" as const, run: () => void addOwn(one, from) })),
      { label: "New frame here", icon: "frame", run: () => { const { x, y } = at(from); addFrame({ x: toGrid(x), y: toGrid(y), w: GRID * 30, h: GRID * 20 }); } },
      { label: "New column here", icon: "column", run: () => addColumn(at(from)) },
      { label: "New canvas here", icon: "plus", run: () => void addCanvas(from) },
      comment(from),
    ], [
      { label: "Paste", icon: "file", run: () => void pasteAt(from) },
      { label: "Add files…", icon: "clip", run: () => addFiles(undefined, from) },
      { label: "Add from the folder…", icon: "folder", run: () => setFolder({ from }) },
    ], [
      conversations.some((one) => own.get(one.id)?.length) && { label: "Summarise the canvas", icon: "tidy", run: () => { const id = crypto.randomUUID(); void act.branch({ id, questionId: `${id}-1`, question: SUMMARISE }, at(from)); } },
      items.length + conversations.length > 0 && exporting(),
    ]);
    const isUp = layouts.get(id)?.open ?? startsOpen(items.find((one) => one.id === id));
    const locked = isLocked(id);
    const fold: Choice | false = !locked && { label: isUp ? "Collapse" : "Expand", icon: "chev", run: () => act.arrange([{ ...layouts.get(id), id, open: !isUp }]) };
    const mine = layouts.get(id);
    const size = !locked && !!(isUp ? mine?.w || mine?.h : mine?.lowW || mine?.lowH) && { label: "Reset its size", icon: "undo" as const, run: () => act.arrange([{ ...mine, id, ...(isUp ? { w: undefined, h: undefined } : { lowW: undefined, lowH: undefined }) }]) };
    const asked = askable(chosen);
    // Drafts are always in front, and are not stored.
    const real = chosen.filter((one) => layouts.has(one));
    const free = chosen.filter((one) => !isLocked(one));
    const notes = items.filter((one) => one.kind === "note" && group.has(one.id));
    const stackable = inOrder(free);
    const apart = [...chosenRects().keys()];
    if (group.size > 1 && group.has(id)) return choose(`${group.size} boxes`, [
      asked.length > 0 && { label: `Attach ${asked.length === 1 ? "1 box" : `${asked.length} boxes`} to a new agent`, icon: "chat", run: () => {
        const all = asked.map((one) => latest.current.get(one)!);
        void askAbout(asked, { x: Math.max(...all.map((one) => one.x + one.w)) + 110, y: Math.min(...all.map((one) => one.y)) });
        setGroup(new Set());
      } },
    ], [
      { label: "Fit to the screen", icon: "full", run: () => fit(chosen.map((one) => latest.current.get(one)!)) },
      apart.length > 0 && { label: "Tidy", icon: "tidy", run: () => tidyChosen() },
      more("Arrange…", "tidy", `Arrange ${group.size} boxes`, [
        apart.length > 1 && { label: "Align left", run: () => together(align(chosenRects(), "x")) },
        apart.length > 1 && { label: "Align top", run: () => together(align(chosenRects(), "y")) },
        apart.length > 2 && { label: "Space evenly down", run: () => together(spread(chosenRects(), "y")) },
        apart.length > 2 && { label: "Space evenly across", run: () => together(spread(chosenRects(), "x")) },
      ], real.length ? order(real) : []),
      { label: `Frame around ${group.size} boxes`, icon: "frame", run: () => { addFrame(around(chosen.map((one) => latest.current.get(one)!))); setGroup(new Set()); } },
      stackable.length > 0 && { label: `Column with ${stackable.length === 1 ? "1 box" : `${stackable.length} boxes`}`, icon: "column", run: () => { const all = stackable.map((one) => latest.current.get(one)!); addColumn({ x: Math.min(...all.map((one) => one.x)), y: Math.min(...all.map((one) => one.y)) }, stackable); setGroup(new Set()); } },
      notes.length > 0 && more("Colour…", "paint", notes.length < chosen.length ? "Colour of the notes" : "Colour", colours6(sameOf(notes.map((one) => one.colour)), (colour) => act.setColour(notes.map((one) => one.id), colour))),
      loose(chosen, true).length > 0 && { label: loose(chosen, true).length < chosen.length ? `Duplicate ${loose(chosen, true).length}, not the conversations` : "Duplicate", icon: "copy", run: () => void duplicate(loose(chosen, true), chosenAreas) },
      moving(loose(chosen), chosenAreas),
      turning(loose(chosen), newName(whole.tabs), chosenAreas, chosen.length),
      real.length > 0 && exporting(real),
      real.length > 0 && locks(real),
    ], [
      free.length > 0 && { label: free.length < chosen.length ? `Remove ${free.length}, keep the locked` : `Remove ${group.size} boxes`, icon: "trash", run: () => latestRemove.current() }]);
    const item = items.find((one) => one.id === id);
    if (item) {
      const to = conversations.find((one) => one.id === lastConversation.current);
      const plain = plainChoice(item, plugins);
      return choose(item.title, [
        canOpen(item, plugins) && { label: "Open full screen", icon: "full", reads: true, run: () => act.openReader(id) },
        plain && { ...plain, icon: "file", reads: true },
        item.kind === "link" && { label: "Open link", icon: "full", reads: true, run: () => void window.open(item.text, "_blank", "noopener,noreferrer") },
        !isBareLink(item) && fold,
      ], [
        !!refs.get(id)?.from && { label: "Continue here", icon: "branch", run: () => goOnHere(id) },
        { label: "Attach to a new agent", icon: "chat", run: () => { const rect = latest.current.get(id)!; addBlank(undefined, { x: rect.x + rect.w + 110, y: rect.y }, [id]); } },
        comment(from),
        to && !item.attached.includes(to.id) && item.text !== `box/${to.id}` && { label: `${lasts(item) ? "Connect" : "Attach"} to “${nameOf(to)}”`, icon: "link", run: () => connect([id], to.id) },
        ...conversations.filter((one) => item.attached.includes(one.id)).slice(0, 5).map((one): Choice => ({ label: `Disconnect from “${nameOf(one)}”`, icon: "close", run: () => act.attach([id], one.id, false) })),
      ], [
        more("Copy…", "copy", `Copy from ${item.title}`, [
          ...[...copiesOf(item), referenceToItem(project, item)].map(copying),
          !!item.file && { label: "Save a copy", icon: "save", reads: true, run: () => act.saveFile(item) },
        ]),
        item.kind === "note" && more("Colour…", "paint", `Colour of ${item.title}`, colours6(item.colour, (colour) => act.setColour([id], colour))),
        { label: "Duplicate", icon: "copy", run: () => void duplicate([id]) },
        moving(loose([id])),
        exporting([id]),
        !item.private && pin(id, item.pinned),
        locked && locks([id]),
        more("More…", "more", `More for ${item.title}`, [
          textChoice(item) && { label: textChoice(item)!, icon: "file", run: () => act.readItem(id) },
          service && canHearAgain(item) && { label: `Transcribe again with ${service.name}`, icon: "file", run: () => void act.hear(id, service.id) },
          hide(id, item.private),
        ], [size, ...order([id]), !locked && locks([id])]),
      ], [
        !locked && { label: "Remove", icon: "trash", run: () => act.removeItem(id) },
        // Without a Trash it would be gone at once. There it goes by way of the bin, which asks.
        state.folder.trash && !locked && !!item.own && !!item.path && { label: "Move its file to the Trash", icon: "trash", run: () => act.trashItem(id) },
      ]);
    }
    const conversation = conversations.find((one) => one.id === id);
    // A long press on an answer marks its words.
    if (!conversation || !(mouse || target.closest(".hd, .med"))) return false;
    const pointed = own.get(id)?.find((one) => one.id === target.closest<HTMLElement>("[data-ex]")?.dataset.ex);
    const said = answerOf(pointed) ? pointed : own.get(id)?.findLast((one) => answerOf(one));
    const answer = own.get(id)?.findLast((one) => one.closed && one.sent);
    const tell = (what: "rename" | "settings") => void nodeOf(id)?.dispatchEvent(new CustomEvent("wanderful:change", { detail: what }));
    return choose(nameOf(conversation), [
      { label: "Open full screen", icon: "full", reads: true, run: () => act.openReader(id) },
      fold,
    ], [
      answer && { label: "Branch from the latest answer", icon: "branch", run: () => addBlank(answer.id) },
      comment(from),
      { label: "Add files to the next question…", icon: "clip", run: () => addFiles(id) },
      answer && { label: "Save as a note", icon: "note", run: () => {
        const rect = latest.current.get(id)!;
        const spot = clear({ x: rect.x, y: rect.y + rect.h + 40, w: ITEM_WIDTH, h: 200 }, inTheWay());
        act.saveAsNote(id, { id: crypto.randomUUID(), x: Math.round(spot.x), y: Math.round(spot.y), open: true });
      } },
    ], [
      more("Copy…", "copy", `Copy from ${nameOf(conversation)}`, [
        said && copying({ label: said === pointed ? "This answer" : "Latest answer", said: "Copied the answer", type: "text/plain", from: () => answerOf(said) }),
        answer && copying(allOf(conversation)),
        copying(referenceTo(project, { box: id }, nameOf(conversation), "Reference")),
        pointed?.closed && pointed.sent && copying(referenceTo(project, { box: id, answer: pointed.id }, shortly(pointed.question), "Reference to this answer")),
      ]),
      exporting([id]),
    ], [
      { label: "Model and permissions…", icon: "cog", run: () => tell("settings") },
      { label: "Rename", icon: "edit", run: () => tell("rename") },
      !conversation.private && pin(id, conversation.pinned),
      locked && locks([id]),
      more("More…", "more", `More for ${nameOf(conversation)}`, [hide(id, conversation.private)], [size, ...order([id]), !locked && locks([id])]),
    ], [
      !locked && { label: "Remove", icon: "trash", run: () => act.remove(id) },
    ]);
  };
  offers.current = () => {
    if (covered) return [];
    const { left, top, width, height } = stage.current!.getBoundingClientRect();
    const middle = { clientX: left + width / 2 - 125, clientY: top + height / 3 };
    const of = (target: Element | null | undefined, from: { clientX: number; clientY: number }, named: boolean) => {
      let first: MenuAt | undefined;
      // What a row opens later is an ordinary menu.
      if (target) openMenu(target, from, true, (menu) => { if (first) setMenu(menu); else first = menu; });
      return first ? commandsOf(first, named ? first.title : undefined) : [];
    };
    const box = nodeOf(active)?.querySelector(".hd");
    const at = box?.getBoundingClientRect();
    return [
      ...of(box, at ? { clientX: at.left + 20, clientY: at.bottom } : middle, true),
      ...of(stage.current, middle, false),
      { label: "Show everything", icon: "full", run: () => fit() },
      ...(bare || viewing || conversations.length + items.length < 2 ? [] : [{ label: "Organize", icon: "tidy" as const, run: tidy }]),
    ];
  };
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; fired: boolean }>({ fired: false });
  const endPress = () => clearTimeout(press.current.timer);
  useEffect(() => endPress, []);

  // What a first finger had begun is dropped when the second one lands, and a pinch is not a tap.
  const pinching = useRef(() => {});
  pinching.current = () => {
    endPress();
    moved.current = true;
    setPointer(undefined);
    setOver(undefined);
    setLand(undefined);
    setPort(undefined);
    setDrag({ type: "pinch" });
  };
  const pinched = useRef(() => {});
  pinched.current = () => {
    moved.current = false;
    if (dragging.current?.type === "pinch") setDrag(undefined);
  };

  /** Those of these boxes that can stand in a column, from the top down. */
  const inOrder = (ids: string[]) => {
    const rectOf = (id: string) => still.current.get(id)!;
    return ids.filter((id) => items.some((item) => item.id === id)).sort((a, b) => rectOf(a).y - rectOf(b).y || rectOf(a).x - rectOf(b).x);
  };
  /** What moves along with a frame. */
  const inside = (id: string) => {
    const area = areas.get(id)!;
    // A column takes all of its boxes, also locked ones.
    return { along: belongs(id, areas, still.current).filter((one) => inColumn.has(one) || !isLocked(one)), inner: innerOf(id) };
  };
  /**
   * In the bare look there is no title to take hold of. So a box that is not the chosen one is moved by any part of it, and the
   * first click only chooses it. What needs an answer and what belongs to the frame work at once.
   */
  const isShut = (target: Element) => {
    const id = target.closest<HTMLElement>("[data-node]")?.dataset.node;
    return bare && !viewing && !!id && id !== active && latest.current.has(id) && !target.closest("input, textarea, select, .askbox, .hd button:not(.nt), .rz, .tall, .port, .draft");
  };
  const down = (event: ReactPointer) => {
    endPress();
    press.current.fired = false;
    if (event.button !== 0) return;
    const target = event.target as Element;
    const finger = event.pointerType !== "mouse";
    // Shift draws a band around boxes, or adds the one that is clicked. In words that can be marked it means what it always does.
    if (event.shiftKey && event.isPrimary && !viewing && !target.closest("input, textarea, select, .tools, .port, .draft .cp, .on .ans, .on .nv, .on .sk")) {
      moved.current = false;
      const focus = document.activeElement as HTMLElement | null;
      if (stage.current!.contains(focus)) focus!.blur();
      return setDrag({ type: "band", x: event.clientX, y: event.clientY, from: at(event), to: at(event), before: group });
    }
    byFinger.current = event.pointerType === "touch";
    // The second finger of a pinch.
    if (finger && !event.isPrimary) return;
    if (finger) {
      const from = { clientX: event.clientX, clientY: event.clientY };
      press.current.timer = setTimeout(() => {
        if (moved.current || !openMenu(target, from)) return;
        press.current.fired = true;
        setDrag(undefined);
      }, 500);
    }
    moved.current = false;
    const start = { x: event.clientX, y: event.clientY };
    // Nothing can be moved, so the map moves instead.
    if (viewing && target.closest("[data-drag], [data-frame]")) return setDrag({ type: "pan", ...start, from: cam.current });
    if (target.closest(".port") && port) {
      const { left, top } = target.closest<HTMLElement>(".port")!.style;
      return setDrag({ type: "link", id: port.id, exchange: port.exchange, ...start, from: { x: parseFloat(left), y: parseFloat(top) } });
    }
    const giver = target.closest<HTMLElement>("[data-give]")?.dataset.give;
    const giving = giver && areas.get(giver);
    if (giving) return setDrag({ type: "link", id: giver, ...start, from: { x: giving.x + giving.w, y: giving.y + giving.h / 2 } });
    const area = target.closest<HTMLElement>("[data-frame]");
    const from = area && areas.get(area.dataset.frame!);
    if (from) {
      const [id, size] = [area.dataset.frame!, area.dataset.corner !== undefined];
      if (!size && chosenAreas.includes(id)) return setDrag({ type: "area", id, ...start, from, to: from, size, along: chosen.filter((one) => !isLocked(one) || inColumn.has(one)), inner: chosenAreas.filter((one) => one !== id) });
      if (group.size) setGroup(new Set());
      return setDrag({ type: "area", id, ...start, from, to: from, size, ...(size ? { along: [], inner: [] } : inside(id)) });
    }
    const under = target.closest<HTMLElement>("[data-node]")?.dataset.node;
    // The corner is small for a finger, and smaller the further the map is zoomed out. The chosen box can be taken from just outside it too.
    if (finger && !viewing && !target.closest("input, textarea, select, .tools, .sk")) {
      // A button there is still pressed by a tap. In a calm look only the chosen box shows its corner. A draft has none.
      const corner = [active, calm ? undefined : under].find((id) => id && !isLocked(id) && !live.some((blank) => blank.id === id) && latest.current.has(id) && atCorner(latest.current.get(id)!, at(event), cam.current.z, id === active));
      if (corner) {
        const from = latest.current.get(corner)!;
        return setDrag({ type: "size", id: corner, ...start, from, to: from });
      }
    }
    // A locked box holds nothing: the map moves, except where words are marked or something is drawn in the chosen one.
    if (under && isLocked(under) && !target.closest("input, textarea, select, .fm, .on .ans, .on .nv, .on .sk")) return setDrag({ type: "pan", ...start, from: cam.current });
    const size = target.closest<HTMLElement>("[data-size]");
    const handle = target.closest<HTMLElement>("[data-drag]");
    const id = size?.dataset.size ?? handle?.dataset.drag ?? (!finger && isShut(target) ? under : undefined);
    if (id && !target.closest("input, .ib")) {
      const from = latest.current.get(id)!;
      if (size) return setDrag({ type: "size", id, ...start, from, to: from });
      if (!group.has(id) && group.size) setGroup(new Set());
      return setDrag({ type: "node", id, ...start, from, to: from, along: group.has(id) ? [...group].filter((one) => one !== id && latest.current.has(one) && !isLocked(one)) : [], areas: group.has(id) ? chosenAreas : [] });
    }
    // With a finger, a box that is not the current one does not hold the map still.
    if (!target.closest(finger ? "input, textarea, .tools" : "[data-node], input, textarea, .tools")) setDrag({ type: "pan", ...start, from: cam.current });
  };
  const over = (event: ReactPointer) => {
    mouse.current = { clientX: event.clientX, clientY: event.clientY };
    const now = dragging.current;
    if (!now || now.type === "pinch") return;
    const [dx, dy] = [event.clientX - now.x, event.clientY - now.y];
    if (!moved.current && Math.hypot(dx, dy) < (event.pointerType === "mouse" ? 4 : 9)) return;
    endPress();
    if (!moved.current) {
      moved.current = true;
      stage.current!.setPointerCapture(event.pointerId);
      if (now.type !== "link") setPort(undefined);
    }
    const { z } = cam.current;
    if (now.type === "band") {
      const to = at(event);
      setDrag({ ...now, to });
      const mine = new Set([...now.before, ...inBand(now.from, to, still.current).filter((id) => !isLocked(id))]);
      const band = { x: Math.min(now.from.x, to.x), y: Math.min(now.from.y, to.y), w: Math.abs(to.x - now.from.x), h: Math.abs(to.y - now.from.y) };
      chooseWith(mine, [...areas].flatMap(([id, area]) => {
        const all = belongs(id, areas, still.current).filter((one) => !isLocked(one));
        // A band that was drawn inside of it means its boxes.
        return holds(band, area) || (all.length > 0 && all.every((one) => mine.has(one)) && !holds(area, band)) ? [id] : [];
      }));
    }
    else if (now.type === "pan") move({ ...now.from, x: now.from.x + dx, y: now.from.y + dy });
    else if (now.type === "node") {
      const line = snap && !event.altKey ? (at: number) => toGrid(at, grid) : (at: number) => at;
      setDrag({ ...now, to: { ...now.from, x: line(now.from.x + dx / z), y: line(now.from.y + dy / z) } });
      tabUnder(event);
      const all = [now.id, ...now.along];
      const onto = event.altKey || now.areas.length ? undefined : underBox(all, event);
      setOver(onto);
      setLand(onto || now.areas.length || !inOrder(all).length ? undefined : landAt(all, event));
    }
    else if (now.type === "area") {
      const line = snap && !event.altKey ? (at: number) => toGrid(at, grid) : (at: number) => at;
      const { x, y, w, h } = now.from;
      if (!now.size) tabUnder(event);
      setDrag({ ...now, to: now.size ? { x, y, w: Math.max(GRID * (columns.has(now.id) ? 8 : 6), line(x + w + dx / z) - x), h: Math.max(GRID * 4, line(y + h + dy / z) - y) } : { ...now.from, x: line(x + dx / z), y: line(y + dy / z) } });
    }
    else if (now.type === "size") {
      // Its far edges go to the grid.
      const line = (from: number, size: number) => (snap && !event.altKey ? toGrid(from + size, grid) - from : size);
      const { x, y, w, h } = now.from;
      setDrag({ ...now, to: { ...now.from, w: inColumn.has(now.id) ? w : Math.max(200, line(x, w + dx / z)), h: tall(now.id) ? Math.max(isOpen(now.id) ? Math.min(140, wordsHeight(nodeOf(now.id))) : 100, line(y, h + dy / z)) : h } });
    }
    else {
      setPointer(at(event));
      setOver(relates(now.id, linked(now.id), event) ?? (now.exchange ? undefined : targetAt(event)));
    }
  };
  /** The conversation or draft that notes, files, links or pictures are held over, when one of them is not connected to it yet. */
  const underBox = (ids: string[], event: ReactPointer) => {
    const held = items.filter((one) => ids.includes(one.id));
    if (!held.length) return undefined;
    const { x, y } = at(event);
    return [...live.filter((one) => held.some(({ id }) => !one.items?.includes(id))), ...conversations.filter((one) => held.some(({ attached }) => !attached.includes(one.id)))].filter((one) => !ids.includes(one.id)).find((one) => {
      const box = still.current.get(one.id);
      return box && x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h;
    })?.id;
  };
  const isOpen = (id: string) => layouts.get(id)?.open ?? startsOpen(items.find((one) => one.id === id));
  /** Collapsed notes, files and pictures are only their title, and some links are never more, so just their width can change. */
  const tall = (id: string) => (isOpen(id) && !items.some((one) => one.id === id && isBareLink(one))) || conversations.some((one) => one.id === id);
  const sized = (id: string, { w, h }: Rect): NodeLayout => ({ ...layouts.get(id), id, ...(isOpen(id) ? { ...(!inColumn.has(id) && { w }), ...(tall(id) && { h, roomy: h > wordsHeight(nodeOf(id)) + 4 || undefined }) } : { lowW: w, lowH: tall(id) ? h : undefined }) });
  /** What boxes have to go past when they are put down at `rects`: all others but the background and what they lie right on. */
  const past = (ids: string[], rects: Rect[], on: typeof isOn = bare ? isOn : () => false, moving: string[] = []) => [...[...held].flatMap(([one, other]) => (ids.includes(one) || isBackground(layers.get(one)) || rects.some((rect) => on(rect, other)) ? [] : [other])), ...[...columns].flatMap(([id, { area }]) => (moving.includes(id) ? [] : [area]))];
  const spotFor = ({ x, y }: Rect) => ({ x: Math.round(x), y: Math.round(y) });
  /** `leaving`: what is taken out of a column. Stores one box, and the others where they are shown now, so nothing else moves when it is gone from its old place. */
  const keep = (rects: Map<string, Rect>, moved: NodeLayout[], leaving: string[] = []) => {
    const others = [...conversations, ...items].flatMap(({ id }) => {
      const [rect, node] = [rects.get(id), layouts.get(id)];
      if (moved.some((box) => box.id === id) || inColumn.has(id) || !rect || (node?.x === rect.x && node.y === rect.y)) return [];
      return [{ ...node, id, x: rect.x, y: rect.y }];
    });
    const less = letGo(leaving);
    if (less.length) act.setFrames(less, [...moved, ...others]);
    else act.arrange([...moved, ...others]);
  };
  /** Moves boxes as one, and frames with them, on to where none is in the way of another. */
  const carry = (mine: string[], way: { from: Rect; to: Rect }, areaIds: string[] = [], exact = false) => {
    const [all, areasTo] = [carried(mine, way), carried(areaIds, way, areas)];
    const rects = mine.map((id) => all.get(id)!);
    together(new Map(mine.map((id, i) => [id, rects[i]!])), new Map(areaIds.map((id) => [id, areasTo.get(id)!])), exact ? [] : past(mine, rects, undefined, areaIds), mine.filter((id) => !areaIds.some((one) => areas.get(one)?.boxes?.includes(id))));
  };
  /** Puts boxes where they are wanted, as one, or as near to it as there is room beside `others`. Nothing else moves. */
  const together = (mine: ReadonlyMap<string, Rect>, areasTo: ReadonlyMap<string, Rect> = new Map(), others = past([...mine.keys()], [...mine.keys()].map((id) => held.get(id)!), covers), leaving: string[] = []) => {
    const by = mine.size ? shift([...mine.values()], others) : { x: 0, y: 0 };
    const further = ([id, rect]: [string, Rect]) => ({ id, ...spotFor({ ...rect, x: rect.x + by.x, y: rect.y + by.y }) });
    const z = putDown(new Map([...mine].map(([id, rect]) => [id, { ...rect, x: rect.x + by.x, y: rect.y + by.y }])), held, boxes);
    const places = new Map([...mine].map(further).map((node) => [node.id, { ...node, z: z.get(node.id) }]));
    setBlanks((all) => all.map((blank) => { const to = places.get(blank.id); return to ? { ...blank, at: { x: to.x, y: to.y }, z: to.z } : blank; }));
    const nodes = [...[...areasTo].map(further), ...[...places.values()].filter(({ id }) => !live.some((blank) => blank.id === id))];
    keep(still.current, nodes.map((node) => ({ ...layouts.get(node.id), ...node })), leaving);
  };
  const up = (event: ReactPointer) => {
    endPress();
    const now = dragging.current;
    if (!now || now.type === "pinch") return;
    setDrag(undefined);
    setPointer(undefined);
    setOver(undefined);
    setLand(undefined);
    const onTab = moved.current && event.type !== "pointercancel" && (now.type === "node" || (now.type === "area" && !now.size)) ? tabUnder(event) : undefined;
    tabUnder();
    if (now.type === "band" && !moved.current && event.type !== "pointercancel") {
      const id = nodeAt(event);
      press.current.fired = true; // the click that follows does nothing more
      if (!id) return;
      const next = new Set(group.size || !latest.current.has(active) ? group : [active]);
      if (!next.delete(id)) next.add(id);
      return setGroup(next);
    }
    if (!moved.current || event.type === "pointercancel") return;
    setTimeout(() => (moved.current = false)); // after the click that may follow
    if (onTab && now.type === "area") return void moveTo(onTab, loose(now.along), [now.id, ...now.inner]);
    if (onTab && now.type === "node") {
      const mine = loose([now.id, ...now.along]);
      return mine.length ? void moveTo(onTab, mine, now.areas) : fail(new Error("Conversations stay on their canvas."));
    }
    if (now.type === "link") {
      const about = linked(now.id);
      const end = relates(now.id, about, event);
      if (end) return relate(areas.has(now.id) ? [now.id] : about, end);
      if (!about.length) return;
      if (now.exchange && about.length < 2) return addBlank(now.exchange, at(event));
      const to = targetAt(event);
      if (to) return about.includes(to) ? undefined : void connect(about, to);
      return nodeAt(event) ? undefined : void askAbout(about, at(event));
    }
    if (now.type === "area") return now.size ? act.arrange([{ id: now.id, ...spotFor(now.to), w: Math.round(now.to.w), h: Math.round(now.to.h) }]) : carry(now.along, now, [now.id, ...now.inner], event.altKey);
    if (now.type !== "node" && now.type !== "size") return;
    if (now.type === "node" && now.areas.length) return carry([now.id, ...now.along], now, now.areas, event.altKey);
    if (now.type === "node" && now.along.length) {
      const all = [now.id, ...now.along];
      const to = event.altKey ? undefined : underBox(all, event);
      const [spot, held] = [to ? undefined : landAt(all, event), inOrder(all)];
      if (spot && held.length) return putIn(spot.column, held, spot.index);
      if (!to) return carry(all, now, [], event.altKey);
      // Dropped on a conversation, they are connected and go back to where they were.
      const unplaced = askable(all).filter((id) => layouts.get(id)?.x === undefined);
      if (unplaced.length) keep(still.current, unplaced.map((id) => ({ ...layouts.get(id), id, ...spotFor(still.current.get(id)!) })));
      return void connect(askable(all), to, true);
    }
    const { x, y, w, h } = now.to;
    const layerAt = (rect: Rect) => putDown(new Map([[now.id, rect]]), held, boxes).get(now.id);
    if (blanks.some((blank) => blank.id === now.id)) return setBlanks(blanks.map((blank) => (blank.id === now.id ? { ...blank, at: { x, y }, z: layerAt(now.to) } : blank)));
    // Only a box that got larger makes others move, and only what is in its way.
    if (now.type === "size") keep(settle(new Map(still.current).set(now.id, now.to), now.id, placed, columnAreas), [{ ...sized(now.id, now.to), x, y }]);
    else {
      // Dropped on a conversation, it is connected and goes back to where it was.
      const to = event.altKey ? undefined : underBox([now.id], event);
      if (to) {
        // One that was never moved has no place of its own yet, and could go elsewhere once connected.
        if (layouts.get(now.id)?.x === undefined) keep(still.current, [{ ...layouts.get(now.id), id: now.id, ...spotFor(now.from) }]);
        return connect([now.id], to, true);
      }
      const spot = inOrder([now.id]).length ? landAt([now.id], event) : undefined;
      if (spot) return putIn(spot.column, [now.id], spot.index);
      // Where it was dropped, also right on another box. Only one that lies a little over an edge goes beside it, and with Alt not even that.
      const others = event.altKey ? [] : past([now.id], [now.to]);
      const free = nearest(now.to, others);
      const rect = snap && !event.altKey ? snapped(free, others, grid) : free;
      keep(still.current, [{ ...layouts.get(now.id), id: now.id, ...spotFor(rect), z: layerAt(rect) }], [now.id]);
    }
  };
  /** A click that ends a drag is not a click. */
  const click = (event: React.MouseEvent) => {
    if (moved.current || press.current.fired) {
      moved.current = press.current.fired = false;
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    const target = event.target as HTMLElement;
    // What is chosen stays so for what the menu, or the list of skills, does with it.
    if (target.closest(".cm, .slash, .easel, .drawn, .pop")) return;
    if (byFinger.current) pointAt(target);
    if (group.size && !target.closest(".tools")) setGroup(new Set());
    const id = target.closest<HTMLElement>("[data-node]")?.dataset.node;
    if (!target.closest("[data-node], .frame, .tools, .port, .cut, .hit, .said") && active) return setActive(undefined);
    // Without a press of the mouse it comes from the keyboard, where the focus says already what is meant.
    const shut = event.detail > 0 && isShut(target);
    if (shut) { event.preventDefault(); event.stopPropagation(); }
    if (id && id !== active && (conversations.some((item) => item.id === id) || items.some((item) => item.id === id)) && (shut || !target.closest("button, a, mark"))) {
      setFocusItem(undefined);
      setActive(id);
    }
  };
  const chosen = [...group].filter((id) => shown.has(id));
  /** Without what is locked or in a column. */
  const chosenRects = () => new Map(chosen.filter((id) => !isLocked(id) && !inColumn.has(id)).map((id) => [id, still.current.get(id)!]));
  const removeChosen = () => {
    const [talks, others] = [conversations, items].map((all) => all.filter((one) => group.has(one.id) && !isLocked(one.id)).map((one) => one.id)) as [string[], string[]];
    // A draft with words in it stays: taking it away could not be undone.
    setBlanks((all) => all.filter((blank) => !group.has(blank.id) || localStorage.getItem(`draft:blank:${blank.id}`)?.trim()));
    if (talks.length + others.length) act.removeAll(talks, others);
    setGroup(new Set());
  };
  useEffect(() => { if (viewing) { setGroup(new Set()); setPainting(false); } }, [viewing]);
  // ⌘A or Ctrl+A chooses the boxes, and not the words of the whole page. In a field with words in it, it is about those.
  const chooseAll = useRef(() => {});
  chooseAll.current = () => { if (!viewing) chooseWith(new Set([...shown.keys()].filter((id) => !isLocked(id))), [...areas.keys()]); };
  useEffect(() => {
    if (covered) return;
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "a" || document.querySelector("dialog[open]")) return;
      const field = (event.target as Element).closest?.<HTMLElement>("input, textarea, select, [contenteditable]");
      if (field && !(field instanceof HTMLTextAreaElement && !field.value && field.closest("[data-node]"))) return;
      event.preventDefault();
      // So that the next key, such as Delete, is about the boxes.
      field?.blur();
      getSelection()?.removeAllRanges();
      chooseAll.current();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [covered]);
  // ⌘D or Ctrl+D copies what is chosen, and not the page to the bookmarks.
  const copyChosen = useRef<(target: Element) => boolean>(() => false);
  copyChosen.current = (target) => {
    if (viewing) return false;
    const frame = frames.find((one) => one.id === target.closest<HTMLElement>("[data-frame]")?.dataset.frame);
    const ids = group.size ? loose(chosen, true) : frame ? loose(belongs(frame.id, areas, still.current), true) : loose([active], true);
    if (!ids.length && !frame) return false;
    // Saves what was written just now, so that it is in the copy too.
    (document.activeElement as HTMLElement | null)?.blur();
    void duplicate(ids, frame && !group.size ? [frame.id, ...innerOf(frame.id)] : []);
    return true;
  };
  useEffect(() => {
    if (covered) return;
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat || event.key.toLowerCase() !== "d" || document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement;
      const field = target.closest?.<HTMLElement>("input, textarea, select, [contenteditable]");
      // A click on a box puts the cursor in a field of it. There, Ctrl+D on a Mac takes a letter away.
      if (field && (!field.matches("[data-node] textarea") || (ON_A_MAC && !event.metaKey))) return;
      if (!copyChosen.current(target)) return;
      event.preventDefault();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [covered]);
  const latestRemove = useRef(removeChosen);
  latestRemove.current = removeChosen;
  useEffect(() => {
    if (!chosen.length || covered) return;
    const key = (event: KeyboardEvent) => {
      if ((event.target as Element).closest?.("dialog, input, textarea, select, [contenteditable]")) return;
      if (event.key === "Escape") setGroup(new Set());
      else if (event.key === "Delete" || event.key === "Backspace") latestRemove.current();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [chosen.length > 0, covered]);
  const boxOfFresh = (target: Element) => (target.matches("textarea[data-fresh]") ? target.closest<HTMLElement>("[data-node]")?.dataset.node : undefined);
  /** With a box chosen and no words marked, this copies the box: its words, or a reference to it when it has none. */
  const copyBox = (event: React.ClipboardEvent) => {
    const id = (event.target as HTMLElement).dataset.nodeTitle ?? boxOfFresh(event.target as Element);
    if (!id || group.size || getSelection()?.isCollapsed === false) return;
    const [item, talk] = [items.find((one) => one.id === id), conversations.find((one) => one.id === id)];
    if (item) act.copy(copiesOf(item)[0] ?? referenceToItem(project, item));
    else if (talk && own.get(id)?.length) act.copy(allOf(talk));
    else return;
    event.preventDefault();
  };
  const keys = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented) return;
    // The question field of a chosen box, before anything was written in it.
    const id = (event.target as HTMLElement).dataset.nodeTitle ?? boxOfFresh(event.target as Element);
    const frame = frames.find((one) => one.id === (event.target as HTMLElement).dataset.frame);
    const step = { ArrowLeft: [-grid, 0], ArrowRight: [grid, 0], ArrowUp: [0, -grid], ArrowDown: [0, grid] }[event.key];
    const rect = frame ? areas.get(frame.id) : id && latest.current.get(id);
    if (!rect) return;
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const box = (event.target as HTMLElement).getBoundingClientRect();
      openMenu(event.target as HTMLElement, { clientX: box.left, clientY: box.bottom });
    } else if (frame) {
      if (step) {
        const { along, inner } = inside(frame.id);
        const mine = along.map((one) => held.get(one)!);
        const others = past(along, mine, covers, [frame.id, ...inner]);
        let far = 1;
        while (!event.altKey && far < 500 && !fits(mine, others, step[0]! * far, step[1]! * far)) far++;
        carry(along, { from: rect, to: { ...rect, x: rect.x + step[0]! * far, y: rect.y + step[1]! * far } }, [frame.id, ...inner], true);
      } else if (event.key === "Delete" || event.key === "Backspace") removeFrame(frame);
      else return;
      event.preventDefault();
    } else if (!id) {
      return;
    } else if (step) {
      event.preventDefault();
      if (isLocked(id)) return;
      const column = [...columns].find(([, one]) => one.rects.has(id));
      if (column) {
        const [to, { area }] = column;
        // Up and down in its order, and to the sides out of the column.
        if (step[1]) return putIn(to, [id], Math.max(0, area.boxes!.indexOf(id) + Math.sign(step[1]!)));
        const beside = nearest({ ...rect, x: step[0]! > 0 ? area.x + area.w + GRID : area.x - GRID - rect.w }, past([id], [rect], covers));
        return keep(still.current, [{ ...layouts.get(id), id, ...spotFor(beside), z: undefined }], [id]);
      }
      // Past a box that is in the way, in the same direction. With Alt right onto it.
      const to = { ...rect, x: rect.x + step[0]!, y: rect.y + step[1]! };
      const others = event.altKey ? [] : past([id], [rect], covers);
      for (let tries = 0; tries < 500 && nearest(to, others) !== to; tries++) [to.x, to.y] = [to.x + step[0]!, to.y + step[1]!];
      keep(still.current, [{ ...layouts.get(id), id, ...spotFor(to), z: putDown(new Map([[id, to]]), held, boxes).get(id) }]);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      if (items.some((item) => item.id === id)) act.removeItem(id);
      else act.remove(id);
    }
  };

  /** Conversations as trees, and beside them what belongs to them. */
  const tidied = (loose: Box[]) => {
    // What an answer made stands beside it, like a branch.
    const made = new Set(madeLines.map((line) => line.to));
    const given = new Set(items.filter((item) => !made.has(item.id)).map((item) => item.id));
    return organize(
      loose.map((box) => ({ ...box, at: rects.get(box.id), ...(given.has(box.id) && { parent: undefined, to: itemLines.filter((line) => line.from === box.id).map((line) => line.to) }) })),
      state.relations.filter((one) => !one.removed).map((one) => [one.from, one.to] as const),
    );
  };
  /** Tidies the chosen boxes where they are. */
  const tidyChosen = () => {
    // The background stays under them.
    const mine = boxes.filter((box) => group.has(box.id) && !isLocked(box.id) && !inColumn.has(box.id) && !isBackground(box.z));
    if (!mine.length) return;
    const [before, places] = [mine.map((box) => still.current.get(box.id)!), tidied(mine)];
    const corner = (side: "x" | "y", all: Iterable<Rect>) => Math.min(...[...all].map((rect) => rect[side]));
    const [dx, dy] = (["x", "y"] as const).map((side) => (snap ? (at: number) => toGrid(at, grid) : Math.round)(corner(side, before) - corner(side, places.values()))) as [number, number];
    together(new Map([...places].map(([id, at]) => [id, { ...at, x: at.x + dx, y: at.y + dy }])));
  };
  const tidy = () => {
    // What is in a frame keeps its place in there. What is on or under another box, in the background or locked was put there by the user, and stays.
    const kept = new Set([...[...areas.keys()].flatMap((id) => belongs(id, areas, rects)), ...piled(rects), ...boxes.filter((box) => isBackground(box.z) || isLocked(box.id)).map((box) => box.id)]);
    const places = tidied(boxes.filter((box) => !kept.has(box.id)));
    // Frames and columns come closer together and stand in line, with what is in them as it is.
    const groups = wholes();
    const near = apart(groups.map(({ id }) => { const was = withTitle(areas.get(id)!); return { id, was, w: was.w, h: was.h }; }), true);
    const moved = new Map<string, Rect>();
    for (const { id, mine, inner } of groups) {
      const [was, at] = [areas.get(id)!, near.get(id)!];
      for (const one of [id, ...inner, ...mine]) { const from = areas.get(one) ?? rects.get(one)!; moved.set(one, { ...from, x: from.x + at.x - was.x, y: from.y + at.y + GRID * 2 - was.y }); }
    }
    if (!places.size && !groups.length) return;
    const before = cam.current;
    const taken = [...[...areas].map(([id, area]) => withTitle(moved.get(id) ?? area)), ...[...kept].map((id) => moved.get(id) ?? rects.get(id)!)];
    // The loose boxes, such as the conversation that made the groups, stand to the left of them.
    const start = groups.length && places.size ? { x: toGrid(Math.min(...taken.map((one) => one.x)) - Math.max(...[...places.values()].map((one) => one.x + one.w))) - GRID * 4, y: toGrid(Math.min(...taken.map((one) => one.y))) } : { x: 0, y: 0 };
    for (const [id, at] of places) places.set(id, { ...at, x: at.x + start.x, y: at.y + start.y });
    const by = taken.length && places.size ? shift([...places.values()], taken) : { x: 0, y: 0 };
    for (const [id, at] of places) places.set(id, { ...at, x: at.x + by.x, y: at.y + by.y });
    act.arrange([
      ...[...conversations, ...items].filter(({ id }) => places.has(id)).map(({ id }) => ({ ...layouts.get(id), id, x: places.get(id)!.x, y: places.get(id)!.y, z: undefined })),
      ...[...moved].filter(([id]) => !inColumn.has(id) && !places.has(id)).map(([id, rect]) => ({ ...layouts.get(id), id, ...spotFor(rect) })),
    ], {
      said: groups.length ? "Organized the canvas" : "Organized the boxes",
      // It zooms out to show all of them, so the way back is also to where the user was. Not when another canvas is open by then.
      back: () => { if (world.current?.isConnected) move(before); },
    });
    setBlanks(blanks.map((blank) => ({ ...blank, at: places.get(blank.id) ?? blank.at })));
    setTimeout(() => fit(), 60);
  };

  // Solid: an agent was given it. Dashed: it goes with the next question.
  const itemLines: Line[] = items.flatMap((item) => [
    // One line for each conversation it was given to or is connected to: dashed while something waits to be sent.
    ...conversations.flatMap((one) => {
      const next = item.attached.includes(one.id) && !!due.get(one.id)?.some((waits) => waits.id === item.id && !waits.had);
      const joined = item.attached.includes(one.id);
      // One that lasts and is not connected any more was disconnected. A file is given once, and that stays true.
      const given = joined || !lasts(item) && (item.madeBy ? ownerOf(item.madeBy) : undefined) !== one.id && own.get(one.id)?.some((exchange) => exchange.sent && exchange.used?.some((used) => used.id === item.id));
      return next || given ? [{ from: item.id, to: one.id, lit: next ? one.id === active : litNodes.has(one.id), next, cut: joined && !viewing ? () => act.attach([item.id], one.id, false) : undefined }] : [];
    }),
    ...live.filter((blank) => blank.items?.includes(item.id)).map((blank) => ({ from: item.id, to: blank.id, lit: true, next: true })),
  ]);
  const madeLines: Line[] = items.flatMap((item) => {
    const from = item.madeBy && ownerOf(item.madeBy);
    // One line is enough when it was also connected to the conversation that made it.
    return from && !item.attached.includes(from) && conversations.some((one) => one.id === from) ? [{ from, exchange: item.madeBy, to: item.id, lit: known.has(item.madeBy!), made: true }] : [];
  });
  // The answer to a comment hangs on its pin, and not on the box that the pin is on. When the pin is out of sight, it is the box after all.
  const pinned = new Map(marks.flatMap((mark) => {
    const [asked, rect] = ["kind" in mark.look ? mark.look.asked : undefined, pinRect(mark)];
    return asked && rect && conversations.some((one) => one.id === asked) ? [[asked, { id: `pin ${mark.id}`, on: mark.on, rect }] as const] : [];
  }));
  const ends = new Map([...shown, ...[...pinned.values()].map(({ id, rect }) => [id, rect] as const)]);
  const pinLines = (lines: Line[]): Line[] => [
    ...lines,
    ...[...pinned].filter(([to, { on }]) => !lines.some((line) => line.to === to && line.from === on)).map(([to, { id, on }]) => ({ from: on ?? id, to, lit: litNodes.has(to) })),
  ];
  const fromPins = (lines: Line[]): Line[] => lines.map((line) => { const pin = pinned.get(line.to); return pin && pin.on === line.from ? { ...line, from: pin.id } : line; });
  const originOf = (item: ConversationInfo) => {
    const parent = parentOf(item, whole.exchanges);
    return whole.conversations.find((one) => one.id === parent && !one.removed && whole.tabs.some((tab) => tab.id === one.tab && !tab.removed));
  };
  const originTab = (item: ConversationInfo) => {
    const on = originOf(item)?.tab;
    return on === undefined || on === tab ? undefined : whole.tabs.find((one) => one.id === on)?.name;
  };
  // It goes when something is dragged, not at a press: a tap on a phone is dropped when it comes back at the end.
  const portRect = port && shown.get(port.id);
  const overRect = overNode ? shown.get(overNode) ?? shownAreas.get(overNode) : undefined;
  const relations = state.relations.filter((one) => !one.removed);
  const wide = live.find((blank) => blank.id === large);
  const partsOf = (blank: Blank) => ({
    blank: { ...blank, items: blank.items?.filter((id) => items.some((item) => item.id === id)) },
    drop: (sent: boolean) => {
      setBlanks((all) => all.filter((item) => item.id !== blank.id));
      // References that were only made for it go with it, unless they were used for something else by now.
      const left = sent ? [] : (blank.made ?? []).filter((id) => items.some((one) => one.id === id && !one.attached.length) && !live.some((one) => one.id !== blank.id && one.items?.includes(id)));
      if (left.length) void act.removeAll([], left);
    },
    detach: (id: string) => setBlanks((all) => all.map((one) => (one.id === blank.id ? { ...one, items: one.items?.filter((item) => item !== id) } : one))),
  });
  return (
    <>
    <div className={`stage ${calm ? "calm" : ""} ${bare ? "bare" : plain ? "plain" : ""} ${bare && !viewing ? "lift" : ""} ${peek ? "peek" : ""}`} ref={stage} inert={covered} onPointerDown={down} onMouseDown={(event) => { const { type } = dragging.current ?? {}; if (type === "band" || type === "size" || (type === "pan" && (event.target as Element).closest(".locked"))) event.preventDefault(); }} onPointerMove={over} onPointerUp={up} onPointerCancel={up} onPointerOver={hover}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = viewing ? "none" : "copy"; if (viewing) return; const to = targetAt(event); if (to !== overNode) setOver(to); setLand(to ? undefined : landAt([], event)); }}
      onDragLeave={(event) => { if (!stage.current!.contains(event.relatedTarget as Element)) { setOver(undefined); setLand(undefined); } }}
      onDrop={(event) => {
        setOver(undefined);
        setLand(undefined);
        const pulled = pulledIn(event.dataTransfer);
        // Dropped where it was picked up, it was not meant to leave.
        if (pulled && !(event.target as Element).closest("input, textarea")) {
          event.preventDefault();
          if (!viewing && nodeAt(event) !== pulled.from) pull(pulled, targetAt(event), event);
          return;
        }
        const pieces = piecesOf(event.dataTransfer, event.shiftKey);
        // Text dropped in a field goes into the field.
        if (!pieces.some((piece) => piece.file) && (event.target as Element).closest("input, textarea")) return;
        event.preventDefault();
        void take(pieces, targetAt(event), event);
      }}
      onClickCapture={click} onDragStart={(event) => { if (dragging.current || byFinger.current) event.preventDefault(); }}
      onContextMenu={(event) => {
        // A held link would get the browser's menu, and that ends the press before ours opens.
        const link = byFinger.current && (event.target as Element).closest(".nv[data-passage] :is(a[href], [data-wiki])");
        if (link) {
          event.preventDefault();
          if (!press.current.fired && openMenu(link, event)) endPress(), (press.current.fired = true), setDrag(undefined);
          return;
        }
        // Marked words keep the browser's menu, with Copy in it. Some phones send this after the long press.
        if (press.current.fired || (event.button === 2 || event.ctrlKey ? getSelection()?.isCollapsed !== false && openMenu(event.target as Element, event, true) : (event.target as Element).closest(".hd, .is-image") || !(event.target as Element).closest("[data-node]"))) event.preventDefault();
      }} onKeyDown={keys} onCopy={copyBox} onScroll={() => { stage.current!.scrollLeft = 0; stage.current!.scrollTop = 0; }}
      onFocus={(event) => {
        if (!event.target.matches(":focus-visible")) return;
        if (calm) pointAt(event.target);
        const id = (event.target as HTMLElement).closest<HTMLElement>("[data-node]")?.dataset.node;
        if (id && !event.target.matches("textarea")) show(id);
      }}>
      <div className="world" ref={world} onScrollCapture={() => setScrolled((n) => n + 1)}>
        <div ref={leaving} aria-hidden="true" />
        {frames.map((frame) => shownAreas.has(frame.id) && (
          <FrameArea key={frame.id} frame={frame} badge={state.badges[frame.id]} chosen={chosenAreas.includes(frame.id)} at={shownAreas.get(frame.id)!} empty={!viewing && columns.get(frame.id)?.rects.size === 0} naming={naming === frame.id && !viewing} name={() => !viewing && setNaming(frame.id)}
            give={viewing || painting ? undefined : () => askFrame(frame.id)} gives={(shownAreas.get(frame.id) && inFrame(frame.id).length) || 0}
            done={(title) => { setNaming(undefined); if (title) act.setFrame({ ...frame, title }); }} />
        ))}
        <Edges theme={theme} badges={state.badges} rects={ends} areas={shownAreas} world={world} tick={scrolled} zoom={() => cam.current.z}
          lines={fromPins((bare && !peek ? (all: Line[]) => ownLines(all, active, wayNodes) : (all: Line[]) => all)(pinLines([
            // One from another canvas says where it is from in its head.
            ...branchList.filter((item) => parentOf(item, state.exchanges)).map((item) => ({ from: parentOf(item, state.exchanges)!, exchange: item.from!.exchange, to: item.id, hue: hues.get(item.id), lit: litNodes.has(item.id) && known.has(item.from!.exchange) })),
            ...live.filter((blank) => blank.from && ownerOf(blank.from)).map((blank) => ({ from: ownerOf(blank.from!)!, exchange: blank.from!, to: blank.id, hue: undefined, lit: true })),
            // An answer can make dozens of boxes, so where one is from shows only while it is selected.
            ...madeLines.filter((line) => peek || line.to === active),
            ...itemLines,
          ]))).concat(relations.map((one) => ({ from: one.from, to: one.to, lit: one.from === active || one.to === active, drawn: one })))}
          open={viewing ? undefined : (event) => openMenu(event.currentTarget, "clientX" in event && event.detail ? event : middleOnScreen(event.currentTarget))}
          labelling={viewing ? undefined : labelling} label={(one, label) => { setLabelling(undefined); if (label !== undefined && label !== one.label) act.setRelations([{ ...one, label }]); }}
          near={[pointed, active]} dim={litNodes.size > 0} loose={drag?.type === "link" && pointer ? { from: drag.from, to: pointer } : undefined} />
        {conversations.map((item) => {
          const rect = shown.get(item.id)!;
          const sizing = drag?.type === "size" && drag.id === item.id;
          return (
            <Node key={item.id} conversation={item} exchanges={own.get(item.id) ?? EMPTY} branches={branches} x={rect.x} y={rect.y}
              layout={sizing ? sized(item.id, rect) : layouts.get(item.id)}
              hidden={!sizes.has(item.id)} calm={calm} z={layers.get(item.id)} active={item.id === active} lit={litNodes.has(item.id) || kin.has(item.id)} known={litNodes.has(item.id) ? known : undefined} hue={hues.get(item.id)}
              covered={covered} focus={item.id === active && sizes.has(item.id) && !live.length} onBranch={onBranch} origin={originOf(item)} originOn={originTab(item)} />
          );
        })}
        {items.map((item) => {
          const rect = shown.get(item.id)!;
          const sizing = drag?.type === "size" && drag.id === item.id;
          return (
            <ItemNode key={item.id} item={item} x={rect.x} y={rect.y} layout={sizing ? fitted(item.id, sized(item.id, rect)) : fittedLayouts.get(item.id) ?? layouts.get(item.id)}
              hidden={!sizes.has(item.id)} active={item.id === active} lit={litItems.has(item.id) || kin.has(item.id)} z={layers.get(item.id)} focus={item.id === focusItem && !covered} />
          );
        })}
        {[...conversations, ...items].map(({ id }) => { const [badge, rect] = [state.badges[id], shown.get(id)]; return badge && rect && sizes.has(id) && <span key={`badge ${id}`} className="badge" style={{ left: rect.x + rect.w, top: rect.y, zIndex: zIndexOf(layers.get(id)) ?? 9 }}>{badge}</span>; })}
        {/* Boxes chosen together are taken hold of anywhere, also over a page or a map. A click chooses only that box again. */}
        {chosen.map((id) => { const { x, y, w, h } = shown.get(id)!; return <div key={id} className={`picked ${isLocked(id) ? "" : "held"}`} {...(!isLocked(id) && { "data-node": id, "data-drag": id })} style={{ left: x, top: y, width: w, height: h }} />; })}
        {drag?.type === "band" && <div className="band" style={{ left: Math.min(drag.from.x, drag.to.x), top: Math.min(drag.from.y, drag.to.y), width: Math.abs(drag.to.x - drag.from.x), height: Math.abs(drag.to.y - drag.from.y), borderWidth: 1 / cam.current.z }} />}
        {land && columns.has(land.column) && <div className="landing" style={{ left: columns.get(land.column)!.area.x + 12, top: land.y, width: widthIn(columns.get(land.column)!.area.w) }} />}
        {overRect && <div className="target" style={{ left: overRect.x, top: overRect.y, width: overRect.w, height: overRect.h }} />}
        {drafts.map((blank) => {
          const rect = shown.get(blank.id) ?? { x: 0, y: 0 };
          // After full screen it starts again, with the words that were written there.
          return <BlankNode key={`${blank.id} ${closings}`} {...partsOf(blank)} x={rect.x} y={rect.y} hidden={!sizes.has(blank.id)} enlarge={() => setLarge(blank.id)} />;
        })}
        <Marks marks={marks} rects={shown} layers={layers} tick={scrolled} zoom={zoomNow} open={setNote} active={active} found={foundPins} />
        {!painting && port && portRect && (
          <EdgeDot key={port.id} id={port.id} rect={portRect} at={at} zoom={() => cam.current.z} pick={(side) => addBeside(port, portRect, side)}
            title={port.exchange ? "Branch from the latest answer. Drag to choose the place, or to another box to draw a line" : "Ask about this. Drag to a conversation to attach it, or to another box to draw a line"} aria-label={!port.exchange ? "Ask about this" : `Branch from “${state.exchanges.find((item) => item.id === port.exchange)?.question.slice(0, 60)}”`} />
        )}
      </div>
      {painting && !viewing && <Painter tab={tab} marks={marks} paint={paint} set={setPaint} world={world} zoom={zoomNow} open={setNote} undo={history.undo} redo={history.redo} done={stopPainting} />}
      {menu && <Menu menu={menu} close={closeMenu} />}
      {folder && <FromFolder project={project} close={() => setFolder(undefined)} add={(paths) => void take(paths.map((path) => ({ path })), undefined, folder.from)} />}
      <input ref={picker} type="file" name="files" multiple hidden onChange={(event) => { const { to, from } = pickFor.current; void take([...event.target.files!].map((file) => ({ file })), to, from); event.target.value = ""; }} />
      {!viewing && !painting && !shown.size && !areas.size && !marks.length && <p className="start">Nothing here yet. Press + to ask an agent, or paste, drop or write something.</p>}
      {above.length > 0 && <nav className="tools above" aria-label="Canvases that this one is on">
        {above.map(({ id, canvas }) => <button key={id} onClick={() => act.select(id)} title={`This canvas is on “${canvas}”. Click to go there`}><Icon name="out" /><b>{canvas}</b></button>)}
      </nav>}
      {!viewing && <div className="tools left">
        <button onClick={() => addBlank(undefined)} title="New conversation"><Icon name="plus" /><span>New conversation</span></button>
        <button onClick={() => { const box = stage.current!.getBoundingClientRect(); void newNote({ clientX: box.left + box.width / 2 - 125, clientY: box.top + box.height / 3 }); }} title="New note"><Icon name="note" /><span>New note</span></button>
        <button onClick={() => { const box = stage.current!.getBoundingClientRect(); void addSketch({ clientX: box.left + box.width / 2 - 240, clientY: box.top + box.height / 5 }); }} title="New sketch in a box of its own"><Icon name="sketch" /><span>Sketch</span></button>
        <button onClick={() => setPainting(!painting)} aria-pressed={painting} title="Draw and comment right on the canvas and its boxes"><Icon name="mark" /><span>Draw and comment</span></button>
        {makers.map((one) => <button key={one.id} onClick={() => { const box = stage.current!.getBoundingClientRect(); void addOwn(one, { clientX: box.left + box.width / 2 - 180, clientY: box.top + box.height / 4 }); }} title={one.create!.label}><Icon name={one.create!.icon ? { path: one.create!.icon } : "page"} /><span>{one.create!.label}</span></button>)}
        <PickFiles label="Add files" take={(files) => void take(files.map((file) => ({ file })), active)}><span>Add files</span></PickFiles>
        {/* On the whiteboard every place is the user's own. */}
        {!bare && <button onClick={tidy} title="Organize" disabled={conversations.length + items.length < 2}><Icon name="tidy" /><span>Organize</span></button>}
        <button onClick={history.undo} disabled={!history.undo} aria-label="Undo" title="Undo a change to the map"><Icon name="undo" /></button>
        <button onClick={history.redo} disabled={!history.redo} aria-label="Redo" title="Redo" className="flip"><Icon name="undo" /></button>
      </div>}
      <div className="tools right">
        {talk && path.length > 0 && <span className="ctx" title={`What “${nameOf(conversations.find((item) => item.id === active))}” knows`}>In context: {path.length} {path.length === 1 ? "question" : "questions"}</span>}
        <button className="wide" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out">−</button>
        <button onClick={() => fit(chosen.length ? chosen.map((id) => shown.get(id)!) : undefined)} title={chosen.length ? "Show the chosen boxes" : "Show everything"}>Fit</button>
        <button className="wide" onClick={() => zoom(1.25)} aria-label="Zoom in">+</button>
      </div>
    </div>
    {note && <NoteWindow key={note.mark.id} note={note} live={marks.find((one) => one.id === note.mark.id)} from={answerAt(note.mark)} close={() => setNote(undefined)} again={(one) => setNote((old) => old ?? one)} beside={answerSpot} />}
    {wide && <BlankReader key={wide.id} {...partsOf(wide)} x={shown.get(wide.id)!.x} y={shown.get(wide.id)!.y} close={() => { setLarge(undefined); setClosings((n) => n + 1); }} />}
    </>
  );
}

/** How far down in `node` a row is, kept inside the node when the row is scrolled away. */
function offsetIn(node: HTMLElement, row: Element, z: number): number {
  const [box, top] = [row.getBoundingClientRect(), node.getBoundingClientRect().top];
  const middle = row.tagName === "MARK" ? box.height / 2 / z : 14;
  // Out of view, it waits at the edge of what can be seen of the conversation.
  const view = row.closest(".sc")?.getBoundingClientRect();
  const bottom = Math.min(node.offsetHeight - 18, view ? (view.bottom - top) / z - 14 : Infinity);
  return Math.max(18, Math.min(bottom, (box.top - top) / z + middle));
}

/** The end of an answer that is unfolded, or its one line. */
const endOf = (row: Element) => row.querySelector(".brs") ?? row;

/** Where a line leaves its node. With `left` and `right`, the ends of the passage's last underline at that height. */
type Start = { y: number; left?: number; right?: number };

/** The last underline of a passage, measured in its node. Nothing when it is scrolled out of view. */
function underline(node: HTMLElement, mark: HTMLElement, z: number): Start | undefined {
  const line = [...mark.getClientRects()].at(-1);
  const view = mark.closest(".sc, .ibody")?.getBoundingClientRect();
  if (!line || !view || line.bottom > view.bottom || line.bottom < view.top + 4) return undefined;
  const box = node.getBoundingClientRect();
  const round = (value: number) => Math.round(value * 2) / 2;
  return { y: round((line.bottom - box.top) / z - 1), left: round((line.left - box.left) / z), right: round((line.right - box.left) / z) };
}

/** `next`: it goes with the next question and was not sent yet. Without an exchange it starts at an item. */
type Line = { from: string; exchange?: string; to: string; hue?: string; lit: boolean; next?: boolean; /** The answer at its start made this box. */ made?: boolean; /** Ends the connection it shows. */ cut?: () => void; /** Somebody drew it to say how the two relate. */ drawn?: Relation };
const keyOf = (line: Line) => (line.drawn ? line.drawn.id : line.exchange ? line.to : `${line.from} ${line.to} ${line.next ?? ""}`);

/** Under which its start is kept. A conversation can have lines from many boxes. */
const startOf = (line: Line) => (line.exchange ? line.to : `${line.from} ${line.to}`);

/** About as large as a short answer gets. It has its place before it is written, and should not grow over what is below. */
const ANSWER = { w: WIDTH, h: 280 };

const middleOnScreen = (element: Element) => { const { x, y, width, height } = element.getBoundingClientRect(); return { clientX: x + width / 2, clientY: y + height / 2 }; };
/** Lines from the question or passage a branch is about to the branch, and those that somebody drew. */
function Edges({ theme, badges, rects, areas, lines, world, tick, zoom, near, dim, loose, open, labelling, label }: {
  theme: Look["theme"];
  badges: Badges;
  rects: Map<string, Rect>;
  /** Frames, where drawn lines can end. */
  areas: ReadonlyMap<string, Rect>;
  /** What can be done with a drawn line. */
  open?: (event: React.MouseEvent<Element>) => void;
  /** The drawn line whose label is being written, and what to do with the words. */
  labelling?: string;
  label: (line: Relation, words?: string) => void;
  lines: Line[];
  world: React.RefObject<HTMLDivElement | null>;
  tick: number;
  zoom: () => number;
  /** Nodes whose lines go all the way to the passage they are about. */
  near: (string | undefined)[];
  dim: boolean;
  loose?: { from: { x: number; y: number }; to: { x: number; y: number } };
}) {
  const [starts, setStarts] = useState<Record<string, Start>>({});
  useLayoutEffect(() => {
    // Before the first view of a canvas is chosen there is no zoom to measure with.
    if (!zoom()) return;
    const next: Record<string, Start> = {};
    for (const line of lines) {
      if (line.drawn) continue;
      const node = world.current?.querySelector<HTMLElement>(`[data-node="${escape(line.from)}"]`);
      if (!line.exchange) {
        const words = node && [...node.querySelectorAll<HTMLElement>(`[data-asked="${escape(line.to)}"]`)].at(-1);
        const start = words && underline(node, words, zoom());
        if (start) next[startOf(line)] = start;
        continue;
      }
      const row = node?.querySelector(`[data-ex="${escape(line.exchange)}"]`);
      if (!node || !row) continue;
      const marks = [...row.querySelectorAll<HTMLElement>(`mark[data-goto="${escape(line.to)}"]`)];
      for (const mark of marks) {
        mark.style.setProperty("--bc", line.hue ?? "");
        mark.classList.toggle("lit", near.includes(line.to));
      }
      next[startOf(line)] = (marks.length > 0 && underline(node, marks.at(-1)!, zoom())) || { y: Math.round(offsetIn(node, marks[0] ?? endOf(row), zoom())) };
    }
    setStarts((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
  });
  const [hot, setHot] = useState<string>();
  const cooling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const point = (key: string) => { clearTimeout(cooling.current); setHot(key); };
  // Long enough to get from the line to its button.
  const leave = () => { clearTimeout(cooling.current); cooling.current = setTimeout(() => setHot(undefined), 500); };
  const hotAt = lines.findIndex((line) => line.cut && keyOf(line) === hot);
  void tick;
  const wanted = lines.map((line) => ({ from: line.from, to: line.to, y: starts[startOf(line)]?.left !== undefined && !line.drawn && !line.made ? starts[startOf(line)]!.y : undefined, drawn: !!line.drawn, wide: line.drawn?.label ? Math.min(180, line.drawn.label.length * 6.6 + 12) : undefined }));
  const radius = theme === "sprout" ? 18 : 14;
  const dot = theme === "hidden" ? "url(#line-dot)" : undefined;
  // Reuse the paths while an answer is streaming and the boxes stay put.
  const ways = useMemo(() => route(wanted, rects, areas, radius), [radius, JSON.stringify([wanted, ...rects, ...areas])]);
  return (
    <>
    <svg className={`edges ${dim ? "dim" : ""}`} aria-hidden="true">
      <defs>
        <marker id="line-dot" viewBox="0 0 4 4" refX="3.5" refY="2" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><circle cx="2" cy="2" r="1.6" fill="var(--wire)" /></marker>
        <marker id="line-tip" viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path className="tip" d="M0 0.5L8 4L0 7.5z" /></marker>
      </defs>
      {lines.map((line, index) => {
        const way = ways[index];
        if (!way) return null;
        const branch = line.exchange && !line.made;
        return (
          <g key={keyOf(line)} className={`${line.lit ? "lit" : ""} ${line.next ? "next" : ""} ${line.made ? "made" : line.drawn ? "relation" : branch ? "branch" : ""}`} style={{ ["--bc" as string]: line.drawn ? "var(--ink)" : line.hue }}>
            <path d={way.path} markerStart={branch ? undefined : dot} markerEnd={line.drawn && !line.drawn.plain ? "url(#line-tip)" : dot} />
            {line.drawn && open && <path className="hit" data-line={line.drawn.id} d={way.path} onClick={open} />}
            {line.cut && <path className="hit" d={way.path} onPointerEnter={() => point(keyOf(line))} onPointerLeave={leave} onClick={() => point(keyOf(line))} />}
            {branch && <circle className="turn" cx={way.x} cy={way.y} r="4" />}
          </g>
        );
      })}
      {loose && <path className="loose" d={wire(loose.from.x, loose.from.y, loose.to.x, loose.to.y, radius)} />}
    </svg>
    {lines.map((line, index) => {
      const [one, way] = [line.drawn, ways[index]];
      if (!one || !way) return null;
      const at = { left: way.mid.x, top: way.mid.y };
      if (labelling === one.id) return (
        <input key={one.id} className="said" name="label" autoFocus defaultValue={one.label} placeholder="What does it say?" aria-label="Label of this line" maxLength={200} style={at} onFocus={(event) => event.target.select()} onPointerDown={(event) => event.stopPropagation()}
          onBlur={(event) => label(one, event.target.value.trim())}
          onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") event.currentTarget.value = one.label; if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur(); }} />
      );
      // Without a label it is only for the keyboard: the line itself takes the pointer.
      return <button key={one.id} className={`said ${one.label || badges[one.id] ? "" : "none"} ${dim && !line.lit ? "dim" : ""}`} data-line={one.id} disabled={!open} onClick={open} style={at} aria-label={one.label ? `Line: ${one.label}` : "Line without a label"} title={one.label || undefined}>{[badges[one.id], one.label].filter(Boolean).join(" ")}</button>;
    })}
    {hotAt >= 0 && ways[hotAt] && (
      <button className="cut" style={{ left: ways[hotAt]!.mid.x, top: ways[hotAt]!.mid.y }} onPointerEnter={() => point(hot!)} onPointerLeave={leave} onPointerDown={(event) => event.stopPropagation()}
        onClick={() => { setHot(undefined); lines[hotAt]!.cut!(); }} aria-label="Disconnect" title="Disconnect"><Icon name="close" /></button>
    )}
    <svg className="edges inner" aria-hidden="true">
      {lines.map((line, index) => {
        const [a, b, start] = [rects.get(line.from), rects.get(line.to), line.drawn ? undefined : starts[startOf(line)]];
        if (!a || !b || start?.left === undefined || start.right === undefined || !(near.includes(line.from) || near.includes(line.to))) return null;
        const right = (ways[index]?.x ?? b.x) > a.x + a.w / 2;
        return (
          <g key={keyOf(line)} className={line.lit ? "lit" : ""} style={{ ["--bc" as string]: line.hue }}>
            <path d={`M${right ? a.x + a.w : a.x} ${ways[index]?.y ?? a.y + start.y}H${a.x + (right ? start.right : start.left)}`} />
          </g>
        );
      })}
    </svg>
    </>
  );
}
