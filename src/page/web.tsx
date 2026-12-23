import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Item } from "../shared.ts";
import { bytesOf } from "./api.ts";
import { useCommands } from "./commands.ts";
import { whole } from "./tall.tsx";

/** An HTML file: shown as the page it is. Its text says how wide the page wants to be, when it says so. */
export const isPage = (item: Item) => item.kind === "file" && item.gives !== "name" && /\.html?$/i.test(item.title);
const DESK = { w: 1280, h: 800 };
const HIGHEST = 12_000;
const isPhone = (width: number) => width <= 600;
const widthOf = (item: Item) => Number(item.text) || DESK.w;
/** How wide its box is at first: a phone screen needs less. */
export const pageWidth = (item: Item) => (isPhone(widthOf(item)) ? 270 : 520);

/**
 * A page that somebody wrote, in a frame that can reach neither this app nor the network. On the map it is a picture of
 * itself, drawn small. `large`: over the whole page, where it can be used.
 */
export function WebPage({ item, large }: { item: Item; large?: boolean }) {
  const act = useCommands();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [failed, setFailed] = useState(false);
  const [html, setHtml] = useState<{ hash: string; text: string }>();
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** How high the page is by its own account, which may be anything. */
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (large) return;
    const hear = ({ source, data }: MessageEvent) => {
      if (source && source === frame.current?.contentWindow && Number.isFinite(data?.height)) setHeight(Math.max(0, Math.min(HIGHEST, data.height)));
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, [large]);
  const hash = item.file!.hash;
  useEffect(() => {
    let gone = false;
    bytesOf(hash).then((bytes) => !gone && (setHtml({ hash, text: new TextDecoder().decode(bytes) }), setFailed(false)), () => !gone && setFailed(true));
    return () => void (gone = true);
  }, [hash]);
  useLayoutEffect(() => {
    if (large || !box.current) return;
    const watch = new ResizeObserver(() => box.current && setSize({ w: box.current.clientWidth, h: box.current.clientHeight }));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [large, failed]);
  if (failed) return <p className="what">This page could not be loaded.</p>;
  const wide = widthOf(item);
  const phone = isPhone(wide);
  const scale = size.w / wide;
  return (
    <div ref={box} className={`web ${large ? "large" : ""}`} {...(!large && height ? whole(height * scale) : {})} style={large ? undefined : { aspectRatio: phone ? "390/800" : `${DESK.w}/${DESK.h}` }} onDoubleClick={() => !large && act.openReader(item.id)}>
      {html?.hash === hash && (large || size.w > 0) && (
        <iframe key={hash} ref={frame} src="/frame" title={item.title} sandbox="allow-scripts" tabIndex={large ? 0 : -1}
          style={large ? { maxWidth: phone ? wide : undefined } : { width: wide, height: size.h / scale, transform: `scale(${scale})` }}
          // The frame has no address of its own that could be named here. Only this page can have put it there.
          onLoad={() => frame.current?.contentWindow?.postMessage(html.text, "*")} />
      )}
    </div>
  );
}
